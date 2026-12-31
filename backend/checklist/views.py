from django.conf import settings
from django.contrib.auth.models import User
from django.http import FileResponse
from django.utils import timezone
from django.middleware.csrf import get_token
from rest_framework import generics, status
from rest_framework.decorators import api_view, permission_classes, parser_classes
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

import hashlib
import uuid
import csv
import io
import logging
import re

from datetime import timedelta

from django.db import connection, transaction, DatabaseError, DataError, IntegrityError
from django.db.models import Q, Count

import openpyxl

from .models import (
    Checklist, Role, Company, Site, System, Asset, SUC, Conduit, Zone, ApprovalStatus, AuthEvent,
    ChecklistTypeGroup, ChecklistSubtype, ChecklistPhaseTemplate, QuestionTemplate,
    Requirement, RequirementMaturity,
    ChecklistFile, EvidenceQuestionMapping,
    ChecklistPermission, ChecklistRevision, PasswordPolicy, AuditActivity,
    BackgroundJob,
)
from .serializers import (
    UserAdminSerializer,
    ChecklistSerializer, ChecklistDetailSerializer,
    TypeGroupSerializer, TypeGroupListSerializer, RequirementSerializer,
    SubtypeSerializer, PhaseTemplateSerializer, QuestionTemplateSerializer,
    ChecklistFileSerializer, ChecklistPermissionSerializer, ChecklistRevisionSerializer,
    ChecklistRevisionFeedSerializer, AuditActivitySerializer,
    CompanySerializer, SiteSerializer, PasswordPolicySerializer, ZoneSerializer,
)
from .activity import log_activity, audit_snapshot
from .governance import (ARCHIVED_MESSAGE, LAST_ADMIN_MESSAGE, archived_response,
                         finalisation_errors, would_remove_last_admin)


def _no_edit(checklist):
    """403 for a write attempt without edit access (explains archived audits)."""
    if getattr(checklist, 'is_archived', False):
        return Response({'detail': ARCHIVED_MESSAGE, 'archived': True}, status=409)
    return Response({'detail': 'No edit access.'}, status=403)
from .assessment import assess_checklist, _compliance_pct
from core.cache import (
    NS_REQUIREMENTS, NS_STANDARDS,
    MISS, cache_health, safe_get, safe_set,
)
from .cache import CachedReadMixin, assessment_key, assessment_ttl
from .security import generate_default_password, kill_user_sessions, log_auth_event
from .permissions import (
    IsAdmin, IsAdminOrAuditor, CanViewChecklists, IsSuperAdmin,
    ChecklistObjectPermission, get_role, get_checklist_access,
)

logger = logging.getLogger('checklist.views')


# ── Auth ─────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def csrf_view(request):
    token = get_token(request)
    response = Response({'csrfToken': token})
    # CsrfViewMiddleware is intentionally not in MIDDLEWARE (see
    # core.authentication.SafeSessionAuthentication) — that middleware is what
    # would normally turn get_token()'s pending flag into a Set-Cookie header,
    # so without it the csrftoken cookie was never actually issued. Set it
    # explicitly here instead; SafeSessionAuthentication still does the actual
    # per-request header/cookie comparison.
    response.set_cookie(
        settings.CSRF_COOKIE_NAME,
        token,
        max_age=settings.CSRF_COOKIE_AGE,
        domain=settings.CSRF_COOKIE_DOMAIN,
        path=settings.CSRF_COOKIE_PATH,
        secure=settings.CSRF_COOKIE_SECURE,
        httponly=settings.CSRF_COOKIE_HTTPONLY,
        samesite=settings.CSRF_COOKIE_SAMESITE,
    )
    return response


# login / logout / me / register / password flows → see checklist/auth_views.py


# ── Users (Admin only) ────────────────────────────────────────────────────────

class UserListCreateView(generics.ListCreateAPIView):
    serializer_class   = UserAdminSerializer
    permission_classes = [IsAdmin]

    def perform_create(self, serializer):
        obj = serializer.save()
        role = getattr(getattr(obj, 'profile', None), 'role', '')
        log_activity(self.request.user, AuditActivity.Event.USER_CREATED,
                     object_type='user', object_id=obj.pk, new_value=role,
                     description=f'User {obj.username} created (role {role})',
                     metadata={'username': obj.username, 'role': role})

    def get_queryset(self):
        qs = User.objects.select_related('profile').all()
        params = self.request.query_params

        search = (params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(username__icontains=search) | Q(email__icontains=search) |
                Q(first_name__icontains=search) | Q(last_name__icontains=search) |
                Q(profile__employee_id__icontains=search)
            )

        role = (params.get('role') or '').strip()
        if role:
            qs = qs.filter(profile__role=role)

        state = (params.get('status') or '').strip()
        if state == 'active':
            qs = qs.filter(is_active=True, profile__approval_status=ApprovalStatus.APPROVED)
        elif state == 'disabled':
            qs = qs.filter(is_active=False)
        elif state in (ApprovalStatus.PENDING, ApprovalStatus.REJECTED, ApprovalStatus.APPROVED):
            qs = qs.filter(profile__approval_status=state)

        ordering = params.get('ordering') or 'id'
        allowed = {'id', 'username', 'email', 'date_joined', 'last_login', 'profile__role'}
        if ordering.lstrip('-') in allowed:
            qs = qs.order_by(ordering)
        else:
            qs = qs.order_by('id')
        return qs


class UserDetailView(generics.RetrieveUpdateDestroyAPIView):
    queryset           = User.objects.select_related('profile').all()
    serializer_class   = UserAdminSerializer
    permission_classes = [IsAdmin]

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        # Nobody — not even an administrator — may disable or demote themselves.
        if instance == request.user:
            if 'is_active' in request.data and not request.data.get('is_active'):
                return Response({'detail': 'You cannot disable your own account.'},
                                status=status.HTTP_400_BAD_REQUEST)
            if request.data.get('role') and request.data['role'] != Role.ADMIN:
                return Response({'detail': 'You cannot change your own role.'},
                                status=status.HTTP_400_BAD_REQUEST)

        # Last-Admin protection: never leave the system without an active Admin.
        new_active = request.data.get('is_active') if 'is_active' in request.data else None
        new_role = request.data.get('role') if request.data.get('role') else None
        if would_remove_last_admin(instance, new_role=new_role, new_active=new_active):
            return Response({'detail': LAST_ADMIN_MESSAGE, 'last_admin': True},
                            status=status.HTTP_400_BAD_REQUEST)

        was_active = instance.is_active
        old_role = getattr(getattr(instance, 'profile', None), 'role', None)
        was_unapproved = False
        try:
            was_unapproved = instance.profile.approval_status in (
                ApprovalStatus.PENDING, ApprovalStatus.REJECTED,
            )
        except Exception:
            pass

        response = super().update(request, *args, **kwargs)
        instance.refresh_from_db()
        try:
            new_role_saved = instance.profile.role
        except Exception:
            new_role_saved = old_role
        if old_role and new_role_saved != old_role:
            log_activity(request.user, AuditActivity.Event.USER_ROLE_CHANGED,
                         object_type='user', object_id=instance.pk,
                         prev_value=old_role, new_value=new_role_saved,
                         description=f'Role of {instance.username} changed {old_role} → {new_role_saved}',
                         metadata={'username': instance.username})
        else:
            log_activity(request.user, AuditActivity.Event.USER_UPDATED,
                         object_type='user', object_id=instance.pk,
                         description=f'User {instance.username} updated',
                         metadata={'username': instance.username,
                                   'fields': sorted(k for k in request.data.keys()
                                                    if k not in ('password',))})

        # Enabling a pending/rejected self-registration = ACTIVATION: use the same secure flow as the
        # dedicated approve endpoint (single-use setup link by e-mail; no password is generated or shown).
        if was_unapproved and instance.is_active and request.data.get('password'):
            # The admin chose a password for the user in the same request: approve without a setup e-mail.
            profile = instance.profile
            profile.approval_status  = ApprovalStatus.APPROVED
            profile.approved_by      = request.user
            profile.approved_at      = timezone.now()
            profile.rejection_reason = ''
            profile.save(update_fields=['approval_status', 'approved_by', 'approved_at', 'rejection_reason'])
            log_auth_event(request, AuthEvent.Event.APPROVED, user=instance,
                           detail=f'Approved via user management by {request.user.username} (password set by admin)')
        elif was_unapproved and instance.is_active:
            from .auth_views import activate_pending_user
            # activate_pending_user re-checks eligibility; reset the flag the generic update just flipped.
            User.objects.filter(pk=instance.pk).update(is_active=False)
            instance.refresh_from_db()
            payload, error = activate_pending_user(request, instance, request.data.get('role'), via='user management')
            if error is not None:
                return error
            instance.refresh_from_db()
            response.data = UserAdminSerializer(instance).data
            response.data.update({k: payload[k] for k in ('emailed', 'email_error', 'link_warnings', 'detail')})
            return response

        # Disabling a user kills their sessions immediately.
        if was_active and not instance.is_active:
            kill_user_sessions(instance)
            log_auth_event(request, AuthEvent.Event.DISABLED, user=instance,
                           detail=f'Disabled by {request.user.username}')
        elif not was_active and instance.is_active:
            log_auth_event(request, AuthEvent.Event.ENABLED, user=instance,
                           detail=f'Enabled by {request.user.username}')

        # A password set by an admin invalidates existing sessions too.
        if request.data.get('password'):
            kill_user_sessions(instance)
            log_auth_event(request, AuthEvent.Event.PASSWORD_CHANGE, user=instance,
                           detail=f'Reset by administrator {request.user.username}')
            # Best-effort confirmation mail (fail-open; never break the update).
            try:
                from .auth_views import _notify_password_changed
                _notify_password_changed(
                    instance,
                    context=f'reset by administrator {request.user.username}',
                    request=request)
            except Exception:  # noqa: BLE001
                pass
        return response

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.is_superuser:
            return Response(
                {'detail': 'Super admin accounts cannot be deleted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if instance == request.user:
            return Response(
                {'detail': 'You cannot delete your own account.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if would_remove_last_admin(instance, deleting=True):
            return Response({'detail': LAST_ADMIN_MESSAGE, 'last_admin': True},
                            status=status.HTTP_400_BAD_REQUEST)
        if instance.checklists.filter(is_archived=True).exists():
            return Response(
                {'detail': 'This user authored archived audits (permanent records). '
                           'Disable the account instead of deleting it.'},
                status=status.HTTP_400_BAD_REQUEST)
        snapshot = {'username': instance.username, 'email': instance.email}
        uid = instance.pk
        kill_user_sessions(instance)
        self.perform_destroy(instance)
        log_activity(request.user, AuditActivity.Event.USER_DELETED,
                     object_type='user', object_id=uid,
                     description=f'User {snapshot["username"]} deleted', metadata=snapshot)
        return Response(status=status.HTTP_204_NO_CONTENT)


# ── Password policy (super admin only) ─────────────────────────────────────────

class PasswordPolicyView(generics.RetrieveUpdateAPIView):
    serializer_class   = PasswordPolicySerializer
    permission_classes = [IsSuperAdmin]

    def get_object(self):
        return PasswordPolicy.current()

    def perform_update(self, serializer):
        serializer.save(updated_by=self.request.user)


# ── Companies ─────────────────────────────────────────────────────────────────

class CompanyListCreateView(generics.ListCreateAPIView):
    serializer_class   = CompanySerializer
    permission_classes = [IsAdminOrAuditor]

    def get_queryset(self):
        qs = Company.objects.all()
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search) |
                Q(sector__icontains=search) |
                Q(sites__name__icontains=search) |
                Q(sites__location__icontains=search) |
                Q(contact__icontains=search)
            ).distinct()
        ordering = self.request.query_params.get('ordering') or 'name'
        if ordering.lstrip('-') in ('name', 'created_at', 'sector'):
            qs = qs.order_by(ordering)
        return qs

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdminOrAuditor()]

    def perform_create(self, serializer):
        obj = serializer.save(created_by=self.request.user)
        site_snapshot = list(
            obj.sites.values('id', 'name', 'location')
        )
        log_activity(self.request.user, AuditActivity.Event.COMPANY_CREATED,
                     object_type='company', object_id=obj.pk,
                     new_value=obj.name, description=f'Company "{obj.name}" created',
                     metadata={'name': obj.name, 'sector': obj.sector,
                               'sites': site_snapshot})


class IsAdminOrSuperAdmin(BasePermission):
    """Allow destructive company/site operations to Admins and superusers."""

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user and user.is_authenticated
            and (user.is_superuser or get_role(user) == Role.ADMIN)
        )


class SiteDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Retrieve/update a Site, or delete the Site and its owned hierarchy."""
    serializer_class = SiteSerializer

    def get_queryset(self):
        return Site.objects.select_related('company').all()

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        if self.request.method == 'DELETE':
            return [IsAdminOrSuperAdmin()]
        return [IsAdminOrAuditor()]

    def perform_update(self, serializer):
        site = serializer.save()
        log_activity(
            self.request.user, AuditActivity.Event.COMPANY_UPDATED,
            object_type='site', object_id=site.pk,
            description=f'Site "{site.name}" updated for "{site.company.name}"',
            metadata={'company_id': site.company_id, 'site_id': site.pk,
                      'name': site.name, 'location': site.location},
        )

    def perform_destroy(self, site):
        """Delete all data scoped to this Site, atomically.

        Archived checklists are permanent; refuse the operation before deleting
        anything when an archived audit is in the Site's dependency tree.
        """
        system_ids = list(System.objects.filter(site=site).values_list('id', flat=True))
        zone_ids = list(Zone.objects.filter(site=site).values_list('id', flat=True))
        zone_ids += list(Zone.objects.filter(system_id__in=system_ids)
                         .exclude(id__in=zone_ids).values_list('id', flat=True))
        asset_ids = list(Asset.objects.filter(site=site).values_list('id', flat=True))
        asset_ids += list(Asset.objects.filter(system_id__in=system_ids)
                          .exclude(id__in=asset_ids).values_list('id', flat=True))
        asset_ids += list(Asset.objects.filter(zone_id__in=zone_ids)
                          .exclude(id__in=asset_ids).values_list('id', flat=True))
        suc_ids = list(SUC.objects.filter(site=site).values_list('id', flat=True))
        suc_ids += list(SUC.objects.filter(system_id__in=system_ids)
                        .exclude(id__in=suc_ids).values_list('id', flat=True))
        suc_ids += list(SUC.objects.filter(zone_id__in=zone_ids)
                        .exclude(id__in=suc_ids).values_list('id', flat=True))
        suc_ids += list(SUC.objects.filter(asset_id__in=asset_ids)
                        .exclude(id__in=suc_ids).values_list('id', flat=True))

        checklist_qs = Checklist.objects.filter(
            Q(site_record=site) | Q(zone_id__in=zone_ids)
        ).distinct()
        archived_ids = list(checklist_qs.filter(is_archived=True).values_list('id', flat=True))
        if archived_ids:
            from rest_framework.exceptions import APIException
            exc = APIException('This Site contains archived audits that cannot be deleted.')
            exc.status_code = 409
            raise exc

        snapshot = {
            'company_id': site.company_id,
            'company': site.company.name,
            'site_id': site.pk,
            'site_name': site.name,
            'systems': len(system_ids),
            'zones': len(zone_ids),
            'assets': len(asset_ids),
            'sucs': len(suc_ids),
            'audits': checklist_qs.count(),
        }
        site_pk = site.pk
        with transaction.atomic():
            # Checklists first because Checklist.zone uses PROTECT.
            checklist_qs.delete()
            # Remove conduits tied to site-owned SUCs or affected zones.
            Conduit.objects.filter(
                Q(suc_id__in=suc_ids) | Q(source_zone_id__in=zone_ids) |
                Q(destination_zone_id__in=zone_ids)
            ).delete()
            SUC.objects.filter(id__in=suc_ids).delete()
            Asset.objects.filter(id__in=asset_ids).delete()
            Zone.objects.filter(id__in=zone_ids).delete()
            System.objects.filter(id__in=system_ids).delete()
            site.delete()
            log_activity(
                self.request.user, AuditActivity.Event.COMPANY_DELETED,
                object_type='site', object_id=site_pk,
                prev_value=snapshot['site_name'],
                description=(f'Site "{snapshot["site_name"]}" and its related '
                            f'records deleted from "{snapshot["company"]}"'),
                metadata=snapshot,
            )


class CompanyDetailView(generics.RetrieveUpdateDestroyAPIView):
    queryset         = Company.objects.all()
    serializer_class = CompanySerializer

    def perform_update(self, serializer):
        before = {
            f: getattr(serializer.instance, f)
            for f in ('name', 'sector', 'contact', 'notes')
        }
        before['sites'] = list(
            serializer.instance.sites.values('id', 'name', 'location')
        )
        obj = serializer.save()
        after = {
            f: getattr(obj, f)
            for f in ('name', 'sector', 'contact', 'notes')
        }
        after['sites'] = list(obj.sites.values('id', 'name', 'location'))
        diff = {k: [before[k], after[k]] for k in before if before[k] != after[k]}
        if diff:
            log_activity(self.request.user, AuditActivity.Event.COMPANY_UPDATED,
                         object_type='company', object_id=obj.pk,
                         prev_value={k: v[0] for k, v in diff.items()},
                         new_value={k: v[1] for k, v in diff.items()},
                         description=f'Company "{obj.name}" updated ({", ".join(sorted(diff))})',
                         metadata={'fields': diff})

    def perform_destroy(self, instance):
        # Existing DELETE endpoint is reused. Company.checklists uses SET_NULL,
        # so explicitly remove audits first; Company-owned assets, sites,
        # systems, zones and other CASCADE children are then removed by Django.
        snap = {
            'name': instance.name,
            'sector': instance.sector,
            'sites': list(instance.sites.values('id', 'name', 'location')),
            'audit_count': instance.checklists.count(),
            'asset_count': instance.assets.count(),
            'system_count': instance.systems.count(),
            'zone_count': instance.zones.count(),
        }
        pk = instance.pk
        archived_ids = list(instance.checklists.filter(is_archived=True)
                            .values_list('id', flat=True))
        if archived_ids:
            from rest_framework.exceptions import APIException
            exc = APIException(
                'This Company contains archived audits that cannot be deleted.'
            )
            exc.status_code = 409
            raise exc
        with transaction.atomic():
            instance.checklists.all().delete()
            instance.delete()
            log_activity(
                self.request.user,
                AuditActivity.Event.COMPANY_DELETED,
                object_type='company',
                object_id=pk,
                prev_value=snap['name'],
                description=f'Company "{snap["name"]}" and its related records deleted',
                metadata=snap,
            )

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        if self.request.method == 'DELETE':
            # Company deletion is reserved for Admin and Super Admin.
            # perform_destroy removes the Company's audits and related children.
            return [IsAdminOrSuperAdmin()]
        return [IsAdminOrAuditor()]


# ── Zones & conduits (Phase 2 SL) ─────────────────────────────────────────────

def _touch_zone_checklists(zone):
    """Bump every checklist bound to a zone + notify its audience (SSE).

    Zone SL-T edits feed SL gaps through the assessment cache key
    assessment_key(pk, updated_at), so bound checklists must be touched.
    """
    from .events import publish as _publish
    zone_id = getattr(zone, 'pk', zone)
    ids = list(Checklist.objects.filter(zone_id=zone_id)
               .values_list('pk', flat=True))
    if ids:
        from django.utils import timezone as _tz
        Checklist.objects.filter(pk__in=ids).update(updated_at=_tz.now())
    seen = set()
    for cl in Checklist.objects.filter(pk__in=ids).select_related('author'):
        try:
            if cl.author_id:
                seen.add(cl.author_id)
        except Exception:  # noqa: BLE001
            pass
        try:
            for uid in (ChecklistPermission.objects
                        .filter(checklist_id=cl.pk)
                        .values_list('user_id', flat=True)):
                seen.add(uid)
        except Exception:  # noqa: BLE001
            pass
    for uid in seen:
        try:
            _publish(uid, 'zone.updated', {'zone_id': zone_id,
                                           'checklist_ids': ids})
        except Exception:  # noqa: BLE001
            pass


class ZoneListCreateView(generics.ListCreateAPIView):
    """Zones/conduits of one company. Viewer read; admin/auditor write."""
    serializer_class = ZoneSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdminOrAuditor()]

    def get_queryset(self):
        return Zone.objects.filter(
            company_id=self.kwargs['company_id']).select_related('company')

    def perform_create(self, serializer):
        try:
            company = Company.objects.get(pk=self.kwargs['company_id'])
        except Company.DoesNotExist:
            from rest_framework.exceptions import ValidationError as _VE
            raise _VE({'company': 'Company not found.'})
        name = (serializer.validated_data.get('name') or '').strip()
        if Zone.objects.filter(company=company, name__iexact=name).exists():
            from rest_framework.exceptions import ValidationError as _VE2
            raise _VE2({'name': 'A zone/conduit with this name already exists for this company.'})
        with transaction.atomic():
            obj = serializer.save(company=company, created_by=self.request.user)
            log_activity(self.request.user, AuditActivity.Event.ZONE_CREATED,
                         object_type='zone', object_id=obj.pk,
                         description=f'Zone "{obj.name}" ({obj.kind}) created '
                                     f'for {company.name}',
                         metadata={'company_id': company.pk,
                                   'company': company.name,
                                   'kind': obj.kind})


class ZoneDetailView(generics.RetrieveUpdateDestroyAPIView):
    """One zone/conduit. Delete is blocked while checklists reference it."""
    queryset = Zone.objects.select_related('company').all()
    serializer_class = ZoneSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdminOrAuditor()]

    def perform_update(self, serializer):
        before_t = dict(serializer.instance.sl_t or {})
        with transaction.atomic():
            obj = serializer.save()
            log_activity(self.request.user, AuditActivity.Event.ZONE_UPDATED,
                         object_type='zone', object_id=obj.pk,
                         description=f'Zone "{obj.name}" updated',
                         metadata={'company_id': obj.company_id})
            if dict(obj.sl_t or {}) != before_t:
                log_activity(self.request.user,
                             AuditActivity.Event.ZONE_SL_T_CHANGED,
                             object_type='zone', object_id=obj.pk,
                             prev_value=before_t, new_value=dict(obj.sl_t or {}),
                             description=f'SL-T for zone "{obj.name}" changed',
                             metadata={'company_id': obj.company_id})
            _touch_zone_checklists(obj)

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        refs = obj.checklists.count()
        if refs:
            return Response(
                {'detail': f'Cannot delete zone "{obj.name}": it is referenced '
                           f'by {refs} checklist(s).'},
                status=400)
        with transaction.atomic():
            log_activity(request.user, AuditActivity.Event.ZONE_DELETED,
                         object_type='zone', object_id=obj.pk,
                         description=f'Zone "{obj.name}" deleted',
                         metadata={'company_id': obj.company_id,
                                   'company': getattr(obj.company, 'name', '')})
            obj.delete()
        return Response(status=204)


# ── Type system ───────────────────────────────────────────────────────────────

class TypeGroupListCreateView(CachedReadMixin, generics.ListCreateAPIView):
    cache_namespace = NS_STANDARDS
    cache_ttl_name = 'standards'
    queryset = ChecklistTypeGroup.objects.prefetch_related('subtypes').all()

    def get_serializer_class(self):
        return TypeGroupSerializer if self.request.method == 'POST' else TypeGroupListSerializer

    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsAdminOrAuditor()]
        return [CanViewChecklists()]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user, is_builtin=False)


class TypeGroupDetailView(CachedReadMixin, generics.RetrieveUpdateDestroyAPIView):
    cache_namespace = NS_STANDARDS
    cache_ttl_name = 'standards'
    queryset = ChecklistTypeGroup.objects.prefetch_related('subtypes__phases__requirements',
                                                'subtypes__phases__questions').all()
    serializer_class = TypeGroupSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        if obj.is_builtin and get_role(request.user) != Role.ADMIN:
            return Response({'detail': 'Only admins can delete built-in types.'}, status=403)
        self.perform_destroy(obj)
        return Response(status=204)


class SubtypeListCreateView(CachedReadMixin, generics.ListCreateAPIView):
    cache_namespace = NS_STANDARDS
    cache_ttl_name = 'standards'
    serializer_class = SubtypeSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]

    def get_queryset(self):
        return ChecklistSubtype.objects.filter(type_group_id=self.kwargs['type_id'])

    def perform_create(self, serializer):
        type_group = ChecklistTypeGroup.objects.get(pk=self.kwargs['type_id'])
        last_order = type_group.subtypes.count()
        serializer.save(type_group=type_group, order=last_order)


class SubtypeDetailView(CachedReadMixin, generics.RetrieveUpdateDestroyAPIView):
    cache_namespace = NS_STANDARDS
    cache_ttl_name = 'standards'
    # BUG FIX: was [IsAdmin] — blocked all non-admin users from loading questionnaire phases
    serializer_class = SubtypeSerializer
    queryset = ChecklistSubtype.objects.prefetch_related('phases__requirements__questions',
                                              'phases__questions').all()

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]   # all roles can read subtype/phases/questions
        return [IsAdmin()]                  # only admin can modify


class PhaseListCreateView(CachedReadMixin, generics.ListCreateAPIView):
    cache_namespace = NS_STANDARDS
    cache_ttl_name = 'standards'
    serializer_class = PhaseTemplateSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]

    def get_queryset(self):
        return ChecklistPhaseTemplate.objects.prefetch_related(
            'requirements__questions', 'questions').filter(
            subtype_id=self.kwargs['subtype_id']
        )

    def perform_create(self, serializer):
        subtype = ChecklistSubtype.objects.get(pk=self.kwargs['subtype_id'])
        serializer.save(subtype=subtype, order=subtype.phases.count())


class PhaseDetailView(CachedReadMixin, generics.RetrieveUpdateDestroyAPIView):
    cache_namespace = NS_STANDARDS
    cache_ttl_name = 'standards'
    # BUG FIX: was [IsAdmin] — fix GET so any authenticated user can load phase questions
    serializer_class = PhaseTemplateSerializer
    queryset = ChecklistPhaseTemplate.objects.prefetch_related(
        'requirements__questions', 'questions').all()

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]


class RequirementListCreateView(CachedReadMixin, generics.ListCreateAPIView):
    cache_namespace = NS_REQUIREMENTS
    cache_ttl_name = 'requirements'
    """BR / RE entries inside one Summary Level."""
    serializer_class = RequirementSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]

    def get_queryset(self):
        return (Requirement.objects
                .prefetch_related('questions')
                .filter(phase_id=self.kwargs['phase_id']))

    def perform_create(self, serializer):
        phase = ChecklistPhaseTemplate.objects.get(pk=self.kwargs['phase_id'])
        with transaction.atomic():
            obj = serializer.save(phase=phase, order=phase.requirements.count())
            log_activity(self.request.user, AuditActivity.Event.REQUIREMENT_ADDED,
                         object_type='requirement', object_id=obj.pk,
                         requirement_id=obj.pk,
                         description=f'Requirement "{obj.label}" added',
                         metadata={'phase': phase.label, 'kind': obj.kind})


class RequirementDetailView(CachedReadMixin, generics.RetrieveUpdateDestroyAPIView):
    cache_namespace = NS_REQUIREMENTS
    cache_ttl_name = 'requirements'
    serializer_class = RequirementSerializer
    queryset = Requirement.objects.prefetch_related('questions').all()

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]

    def perform_update(self, serializer):
        with transaction.atomic():
            obj = serializer.save()
            log_activity(self.request.user, AuditActivity.Event.REQUIREMENT_UPDATED,
                         object_type='requirement', object_id=obj.pk,
                         requirement_id=obj.pk,
                         description=f'Requirement "{obj.label}" updated')

    def perform_destroy(self, instance):
        with transaction.atomic():
            log_activity(self.request.user, AuditActivity.Event.REQUIREMENT_DELETED,
                         object_type='requirement', object_id=instance.pk,
                         requirement_id=instance.pk,
                         description=f'Requirement "{instance.label}" deleted',
                         metadata={'phase_id': instance.phase_id})
            instance.delete()


class QuestionListCreateView(CachedReadMixin, generics.ListCreateAPIView):
    cache_namespace = NS_REQUIREMENTS
    cache_ttl_name = 'requirements'
    serializer_class = QuestionTemplateSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]

    def get_queryset(self):
        return QuestionTemplate.objects.filter(phase_id=self.kwargs['phase_id'])

    def perform_create(self, serializer):
        phase = ChecklistPhaseTemplate.objects.get(pk=self.kwargs['phase_id'])
        with transaction.atomic():
            obj = serializer.save(phase=phase, order=phase.questions.count())
            log_activity(self.request.user, AuditActivity.Event.QUESTION_ADDED,
                         object_type='question', object_id=obj.pk,
                         question_id=str(obj.pk),
                         description=f'Question "{(obj.ref or obj.title)[:120]}" added',
                         metadata={'phase': phase.label})


class QuestionDetailView(CachedReadMixin, generics.RetrieveUpdateDestroyAPIView):
    cache_namespace = NS_REQUIREMENTS
    cache_ttl_name = 'requirements'
    # BUG FIX: was [IsAdmin]
    serializer_class = QuestionTemplateSerializer
    queryset = QuestionTemplate.objects.all()

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [CanViewChecklists()]
        return [IsAdmin()]

    def perform_update(self, serializer):
        was_active = serializer.instance.is_active
        with transaction.atomic():
            obj = serializer.save()
            if was_active != obj.is_active:
                if obj.is_active:
                    obj.retired_at = obj.retired_by = None
                    event, verb = AuditActivity.Event.QUESTION_RESTORED, 'restored'
                else:
                    obj.retired_at, obj.retired_by = timezone.now(), self.request.user
                    event, verb = AuditActivity.Event.QUESTION_RETIRED, 'retired'
                obj.save(update_fields=['retired_at', 'retired_by'])
                log_activity(self.request.user, event,
                             object_type='question', object_id=obj.pk, question_id=str(obj.pk),
                             prev_value='active' if was_active else 'retired',
                             new_value='active' if obj.is_active else 'retired',
                             description=f'Question "{(obj.ref or obj.title)[:120]}" {verb}')
            else:
                log_activity(self.request.user, AuditActivity.Event.QUESTION_UPDATED,
                             object_type='question', object_id=obj.pk,
                             question_id=str(obj.pk),
                             description=f'Question "{(obj.ref or obj.title)[:120]}" updated')

    def perform_destroy(self, instance):
        """DELETE retires the question (soft-delete). Audits that already hold
        answers keep showing it; new audits no longer include it. Restore with
        PATCH {"is_active": true}."""
        with transaction.atomic():
            instance.is_active = False
            instance.retired_at = timezone.now()
            instance.retired_by = self.request.user
            instance.save(update_fields=['is_active', 'retired_at', 'retired_by'])
            log_activity(self.request.user, AuditActivity.Event.QUESTION_RETIRED,
                         object_type='question', object_id=instance.pk,
                         question_id=str(instance.pk),
                         prev_value='active', new_value='retired',
                         description=f'Question "{(instance.ref or instance.title)[:120]}" retired',
                         metadata={'phase_id': instance.phase_id})


# ── Bulk import of a checklist subtype's phases/requirements/questions ─────────
# Column layout (case-insensitive header match):
#   Summary/Function | Requirement | [BR/R] | Question | Response Type |
#   Guidance/Description | Evidence Required | [FR] | [Min SL]
# BR/R is optional: missing column or empty cells mean "no kind" (hidden in
# the app) rather than defaulting to BR.
# FR / Min SL are optional (Phase 2 SL banks): FR accepts 1-7 or FR1-FR7,
# Min SL accepts 1-4. Both must be valid when present, else row-level 400.
# (Retired "ML-<n> Evidence" columns, if present in old files, are ignored.)

_RE_NUMBER_RE   = re.compile(r'RE\s*\(\s*(\d+)\s*\)', re.IGNORECASE)
_FR_NUMBER_RE   = re.compile(r'FR\s*?(\d+)', re.IGNORECASE)


class _ImportRowError(ValueError):
    """Row-level import validation failure — aborts the atomic import."""

_IMPORT_COMPLIANCE_OPTIONS = [
    {'label': 'Yes',       'value': 'yes',       '_for': 'compliance', 'score': 1.0},
    {'label': 'Partially', 'value': 'partially', '_for': 'compliance', 'score': 0.5},
    {'label': 'No',        'value': 'no',        '_for': 'compliance', 'score': 0.0},
    {'label': 'N/A',       'value': 'na',        '_for': 'compliance', 'score': None},
]


def _import_cell(row, idx):
    if idx is None or idx >= len(row):
        return ''
    v = row[idx]
    return '' if v is None else str(v).strip()


def _import_read_rows(upload):
    """Returns (header_row, data_rows) for an uploaded .xlsx or .csv file."""
    name = (upload.name or '').lower()
    if name.endswith('.csv'):
        text = upload.read().decode('utf-8-sig', errors='replace')
        rows = list(csv.reader(io.StringIO(text)))
    elif name.endswith('.xlsx'):
        wb = openpyxl.load_workbook(upload, data_only=True, read_only=True)
        ws = wb.active
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
    else:
        raise ValueError('Only .xlsx or .csv files are supported.')

    rows = [r for r in rows if any(c not in (None, '') for c in r)]
    if not rows:
        return [], []
    header = [(h or '').strip() if isinstance(h, str) else ('' if h is None else str(h).strip())
              for h in rows[0]]
    return header, rows[1:]


def _import_build_header_map(header):
    idx = {}
    for i, h in enumerate(header):
        key = h.strip().lower()
        if key in ('summary/function', 'summary', 'function'):
            idx['phase'] = i
        elif key == 'requirement':
            idx['req_code'] = i
        elif key in ('br/r', 'br/re', 'kind'):
            idx['kind'] = i
        elif key == 'question':
            idx['question'] = i
        elif key == 'response type':
            idx['response_type'] = i
        elif key in ('guidance/description', 'guidance', 'description'):
            idx['guidance'] = i
        elif key == 'evidence required':
            idx['evidence_required'] = i
        elif key in ('fr', 'foundational requirement', 'foundational_requirement',
                     'foundational-requirement'):
            idx['fr'] = i
        elif key in ('min sl', 'min_sl', 'minsl', 'min-sl'):
            idx['min_sl'] = i
        # Retired ML columns (e.g. "ML-1 Evidence") are simply ignored.
    return idx


def _import_parse_fr(raw):
    """Parse an FR cell -> 1..7 or None. Raises ValueError on invalid input."""
    s = (raw or '').strip()
    if not s:
        return None
    m = _FR_NUMBER_RE.search(s.upper())
    if m:
        num = int(m.group(1))
    elif s.isdigit():
        num = int(s)
    else:
        raise ValueError(f'Invalid FR "{raw}" — use 1–7 or FR1–FR7.')
    if num < 1 or num > 7:
        raise ValueError(f'Invalid FR "{raw}" — use 1–7 or FR1–FR7.')
    return num


def _import_parse_min_sl(raw):
    """Parse a Min SL cell -> 1..4 or None. Raises ValueError on invalid."""
    s = (raw or '').strip()
    if not s:
        return None
    try:
        num = int(s)
    except (TypeError, ValueError):
        raise ValueError(f'Invalid Min SL "{raw}" — use 1–4.')
    if num < 1 or num > 4:
        raise ValueError(f'Invalid Min SL "{raw}" — use 1–4.')
    return num


def _import_parse_kind(raw):
    raw = (raw or '').strip().upper()
    if not raw:
        return Requirement.Kind.NONE, 0
    if raw.startswith('RE'):
        m = _RE_NUMBER_RE.search(raw)
        return Requirement.Kind.RE, int(m.group(1)) if m else 1
    if raw.startswith('BR'):
        return Requirement.Kind.BR, 0
    return Requirement.Kind.NONE, 0


def _import_parse_response_type(raw):
    r = (raw or '').lower()
    if 'yes' in r and 'no' in r:
        return ['compliance'], list(_IMPORT_COMPLIANCE_OPTIONS)
    return ['textarea'], []


@api_view(['POST'])
@permission_classes([IsAdmin])
@parser_classes([MultiPartParser, FormParser])
def import_subtype_template_view(request, subtype_id):
    """Bulk-populate a checklist subtype's phases/requirements/questions from
    an uploaded Excel/CSV template. Admin (and super admin) only."""
    try:
        subtype = ChecklistSubtype.objects.get(pk=subtype_id)
    except ChecklistSubtype.DoesNotExist:
        return Response({'detail': 'Checklist subtype not found.'}, status=404)

    upload = request.FILES.get('file')
    if not upload:
        return Response({'detail': 'No file uploaded.'}, status=400)

    try:
        header, data_rows = _import_read_rows(upload)
    except Exception as exc:
        return Response({'detail': f'Could not read file: {exc}'}, status=400)

    if not header:
        return Response({'detail': 'File is empty.'}, status=400)

    idx = _import_build_header_map(header)
    # BR/RE kind header is optional: missing or empty cells mean "no kind"
    # (hidden in the app) rather than defaulting to BR.
    required = ('phase', 'req_code', 'question')
    missing = [r for r in required if r not in idx]
    if missing:
        return Response({
            'detail': 'Missing required column(s): ' + ', '.join(missing),
        }, status=400)

    stats = {'phases_created': 0, 'requirements_created': 0, 'questions_imported': 0}
    excel_row = 1
    req_code = ''

    try:
        with transaction.atomic():
            phase_cache = {}
            req_cache = {}
            req_q_counts = {}
            next_phase_order = subtype.phases.count()
            last_phase_label = ''

            for excel_row, row in enumerate(data_rows, start=2):
                phase_label = _import_cell(row, idx['phase']) or last_phase_label
                req_code    = _import_cell(row, idx['req_code'])
                question    = _import_cell(row, idx['question'])
                if not phase_label or not question:
                    continue
                last_phase_label = phase_label

                phase = phase_cache.get(phase_label)
                if phase is None:
                    phase, created = ChecklistPhaseTemplate.objects.get_or_create(
                        subtype=subtype, label=phase_label,
                        defaults={'order': next_phase_order},
                    )
                    if created:
                        next_phase_order += 1
                        stats['phases_created'] += 1
                    phase_cache[phase_label] = phase

                kind, re_number = _import_parse_kind(_import_cell(row, idx.get('kind')))
                # Phase 2 (SL): optional FR / Min SL columns, row-level errors.
                # Raising (not returning) so the atomic block rolls back.
                try:
                    fr = _import_parse_fr(_import_cell(row, idx.get('fr')))
                    min_sl = _import_parse_min_sl(_import_cell(row, idx.get('min_sl')))
                except ValueError as exc:
                    raise _ImportRowError(
                        f'Import failed at row {excel_row}: {exc}') from exc
                req_key = (phase.id, req_code, kind, re_number)
                requirement = req_cache.get(req_key)
                if requirement is None:
                    requirement, created = Requirement.objects.get_or_create(
                        phase=phase, code=req_code, kind=kind, re_number=re_number,
                        defaults={'order': phase.requirements.count(),
                                  'foundational_req': fr, 'min_sl': min_sl},
                    )
                    if created:
                        stats['requirements_created'] += 1
                    elif fr is not None or min_sl is not None:
                        # Re-imports fill the licensed SL mapping in place.
                        touched = []
                        if fr is not None and requirement.foundational_req != fr:
                            requirement.foundational_req = fr
                            touched.append('foundational_req')
                        if min_sl is not None and requirement.min_sl != min_sl:
                            requirement.min_sl = min_sl
                            touched.append('min_sl')
                        if touched:
                            requirement.save(update_fields=touched)
                    req_cache[req_key] = requirement
                    req_q_counts[req_key] = 0

                req_q_counts[req_key] += 1
                q_index = req_q_counts[req_key]
                if kind == Requirement.Kind.RE:
                    kind_tag = f'RE{re_number}'
                    ref = f'{req_code}-{kind_tag}-{q_index}'
                elif kind == Requirement.Kind.BR:
                    ref = f'{req_code}-BR-{q_index}'
                else:
                    ref = f'{req_code}-{q_index}'

                field_types, options = _import_parse_response_type(
                    _import_cell(row, idx.get('response_type')))
                guidance          = _import_cell(row, idx.get('guidance'))
                # Read and normalize Evidence Required from Excel
                evidence_raw = _import_cell(row, idx.get('evidence_required'))

                evidence_value = str(evidence_raw or '').strip()

                # Determine whether evidence upload is enabled
                if evidence_value.lower() in ('yes', 'y', 'true', '1'):
                    evidence_enabled = True
                    evidence_description = ''

                elif evidence_value.lower() in ('no', 'n', 'false', '0'):
                    evidence_enabled = False
                    evidence_description = ''

                elif evidence_value:
                    # Specific evidence document name, e.g. Risk Assessment Document
                    evidence_enabled = True
                    evidence_description = evidence_value

                else:
                    # Blank Excel cell
                    evidence_enabled = False
                    evidence_description = ''

                # Configure file upload based on Excel evidence value
                if evidence_enabled:
                    if 'file' not in field_types:
                        field_types.append('file')
                else:
                    field_types = [
                        ft for ft in field_types
                        if ft != 'file'
                    ]

                QuestionTemplate.objects.update_or_create(
                    phase=phase, requirement=requirement, ref=ref,
                    defaults={
                        'title': question[:300],
                        'text': question,
                        'field_types': field_types,
                        'options': options,
                        'guidance': guidance,
                        'evidence_required': evidence_description,
                        'file_required': evidence_enabled,
                        'order': q_index - 1,
                    },
                )
                stats['questions_imported'] += 1
    except _ImportRowError as exc:
        logger.error('template import failed subtype=%s err=%s', subtype_id, exc)
        return Response({'detail': str(exc)}, status=400)
    except (DataError, IntegrityError, DatabaseError) as exc:
        logger.error('template import failed subtype=%s err=%s', subtype_id, exc)
        return Response(
            {'detail': f'Import failed at row {excel_row}: {exc}. '
                       f'Requirement code was "{req_code}".'},
            status=400,
        )

    return Response({'detail': 'Import complete.', **stats}, status=201)


# ── Checklists ────────────────────────────────────────────────────────────────

def _record_revision(checklist, user, note=''):
    ChecklistRevision.objects.create(
        checklist=checklist,
        edited_by=user,
        responses_snapshot=checklist.responses,
        is_complete=checklist.is_complete,
        note=note,
    )


# Max per-save response events (autosaves send the whole dict; only diffs log).
MAX_RESPONSE_EVENTS = 100

_INTERNAL_RESPONSE_KEYS = {'_score_snapshot', '_compliance_snapshot'}


def _question_id_of(key):
    base = str(key)
    for suffix in ('_compliance', '_radio', '_checkbox', '_text', '_obs'):
        if base.endswith(suffix):
            return base[:-len(suffix)], suffix
    return base, ''


def _question_display_name(lookup, qid):
    """Human label for activity/history text: 'Q-3.2.1 Unique accounts (1049)'."""
    info = (lookup or {}).get(str(qid))
    if not info:
        return f'Question {qid} (removed)'
    head = ' '.join(x for x in (info.get('ref') or '', info.get('title') or '') if x).strip()
    return f'{head} ({qid})' if head else f'Question {qid}'


def _log_response_changes(user, checklist, old_responses, new_responses):
    """Diff two response dicts into RESPONSE/COMPLIANCE/NOTE change events."""
    from .assessment import normalize_compliance
    try:
        from .reporting import _question_lookup
        _lookup, _ = _question_lookup(checklist)
    except Exception:                                       # noqa: BLE001
        _lookup = {}
    old = old_responses or {}
    new = new_responses or {}
    emitted = 0
    for key in list(new.keys()) + [k for k in old.keys() if k not in new]:
        if emitted >= MAX_RESPONSE_EVENTS:
            break
        if str(key) in _INTERNAL_RESPONSE_KEYS:
            continue
        before, after = old.get(key), new.get(key)
        if before == after:
            continue
        qid, suffix = _question_id_of(key)
        label = _question_display_name(_lookup, qid)
        if suffix == '_compliance':
            event, otype = AuditActivity.Event.COMPLIANCE_CHANGED, 'question'
            before, after = normalize_compliance(before), normalize_compliance(after)
            desc = f'Compliance for {label}: {before or "—"} → {after or "—"}'
        elif suffix in ('_obs', '_text'):
            event, otype = AuditActivity.Event.NOTE_CHANGED, 'question'
            desc = f'Note for {label} changed'
        else:
            event, otype = AuditActivity.Event.RESPONSE_CHANGED, 'question'
            desc = f'Response for {label} changed'
        log_activity(user, event, checklist=checklist, object_type=otype,
                     object_id=qid, question_id=qid,
                     prev_value=before, new_value=after, description=desc)
        emitted += 1


def _audit_field_changes(old, new):
    """Compare editable audit header fields. Returns {field: (before, after)}."""
    watched = ('title', 'client', 'remarks', 'date', 'company')
    diffs = {}
    for field in watched:
        before = getattr(old, field + '_id', None) if field == 'company' else getattr(old, field, None)
        after = getattr(new, field + '_id', None) if field == 'company' else getattr(new, field, None)
        before, after = '' if before is None else str(before), '' if after is None else str(after)
        if before != after:
            diffs[field] = (before, after)
    return diffs


CHECKLIST_ORDER_FIELDS = {
    'id', 'title', 'client', 'date', 'created_at', 'updated_at',
    'is_complete', 'company__name', 'author__username',
    'site', 'site_record__name', 'system_name', 'business_unit', 'audit_cycle', 'is_archived',
}



def _visible_checklists(user, params=None):
    """Audits this user is allowed to see, plus optional search/filter/sort."""
    qs = Checklist.objects.select_related(
        'company', 'author', 'subtype_obj', 'site_record'
    ).all()

    role = get_role(user)
    if role == Role.AUDITOR:
        # Own audits + audits explicitly shared with this auditor.
        shared = ChecklistPermission.objects.filter(user=user).values_list('checklist_id', flat=True)
        qs = qs.filter(Q(author=user) | Q(pk__in=list(shared)))
    # Admin and Viewer roles keep full read visibility.

    if not params:
        return qs

    search = (params.get('search') or '').strip()
    if search:
        qs = qs.filter(
            Q(title__icontains=search) | Q(client__icontains=search) |
            Q(company__name__icontains=search) | Q(remarks__icontains=search) |
            Q(author__username__icontains=search) |
            Q(subtype_obj__label__icontains=search) |
            Q(site_record__name__icontains=search) |
            Q(site_record__location__icontains=search) |
            Q(system_name__icontains=search) |
            Q(business_unit__icontains=search) | Q(audit_cycle__icontains=search) |
            Q(domain__icontains=search)
        )

    # Tag filters (exact, case-insensitive) + standard / part
    site_id = (params.get('site_id') or '').strip()
    if site_id:
        if site_id.isdigit():
            qs = qs.filter(site_record_id=site_id)
        else:
            qs = qs.none()

    site_name = (params.get('site') or '').strip()
    if site_name:
        qs = qs.filter(site_record__name__iexact=site_name)

    for param, field in (('system', 'system_name'),
                         ('business_unit', 'business_unit'),
                         ('audit_cycle', 'audit_cycle'), ('domain', 'domain')):
        val = (params.get(param) or '').strip()
        if val:
            qs = qs.filter(**{f'{field}__iexact': val})

    std = (params.get('standard') or '').strip()
    if std.isdigit():
        qs = qs.filter(subtype_obj__type_group_id=std)

    part = (params.get('part') or '').strip()
    if part:
        ids = [tg.pk for tg in ChecklistTypeGroup.objects.all() if tg.part == part]
        qs = qs.filter(subtype_obj__type_group_id__in=ids)

    company = (params.get('company') or '').strip()
    if company:
        qs = qs.filter(company_id=company) if company.isdigit() else qs.filter(company__name__iexact=company)

    author = (params.get('author') or '').strip()
    if author:
        qs = qs.filter(author_id=author) if author.isdigit() else qs.filter(author__username__iexact=author)

    # Filter by full IEC 62443 subtype label
    subtype = (params.get('subtype') or '').strip()
    if subtype:
        qs = qs.filter(subtype_obj__label__iexact=subtype)

    group = (params.get('audit_group') or '').strip()
    if group:
        qs = qs.filter(audit_group=group)

    state = (params.get('status') or '').strip().lower()
    if state == 'complete':
        qs = qs.filter(is_complete=True, is_archived=False)
    elif state in ('draft', 'in_progress', 'incomplete'):
        qs = qs.filter(is_complete=False)
    elif state == 'archived':
        qs = qs.filter(is_archived=True)

    date_from = (params.get('date_from') or '').strip()
    if date_from:
        qs = qs.filter(date__gte=date_from)

    date_to = (params.get('date_to') or '').strip()
    if date_to:
        qs = qs.filter(date__lte=date_to)

    ordering = (params.get('ordering') or '-created_at').strip()
    if ordering.lstrip('-') in CHECKLIST_ORDER_FIELDS:
        qs = qs.order_by(ordering)
    else:
        qs = qs.order_by('-created_at')

    return qs

@api_view(['POST'])
@permission_classes([IsAdminOrAuditor])
def start_audit_view(request):
    """
    New Conduct-Audit flow:
        company (existing id or new name) + one or more checklist subtypes
        + shared audit details  →  one Checklist record per selected subtype,
        all tied together by a single audit_group id.

    Phase 2 (SL): when a selected subtype's standard has sl_enabled, a
    zone is required (existing zone_ids and/or inline new_zones) and one
    checklist is created per zone for that subtype, in the same
    audit_group.
    """
    data = request.data or {}

    # ── Company: select an existing one or save a newly typed name ──────────
    company = None
    company_id = data.get('company_id')
    company_name = (data.get('company_name') or '').strip()
    if company_id:
        company = Company.objects.filter(pk=company_id).first()
    if company is None and company_name:
        company = Company.objects.filter(name__iexact=company_name).first()
        if company is None:
            company = Company.objects.create(
                name=company_name,
                sector=(data.get('sector') or '').strip(),
                created_by=request.user,
            )
    if company is None:
        return Response(
            {'detail': 'Select an existing company or enter a new company name.'},
            status=400,
        )

    # Site is stored as a Site-table row owned by this Company.
    # Accept site_id for existing Sites and site_name/site (legacy) for new Sites.
    selected_site = None
    selected_site_id = data.get('site_id')
    if selected_site_id:
        selected_site = Site.objects.filter(
            pk=selected_site_id, company_id=company.pk
        ).first()
        if selected_site is None:
            return Response(
                {'site_id': 'The selected site does not belong to the selected company.'},
                status=400,
            )
    else:
        selected_site_name = (
            data.get('site_name') or data.get('site') or ''
        ).strip()
        selected_site_location = (
            data.get('site_location') or data.get('location') or ''
        ).strip()
        if selected_site_name:
            selected_site, _ = Site.objects.get_or_create(
                company=company,
                name=selected_site_name,
                defaults={
                    'location': selected_site_location,
                    'description': (data.get('site_description') or '').strip(),
                },
            )
            # If an existing same-name Site was found and location is supplied,
            # update its location only when it is currently blank.
            if selected_site and selected_site_location and not selected_site.location:
                selected_site.location = selected_site_location
                selected_site.save(update_fields=['location', 'updated_at'])

    subtype_ids = data.get('subtypes') or []
    if isinstance(subtype_ids, (str, int)):
        subtype_ids = [subtype_ids]
    subtypes = list(ChecklistSubtype.objects.filter(pk__in=subtype_ids).select_related('type_group'))
    if not subtypes:
        return Response({'detail': 'Select at least one checklist.'}, status=400)

    # ── Phase 2 (SL): resolve zones for SL-enabled subtypes ────────────────
    sl_subtypes = [st for st in subtypes
                   if (st.type_group.resolved_features.get('sl_enabled'))]
    plain_subtypes = [st for st in subtypes if st not in sl_subtypes]
    zone_ids = data.get('zone_ids') or []
    if isinstance(zone_ids, (str, int)):
        zone_ids = [zone_ids]
    new_zones_in = data.get('new_zones') or []
    if isinstance(new_zones_in, dict):
        new_zones_in = [new_zones_in]
    zones = []
    if sl_subtypes:
        existing = list(Zone.objects.filter(pk__in=zone_ids, company=company)) \
            if zone_ids else []
        if zone_ids and len(existing) != len({int(z) for z in zone_ids}):
            return Response(
                {'detail': 'Unknown zone(s) — zones must belong to the audit\'s company.'},
                status=400)
        zones = list(existing)
        for i, z_in in enumerate(new_zones_in):
            if not isinstance(z_in, dict):
                return Response(
                    {'detail': f'new_zones[{i}] must be an object.'}, status=400)
            ser = ZoneSerializer(data={
                'name': (z_in.get('name') or '').strip(),
                'kind': (z_in.get('kind') or 'zone').strip(),
                'description': (z_in.get('description') or '').strip(),
                'sl_t': z_in.get('sl_t') or {},
                'sl_c': z_in.get('sl_c') or {},
                'sl_t_rationale': (z_in.get('sl_t_rationale') or '').strip(),
            })
            if not ser.is_valid():
                return Response(
                    {'detail': f'new_zones[{i}] is invalid.',
                     'errors': ser.errors},
                    status=400)
            zones.append(ser.save(company=company, created_by=request.user))
            log_activity(request.user, AuditActivity.Event.ZONE_CREATED,
                         object_type='zone', object_id=zones[-1].pk,
                         description=f'Zone "{zones[-1].name}" created for '
                                     f'{company.name} (audit start)',
                         metadata={'company_id': company.pk,
                                   'company': company.name})
        if not zones:
            return Response(
                {'detail': 'This audit includes SL-enabled checklists — '
                           'select at least one zone/conduit or create one '
                           '(with SL-T targets).'},
                status=400)
    elif zone_ids or new_zones_in:
        return Response(
            {'detail': 'Zones only apply to SL-enabled checklists.'},
            status=400)

    # Auditors to grant edit access to, so the audit shows up on their
    # dashboard immediately instead of requiring a separate admin step.
    auditor_ids = data.get('auditor_ids') or []
    if isinstance(auditor_ids, (str, int)):
        auditor_ids = [auditor_ids]
    auditors = list(User.objects.filter(pk__in=auditor_ids, profile__role=Role.AUDITOR)) \
        if auditor_ids and get_role(request.user) == Role.ADMIN else []

    group   = uuid.uuid4()
    title   = (data.get('title') or '').strip()
    date    = data.get('date') or timezone.now().date()
    remarks = (data.get('remarks') or '').strip()
    tags = {k: (str(data.get(k) or '').strip()[:200])
            for k in ('system_name', 'business_unit', 'audit_cycle', 'domain')}
    # Keep the legacy Checklist.site label synchronized for existing consumers,
    # but use Site table relation as the source of truth.

    # (subtype, zone|None) work plan: one checklist per zone for SL
    # subtypes, one checklist for the rest.
    plan = [(st, None) for st in plain_subtypes]
    for st in sl_subtypes:
        for zone in zones:
            plan.append((st, zone))

    created = []
    with transaction.atomic():
        for st, zone in plan:
            base = title or f'{company.name} — {st.label}'
            obj = Checklist.objects.create(
                title=(base if zone is None or len(zones) <= 1
                       else f'{base} — {zone.name}'),
                client=company.name,
                company=company,
                site_record=selected_site,
                audit_group=group,
                author=request.user,
                date=date,
                remarks=remarks,
                checklist_type=st.type_group.label,
                subtype=st.label,
                subtype_obj=st,
                zone=zone,
                responses={},
                **tags,
            )
            _record_revision(obj, request.user, note='Created')
            for auditor in auditors:
                ChecklistPermission.objects.update_or_create(
                    checklist=obj, user=auditor,
                    defaults={'access_level': ChecklistPermission.AccessLevel.EDIT, 'granted_by': request.user},
                )
            meta = {**audit_snapshot(obj), 'audit_group': str(group)}
            if zone is not None:
                meta['zone'] = {'id': zone.pk, 'name': zone.name, 'kind': zone.kind}
            log_activity(request.user, AuditActivity.Event.AUDIT_CREATED, checklist=obj,
                         object_type='audit', object_id=obj.pk,
                         description=(f'Audit "{obj.title}" created'
                                      if zone is None else
                                      f'Audit "{obj.title}" created for zone "{zone.name}"'),
                         metadata=meta)
            created.append(obj)

    return Response({
        'audit_group': str(group),
        'company': CompanySerializer(company).data,
        'zones': ZoneSerializer(zones, many=True).data,
        'checklists': ChecklistSerializer(created, many=True, context={'request': request}).data,
    }, status=201)


class OptionalPagePagination(PageNumberPagination):
    """NFR-16: paginate only when the client asks (?page=N&page_size=M), so existing
    consumers keep receiving the plain list while the UI scales to 1000+ audits."""
    page_size_query_param = 'page_size'
    max_page_size = 200

    def get_page_size(self, request):
        if 'page' not in request.query_params and 'page_size' not in request.query_params:
            return None
        return super().get_page_size(request) or 50


class ChecklistListCreateView(generics.ListCreateAPIView):
    serializer_class = ChecklistSerializer
    pagination_class = OptionalPagePagination

    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsAdminOrAuditor()]
        return [CanViewChecklists()]

    def get_queryset(self):
        # select_related removes the per-row author/profile/standard/company queries.
        return _visible_checklists(self.request.user, self.request.query_params).select_related(
            'author__profile', 'company', 'zone', 'subtype_obj__type_group')

    def perform_create(self, serializer):
        with transaction.atomic():
            obj = serializer.save(author=self.request.user)
            _record_revision(obj, self.request.user, note='Created')
            log_activity(self.request.user, AuditActivity.Event.AUDIT_CREATED, checklist=obj,
                         object_type='audit', object_id=obj.pk,
                         description=f'Audit "{obj.title}" created',
                         metadata=audit_snapshot(obj))

        auditor_ids = self.request.data.get('auditor_ids') or []
        if isinstance(auditor_ids, (str, int)):
            auditor_ids = [auditor_ids]
        if auditor_ids and get_role(self.request.user) == Role.ADMIN:
            for auditor in User.objects.filter(pk__in=auditor_ids, profile__role=Role.AUDITOR):
                ChecklistPermission.objects.update_or_create(
                    checklist=obj, user=auditor,
                    defaults={'access_level': ChecklistPermission.AccessLevel.EDIT, 'granted_by': self.request.user},
                )


class ChecklistDetailView(generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [CanViewChecklists, ChecklistObjectPermission]

    def get_serializer_class(self):
        if self.request.method == 'GET':
            return ChecklistDetailSerializer
        return ChecklistSerializer

    def get_queryset(self):
        # Auditors can only retrieve their own audits (or ones explicitly shared
        # with them); object permissions enforce write access on top of that.
        return _visible_checklists(self.request.user).prefetch_related(
            'files__question_mappings')

    def perform_update(self, serializer):
        # _note is not a model field — read it directly from request data
        note = self.request.data.get('_note', 'Updated')
        before = self.get_object()
        old_responses, old_complete = dict(before.responses or {}), before.is_complete
        old_ml_default = before.ml_target_default
        old_zone_id = before.zone_id
        with transaction.atomic():
            obj = serializer.save()
            _record_revision(obj, self.request.user, note=note)
            user = self.request.user
            if old_zone_id != obj.zone_id:
                log_activity(user, AuditActivity.Event.AUDIT_UPDATED,
                             checklist=obj, object_type='audit',
                             object_id=obj.pk,
                             prev_value=old_zone_id, new_value=obj.zone_id,
                             description='Audit zone changed '
                                         f'{getattr(before.zone, "name", None) or "—"} → '
                                         f'{getattr(obj.zone, "name", None) or "—"}',
                             metadata={'fields': {'zone': [old_zone_id, obj.zone_id]}})
            if old_complete != obj.is_complete:
                event = (AuditActivity.Event.AUDIT_COMPLETED if obj.is_complete
                         else AuditActivity.Event.AUDIT_REOPENED)
                log_activity(user, event, checklist=obj, object_type='audit',
                             object_id=obj.pk,
                             description=(f'Audit "{obj.title}" marked complete'
                                          if obj.is_complete else
                                          f'Audit "{obj.title}" reopened'),
                             metadata=audit_snapshot(obj))
            if old_ml_default != obj.ml_target_default:
                log_activity(user, AuditActivity.Event.MATURITY_TARGET_CHANGED,
                             checklist=obj, object_type='audit',
                             object_id=obj.pk,
                             prev_value=old_ml_default, new_value=obj.ml_target_default,
                             description='Audit-wide ML default target changed '
                                         f'{old_ml_default or "—"} → {obj.ml_target_default or "—"}',
                             metadata={'scope': 'audit_default'})
            diffs = _audit_field_changes(before, obj)
            if diffs:
                log_activity(user, AuditActivity.Event.AUDIT_UPDATED, checklist=obj,
                             object_type='audit', object_id=obj.pk,
                             description=f'Audit "{obj.title}" updated ({", ".join(sorted(diffs))})',
                             metadata={'fields': {k: list(v) for k, v in diffs.items()}})
            _log_response_changes(user, obj, old_responses, obj.responses or {})

    def destroy(self, request, *args, **kwargs):
        if get_role(request.user) != Role.ADMIN:
            return Response({'detail': 'Only Admins can delete checklists.'}, status=403)
        obj = self.get_object()
        if obj.is_archived:
            # Archived audits are permanent — no role, Admin included, may delete them.
            return Response({'detail': 'Archived audits are permanent records and cannot be deleted.',
                             'archived': True}, status=409)
        with transaction.atomic():
            log_activity(request.user, AuditActivity.Event.AUDIT_DELETED, checklist=obj,
                         object_type='audit', object_id=obj.pk,
                         description=f'Audit "{obj.title}" deleted',
                         metadata=audit_snapshot(obj))
            obj.delete()
        return Response(status=204)


# ── File upload ───────────────────────────────────────────────────────────────

import os

ALLOWED_MIME_EXT_MAP = {
    'pdf':  ['application/pdf'],
    'docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document',
             'application/msword'],
    'xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
             'application/vnd.ms-excel'],
    'png':  ['image/png'],
    'jpg':  ['image/jpeg', 'image/jpg'],
    'jpeg': ['image/jpeg'],
    'gif':  ['image/gif'],
    'txt':  ['text/plain'],
    'csv':  ['text/csv', 'text/plain'],
    'zip':  ['application/zip', 'application/x-zip-compressed'],
}

def _ext_from_name(name):
    return os.path.splitext(name)[1].lstrip('.').lower()


# Max extra questions a single evidence file may be linked to.
MAX_LINKED_QUESTIONS = 50


def _clean_link_keys(raw, *, primary=''):
    """Validate a list of extra question keys for evidence linking.

    Returns (keys, error). Keys are normalized to stripped strings,
    de-duplicated (order preserved), and never include the file's own
    primary question_key. Only question-scope links are supported —
    phase_*/checklist keys are rejected.
    """
    import json as _json
    if raw in (None, ''):
        return [], None
    if isinstance(raw, str):
        s = raw.strip()
        if not s:
            return [], None
        try:
            parsed = _json.loads(s)
        except ValueError:
            parsed = [p.strip() for p in s.split(',')]
        items = parsed if isinstance(parsed, list) else [parsed]
    elif isinstance(raw, (list, tuple)):
        items = list(raw)
    else:
        return None, 'linked_question_keys must be a list of question keys.'
    keys = []
    for item in items:
        k = str(item or '').strip()
        if not k or k in keys:
            continue
        if len(k) > 300:
            return None, f'Invalid question key "{k[:40]}".'
        if k == str(primary or '').strip():
            continue  # already the primary question — no extra link needed
        if k == 'checklist' or k.startswith('phase_'):
            return None, 'Evidence can only be linked to other questions.'
        keys.append(k)
    if len(keys) > MAX_LINKED_QUESTIONS:
        return None, f'A file can be linked to at most {MAX_LINKED_QUESTIONS} questions.'
    return keys, None


def _attached_count(checklist, qkey):
    """Distinct current files attached to a question (primary or mapped)."""
    qs = ChecklistFile.objects.filter(checklist=checklist, is_current=True)
    return (qs.filter(Q(question_key=qkey) |
                      Q(question_mappings__question_key=qkey,
                        question_mappings__checklist=checklist))
              .distinct().count())


def _touch_checklist(checklist_id):
    """Bump Checklist.updated_at so the assessment cache key changes.

    The assessment cache key is assessment_key(pk, updated_at); any write
    to ML/SL or evidence data must invalidate it. auto_now updates on
    save(), but bulk paths use an explicit timestamp update instead.
    """
    from django.utils import timezone as _tz
    Checklist.objects.filter(pk=checklist_id).update(updated_at=_tz.now())


def _publish_checklist_changed(checklist, event='maturity.updated'):
    """Best-effort SSE notice so open pages refresh (process-local SSE)."""
    try:
        from .events import publish as _publish
        seen = set()
        try:
            if getattr(checklist, 'author_id', None):
                seen.add(checklist.author_id)
        except Exception:  # noqa: BLE001
            pass
        try:
            for uid in (ChecklistPermission.objects
                        .filter(checklist_id=getattr(checklist, 'pk', None))
                        .values_list('user_id', flat=True)):
                seen.add(uid)
        except Exception:  # noqa: BLE001
            pass
        for uid in seen:
            try:
                _publish(uid, event, {'checklist_id': getattr(checklist, 'pk', None)})
            except Exception:  # noqa: BLE001
                pass
    except Exception:  # noqa: BLE001
        pass


EVIDENCE_KINDS = ('', 'procedure', 'record', 'metric')


def _clean_evidence_kind(raw):
    """Validate the Phase 1 ML evidence type. Returns (kind, error)."""
    kind = str(raw or '').strip().lower()
    if kind in EVIDENCE_KINDS:
        return kind, None
    return None, (f'evidence_kind must be one of: unspecified, procedure, '
                  f'record, metric (got "{raw}").')


def _store_upload(request, checklist, f, question_key, scope, q_config,
                   max_mb, max_files, extra_links, created_count,
                   evidence_kind=''):
    """Validate + store one uploaded file. Returns the ChecklistFile, or a
    DRF error Response when validation fails (caller rolls back)."""
    # Validate file size
    if f.size > max_mb * 1024 * 1024:
        return Response(
            {'detail': f'"{f.name}" exceeds the {max_mb} MB limit for this question.'},
            status=400,
        )

    # Validate file type
    if q_config and q_config.allowed_types:
        ext = _ext_from_name(f.name)
        allowed_mimes = []
        for at in q_config.allowed_types:
            allowed_mimes.extend(ALLOWED_MIME_EXT_MAP.get(at.lower(), []))
        if ext not in [t.lower() for t in q_config.allowed_types] and \
           f.content_type not in allowed_mimes:
            allowed_str = ', '.join(q_config.allowed_types)
            return Response(
                {'detail': f'File type not allowed. Allowed types: {allowed_str}'},
                status=400,
            )

    # A re-upload of the same document name becomes a NEW VERSION; the
    # previous version is preserved (never overwritten or deleted).
    previous = (ChecklistFile.objects
                .filter(checklist=checklist, question_key=question_key,
                        original_name=f.name, is_current=True)
                .order_by('-version').first())

    # Validate max distinct documents per question (versions don't count)
    if scope == ChecklistFile.SCOPE_QUESTION and question_key and previous is None:
        distinct = (ChecklistFile.objects
                    .filter(checklist=checklist, question_key=question_key,
                            is_current=True)
                    .count())
        if distinct + created_count >= max_files:
            return Response(
                {'detail': f'Maximum {max_files} file(s) allowed for this question.'},
                status=400,
            )

    # Linking must respect each target question's max-files limit too.
    for target in extra_links:
        t_config = None
        try:
            t_config = QuestionTemplate.objects.get(pk=int(target))
        except (QuestionTemplate.DoesNotExist, ValueError):
            pass
        t_max = t_config.max_files if t_config else 5
        if _attached_count(checklist, target) >= t_max:
            return Response(
                {'detail': f'Maximum {t_max} file(s) allowed for the linked question.'},
                status=400,
            )

    # A new version of the same document keeps the previous version's
    # question mappings, plus any links supplied with this upload.
    carry = ([m.question_key for m in previous.question_mappings.all()]
             if previous else [])
    wanted = list(dict.fromkeys(carry + extra_links))
    if len(wanted) > MAX_LINKED_QUESTIONS:
        return Response(
            {'detail': f'A file can be linked to at most {MAX_LINKED_QUESTIONS} questions.'},
            status=400,
        )

    # SHA-256 of the exact bytes stored, for integrity verification.
    digest = hashlib.sha256()
    for chunk in f.chunks():
        digest.update(chunk)
    f.seek(0)

    # AES-256-GCM at rest: the SHA-256 above is of the original bytes; the stored
    # blob is encrypted and decrypted again on retrieval (hash re-verified there).
    from django.core.files.base import ContentFile
    from .crypto import encrypt_bytes
    plain = f.read()
    f.seek(0)
    stored = ContentFile(encrypt_bytes(plain), name=f.name)
    title = (request.data.get('title') or '').strip()[:200]
    description = (request.data.get('description') or '').strip()[:5000]

    obj = ChecklistFile.objects.create(
        checklist=checklist, question_key=question_key, scope=scope,
        file=stored, original_name=f.name, encrypted=True,
        title=title, description=description,
        integrity_status='ok',
        mime_type=f.content_type or '', size_bytes=f.size,
        uploaded_by=request.user,
        sha256=digest.hexdigest(),
        version=(previous.version + 1) if previous else 1,
        is_current=True,
        replaces=previous,
        evidence_kind=evidence_kind or '',
    )
    # Old versions keep their own mapping rows (audit history intact).
    for key in wanted:
        EvidenceQuestionMapping.objects.get_or_create(
            evidence=obj, question_key=key,
            defaults={'checklist': checklist, 'created_by': request.user},
        )
    if previous:
        # Versioning keeps the old row (never deleted); it is just no longer
        # the current version of that document.
        previous.is_current = False
        previous.save(update_fields=['is_current'])
        log_activity(request.user, AuditActivity.Event.EVIDENCE_VERSIONED, checklist=checklist,
                     object_type='evidence', object_id=obj.pk, question_id=question_key,
                     evidence_id=obj.pk, evidence_version=obj.version,
                     description=f'Evidence "{obj.original_name}" updated to version {obj.version}',
                     metadata={'previous_version': previous.version})
    else:
        log_activity(request.user, AuditActivity.Event.EVIDENCE_UPLOADED, checklist=checklist,
                     object_type='evidence', object_id=obj.pk, question_id=question_key,
                     evidence_id=obj.pk, evidence_version=obj.version,
                     description=f'Evidence "{obj.original_name}" uploaded',
                     metadata={'size_bytes': obj.size_bytes, 'mapped_to': wanted})
    return obj


@api_view(['GET', 'POST'])
@permission_classes([CanViewChecklists])
@parser_classes([MultiPartParser, FormParser])
def upload_file_view(request, checklist_id):
    try:
        checklist = Checklist.objects.get(pk=checklist_id)
    except Checklist.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)

    # GET — list evidence (current versions by default; ?versions=all for history)
    if request.method == 'GET':
        if get_checklist_access(request.user, checklist) is None:
            return Response({'detail': 'Not found.'}, status=404)
        files = (ChecklistFile.objects.filter(checklist=checklist)
                 .select_related('uploaded_by').prefetch_related('question_mappings'))
        if (request.query_params.get('versions') or '').lower() not in ('all', '1', 'true'):
            files = files.filter(is_current=True)
        qkey = (request.query_params.get('question_key') or '').strip()
        if qkey:
            # A question sees files uploaded to it AND files mapped to it
            # from other questions (EvidenceQuestionMapping).
            files = files.filter(
                Q(question_key=qkey) |
                Q(question_mappings__question_key=qkey,
                  question_mappings__checklist=checklist)).distinct()
        search = (request.query_params.get('search') or '').strip()
        if search:
            files = files.filter(Q(original_name__icontains=search) |
                                 Q(sha256__icontains=search) |
                                 Q(uploaded_by__username__icontains=search))
        ordering = (request.query_params.get('ordering') or '-uploaded_at').strip()
        if ordering.lstrip('-') in ('uploaded_at', 'original_name', 'size_bytes', 'version'):
            files = files.order_by(ordering)
        return Response(ChecklistFileSerializer(files, many=True, context={'request': request}).data)

    # POST — upload a file
    access = get_checklist_access(request.user, checklist)
    if access != 'edit':
        return _no_edit(checklist)

    uploads = request.FILES.getlist('file') or request.FILES.getlist('files')
    if not uploads:
        return Response({'detail': 'No file provided.'}, status=400)

    features = checklist.features
    if not features['evidence_upload']:
        return Response({'detail': 'Evidence upload is disabled for this standard.'}, status=400)

    question_key = request.data.get('question_key', '')
    scope        = request.data.get('scope', ChecklistFile.SCOPE_QUESTION)
    if scope == ChecklistFile.SCOPE_REQUIREMENT:
        return Response({'detail': 'Requirement evidence is not supported.'}, status=400)

    # Phase 1 (ML): evidence type for the maturity evidence gate.
    evidence_kind, kind_err = _clean_evidence_kind(
        request.data.get('evidence_kind', ''))
    if kind_err:
        return Response({'detail': kind_err}, status=400)

    # Optional: link the upload to extra questions up front.
    extra_links, link_err = _clean_link_keys(request.data.get('linked_question_keys'),
                                             primary=question_key)
    if link_err:
        return Response({'detail': link_err}, status=400)
    if extra_links and scope != ChecklistFile.SCOPE_QUESTION:
        return Response({'detail': 'Only question evidence can be linked to other questions.'},
                        status=400)

    # Load question config for validation (if linked to a specific question)
    q_config = None
    if scope == ChecklistFile.SCOPE_QUESTION and question_key:
        try:
            q_config = QuestionTemplate.objects.get(pk=int(question_key))
        except (QuestionTemplate.DoesNotExist, ValueError):
            pass

    max_mb    = q_config.max_file_size_mb if q_config else 10
    max_files = (q_config.max_files if q_config else 5)

    created = []
    try:
        with transaction.atomic():
            for f in uploads:
                stored = _store_upload(request, checklist, f, question_key, scope,
                                       q_config, max_mb, max_files, extra_links, len(created),
                                       evidence_kind=evidence_kind)
                if isinstance(stored, Response):
                    # Validation failed — roll the whole batch back.
                    transaction.set_rollback(True)
                    return stored
                created.append(stored)
    except DatabaseError as exc:
        logger.error('evidence upload failed checklist=%s name=%s err=%s',
                     checklist.pk, getattr(f, 'name', ''), exc)
        return Response({'detail': 'Could not store the uploaded file. Please try again.'}, status=400)

    # Evidence feeds the ML gate: bump the cache key + notify open pages.
    _touch_checklist(checklist.pk)
    _publish_checklist_changed(checklist, event='evidence.updated')
    data = ChecklistFileSerializer(created, many=True, context={'request': request}).data
    return Response(data[0] if len(data) == 1 else data, status=201)


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def download_file_view(request, checklist_id, file_id):
    """Stream one evidence file (permission-checked).

    Unlike the raw /media/ URL this endpoint:
      * enforces the same view permission as the rest of the audit, and
      * returns a JSON 410 (instead of Django's HTML 404 page) when the
        database row exists but the bytes are gone from MEDIA_ROOT, so the
        frontend can show "missing — please re-upload" instead of a dead link.
    """
    try:
        obj = ChecklistFile.objects.select_related('checklist').get(
            pk=file_id, checklist_id=checklist_id)
    except ChecklistFile.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if get_checklist_access(request.user, obj.checklist) is None:
        return Response({'detail': 'Not found.'}, status=404)

    name = obj.file.name if obj.file else ''
    if not name or not obj.file.storage.exists(name):
        return Response(
            {'detail': 'File is no longer available on the server. '
                       'It may have been removed from storage — please re-upload it.'},
            status=410,
        )
    import io as _io
    from .crypto import IntegrityError as _CryptoIntegrity, decrypt_bytes
    try:
        with obj.file.open('rb') as fh:
            blob = fh.read()
    except OSError:
        return Response(
            {'detail': 'File is no longer available on the server. '
                       'It may have been removed from storage — please re-upload it.'},
            status=410,
        )
    # NFR-13: verify the SHA-256 recorded at upload on EVERY retrieval; a mismatch
    # (or failed decryption) blocks the download and is flagged + audited.
    problem = ''
    try:
        data = decrypt_bytes(blob)
    except _CryptoIntegrity as exc:
        data, problem = b'', str(exc)
    if not problem and obj.sha256 and hashlib.sha256(data).hexdigest() != obj.sha256:
        problem = 'The file content does not match the SHA-256 recorded at upload.'
    ChecklistFile.objects.filter(pk=obj.pk).update(
        integrity_status='mismatch' if problem else 'ok', integrity_checked_at=timezone.now())
    if problem:
        log_activity(request.user, AuditActivity.Event.EVIDENCE_INTEGRITY, checklist=obj.checklist,
                     object_type='evidence', object_id=obj.pk, prev_value=obj.sha256, new_value='mismatch',
                     description=f'INTEGRITY FAILURE for "{obj.original_name}" v{obj.version}: {problem}',
                     metadata={'file_id': obj.pk, 'expected_sha256': obj.sha256})
        return Response({'detail': f'Integrity check failed — {problem} The file was not released.',
                         'integrity': 'mismatch'}, status=409)
    handle = _io.BytesIO(data)
    response = FileResponse(
        handle,
        content_type=obj.mime_type or 'application/octet-stream',
    )
    response['X-Content-SHA256'] = obj.sha256
    # Inline so PDFs/images open in the browser tab; download attr still works.
    safe_name = (obj.original_name or 'file').replace('"', '')
    response['Content-Disposition'] = f'inline; filename="{safe_name}"'
    return response


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([CanViewChecklists])
def delete_file_view(request, checklist_id, file_id):

    try:
        obj = ChecklistFile.objects.get(pk=file_id, checklist_id=checklist_id)
    except ChecklistFile.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)

    if request.method == 'GET':
        # Serve file metadata for admin
        if get_checklist_access(request.user, obj.checklist) is None:
            return Response({'detail': 'Not found.'}, status=404)
        return Response(ChecklistFileSerializer(obj, context={'request': request}).data)

    access = get_checklist_access(request.user, obj.checklist)
    if access != 'edit':
        return _no_edit(obj.checklist)

    if request.method == 'PATCH':
        # Phase 1 (ML): retag the evidence type. Current version only;
        # history rows keep the kind they were uploaded with.
        data = request.data if isinstance(request.data, dict) else {}
        # FR-15: title / description are editable evidence metadata.
        meta_changed = {}
        for fld, limit in (('title', 200), ('description', 5000)):
            if fld in data:
                val = str(data.get(fld) or '').strip()[:limit]
                if val != getattr(obj, fld):
                    meta_changed[fld] = (getattr(obj, fld), val)
                    setattr(obj, fld, val)
        if meta_changed:
            obj.save(update_fields=list(meta_changed))
            log_activity(request.user, AuditActivity.Event.EVIDENCE_NOTE_CHANGED,
                         checklist=obj.checklist, object_type='evidence', object_id=obj.pk,
                         question_id=obj.question_key, evidence_id=obj.pk, evidence_version=obj.version,
                         prev_value={k: v[0] for k, v in meta_changed.items()},
                         new_value={k: v[1] for k, v in meta_changed.items()},
                         description=f'Evidence "{obj.original_name}" metadata updated ({", ".join(meta_changed)})')
            _touch_checklist(obj.checklist_id)
        if 'evidence_kind' not in data:
            if meta_changed:
                return Response(ChecklistFileSerializer(obj, context={'request': request}).data)
            return Response({'detail': 'evidence_kind, title or description is required.'}, status=400)
        kind, kind_err = _clean_evidence_kind(data.get('evidence_kind', ''))
        if kind_err:
            return Response({'detail': kind_err}, status=400)
        if obj.evidence_kind != kind:
            prev = obj.evidence_kind
            obj.evidence_kind = kind
            obj.save(update_fields=['evidence_kind'])
            log_activity(request.user, AuditActivity.Event.EVIDENCE_NOTE_CHANGED,
                         checklist=obj.checklist,
                         object_type='evidence', object_id=obj.pk,
                         question_id=obj.question_key,
                         evidence_id=obj.pk, evidence_version=obj.version,
                         prev_value=prev, new_value=kind,
                         description=f'Evidence "{obj.original_name}" type set to '
                                     f'{kind or "unspecified"}')
            _touch_checklist(obj.checklist_id)
        return Response(ChecklistFileSerializer(obj, context={'request': request}).data)
    checklist = obj.checklist
    with transaction.atomic():
        if obj.replaces_id:
            # Roll back to the previous version instead of destroying the history.
            prev = obj.replaces
            prev.is_current = True
            prev.save(update_fields=['is_current'])
            log_activity(request.user, AuditActivity.Event.EVIDENCE_RESTORED, checklist=checklist,
                         object_type='evidence', object_id=prev.pk, question_id=prev.question_key,
                         evidence_id=prev.pk, evidence_version=prev.version,
                         description=f'Evidence "{prev.original_name}" restored to version {prev.version}')
        log_activity(request.user, AuditActivity.Event.EVIDENCE_DELETED, checklist=checklist,
                     object_type='evidence', object_id=obj.pk, question_id=obj.question_key,
                     evidence_id=obj.pk, evidence_version=obj.version,
                     description=f'Evidence "{obj.original_name}" (v{obj.version}) deleted')
        # The bytes may already be gone from disk (orphan row) — the DB row
        # must still be removable, so never let a missing file abort this.
        try:
            obj.file.delete(save=False)
        except OSError:
            pass
        obj.delete()
        _touch_checklist(checklist.pk)
        _publish_checklist_changed(checklist, event='evidence.updated')
    return Response(status=204)


@api_view(['POST', 'PATCH', 'DELETE'])
@permission_classes([CanViewChecklists])
def file_links_view(request, checklist_id, file_id, question_key=None):
    """Map one evidence item to extra questions (or unmap / edit the note).

    POST   /checklists/<id>/files/<file_id>/links/               {question_key, notes?}
    PATCH  /checklists/<id>/files/<file_id>/links/<question_key>/ {notes}
    DELETE /checklists/<id>/files/<file_id>/links/<question_key>/
    """
    try:
        checklist = Checklist.objects.get(pk=checklist_id)
    except Checklist.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    try:
        obj = ChecklistFile.objects.get(pk=file_id, checklist_id=checklist_id)
    except ChecklistFile.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if get_checklist_access(request.user, checklist) is None:
        return Response({'detail': 'Not found.'}, status=404)

    if obj.scope != ChecklistFile.SCOPE_QUESTION:
        return Response({'detail': 'Only question evidence can be linked to other questions.'},
                        status=400)

    if request.method == 'POST':
        if get_checklist_access(request.user, checklist) != 'edit':
            return _no_edit(checklist)
        data = request.data if isinstance(request.data, dict) else {}
        notes = str(data.get('notes') or '')[:2000]
        keys, err = _clean_link_keys([data.get('question_key')], primary=obj.question_key)
        if err:
            return Response({'detail': err}, status=400)
        if not keys:
            return Response({'detail': 'question_key is required.'}, status=400)
        target = keys[0]
        mapping = EvidenceQuestionMapping.objects.filter(
            evidence=obj, question_key=target).first()
        if mapping is None:
            with transaction.atomic():
                t_config = None
                try:
                    t_config = QuestionTemplate.objects.get(pk=int(target))
                except (QuestionTemplate.DoesNotExist, ValueError):
                    pass
                t_max = t_config.max_files if t_config else 5
                if _attached_count(checklist, target) >= t_max:
                    return Response(
                        {'detail': f'Maximum {t_max} file(s) allowed for the linked question.'},
                        status=400,
                    )
                if EvidenceQuestionMapping.objects.filter(evidence=obj).count() >= MAX_LINKED_QUESTIONS:
                    return Response(
                        {'detail': f'A file can be linked to at most {MAX_LINKED_QUESTIONS} questions.'},
                        status=400,
                    )
                mapping = EvidenceQuestionMapping.objects.create(
                    evidence=obj, checklist=checklist, question_key=target,
                    notes=notes, created_by=request.user,
                )
                log_activity(request.user, AuditActivity.Event.EVIDENCE_MAPPED, checklist=checklist,
                             object_type='evidence', object_id=obj.pk, question_id=target,
                             evidence_id=obj.pk, evidence_version=obj.version,
                             description=f'Evidence "{obj.original_name}" mapped to question {target}',
                             metadata={'notes': notes} if notes else {})
                _touch_checklist(checklist.pk)
                _publish_checklist_changed(checklist, event='evidence.updated')
            status_code = 201
        else:
            status_code = 200
            if notes and mapping.notes != notes:
                prev_notes = mapping.notes
                mapping.notes = notes
                mapping.save(update_fields=['notes'])
                log_activity(request.user, AuditActivity.Event.EVIDENCE_NOTE_CHANGED, checklist=checklist,
                             object_type='evidence', object_id=obj.pk, question_id=target,
                             evidence_id=obj.pk, evidence_version=obj.version,
                             prev_value=prev_notes, new_value=notes,
                             description=f'Evidence "{obj.original_name}" mapping note updated (Q{target})')
        return Response(ChecklistFileSerializer(obj, context={'request': request}).data,
                        status=status_code)

    # PATCH / DELETE act on one mapping row (never on the file itself)
    if get_checklist_access(request.user, checklist) != 'edit':
        return _no_edit(checklist)
    target = str(question_key or '').strip()
    mapping = EvidenceQuestionMapping.objects.filter(
        evidence=obj, checklist=checklist, question_key=target).first()
    if request.method == 'PATCH':
        if mapping is None:
            return Response({'detail': 'Mapping not found.'}, status=404)
        data = request.data if isinstance(request.data, dict) else {}
        new_notes = str(data.get('notes') or '')[:2000]
        if mapping.notes != new_notes:
            prev_notes = mapping.notes
            mapping.notes = new_notes
            mapping.save(update_fields=['notes'])
            log_activity(request.user, AuditActivity.Event.EVIDENCE_NOTE_CHANGED, checklist=checklist,
                         object_type='evidence', object_id=obj.pk, question_id=target,
                         evidence_id=obj.pk, evidence_version=obj.version,
                         prev_value=prev_notes, new_value=new_notes,
                         description=f'Evidence "{obj.original_name}" mapping note updated (Q{target})')
        return Response(ChecklistFileSerializer(obj, context={'request': request}).data)
    if mapping is not None:
        with transaction.atomic():
            mapping.delete()
            log_activity(request.user, AuditActivity.Event.EVIDENCE_UNMAPPED, checklist=checklist,
                         object_type='evidence', object_id=obj.pk, question_id=target,
                         evidence_id=obj.pk, evidence_version=obj.version,
                         description=f'Evidence "{obj.original_name}" unmapped from question {target}')
            _touch_checklist(checklist.pk)
            _publish_checklist_changed(checklist, event='evidence.updated')
    return Response(ChecklistFileSerializer(obj, context={'request': request}).data)


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def file_history_view(request, checklist_id, file_id):
    """Per-document version + change history (who / when / what).

    Versions are grouped by (checklist, question_key, original_name) — the
    same triple _store_upload() versions on. The trail is the append-only
    AuditActivity rows whose evidence_id is any version in that family, so
    re-uploads (versioned), deletes/restores, maps/unmaps and mapping-note
    edits all show up with actor + timestamp.
    """
    try:
        checklist = Checklist.objects.get(pk=checklist_id)
    except Checklist.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    try:
        obj = ChecklistFile.objects.select_related('uploaded_by').get(
            pk=file_id, checklist_id=checklist_id)
    except ChecklistFile.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if get_checklist_access(request.user, checklist) is None:
        return Response({'detail': 'Not found.'}, status=404)

    family = (ChecklistFile.objects
              .filter(checklist=checklist, question_key=obj.question_key,
                      original_name=obj.original_name)
              .select_related('uploaded_by')
              .prefetch_related('question_mappings')
              .order_by('-version'))
    family_ids = list(family.values_list('pk', flat=True))
    trail = (AuditActivity.objects
             .select_related('actor', 'checklist')
             .filter(checklist=checklist, evidence_id__in=family_ids)
             .order_by('-created_at')[:500])
    return Response({
        'file': ChecklistFileSerializer(obj, context={'request': request}).data,
        'family': ChecklistFileSerializer(family, many=True,
                                          context={'request': request}).data,
        'trail': AuditActivitySerializer(trail, many=True).data,
    })


# ── Per-checklist permissions ─────────────────────────────────────────────────

class ChecklistPermissionListView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request, checklist_id):
        perms = ChecklistPermission.objects.filter(
            checklist_id=checklist_id
        ).select_related('user', 'granted_by')
        return Response(ChecklistPermissionSerializer(perms, many=True).data)

    def post(self, request, checklist_id):
        try:
            checklist = Checklist.objects.get(pk=checklist_id)
        except Checklist.DoesNotExist:
            return Response({'detail': 'Checklist not found.'}, status=404)
        blocked = archived_response(checklist)
        if blocked:
            return blocked
        user_id      = request.data.get('user')
        access_level = request.data.get('access_level', 'view')
        try:
            user = User.objects.get(pk=user_id)
        except User.DoesNotExist:
            return Response({'detail': 'User not found.'}, status=400)
        perm, created = ChecklistPermission.objects.update_or_create(
            checklist=checklist, user=user,
            defaults={'access_level': access_level, 'granted_by': request.user},
        )
        log_activity(request.user, AuditActivity.Event.PERMISSION_GRANTED, checklist=checklist,
                     object_type='permission', object_id=perm.pk,
                     description=f'{access_level} access granted to {user.username} on "{checklist.title}"',
                     metadata={'granted_to': user.username, 'access_level': access_level,
                               'created': created})
        return Response(ChecklistPermissionSerializer(perm).data, status=201)


class ChecklistPermissionDetailView(APIView):
    permission_classes = [IsAdmin]

    def patch(self, request, checklist_id, perm_id):
        try:
            perm = ChecklistPermission.objects.get(pk=perm_id, checklist_id=checklist_id)
        except ChecklistPermission.DoesNotExist:
            return Response({'detail': 'Not found.'}, status=404)
        blocked = archived_response(perm.checklist)
        if blocked:
            return blocked
        old_level = perm.access_level
        perm.access_level = request.data.get('access_level', perm.access_level)
        perm.save()
        if old_level != perm.access_level:
            log_activity(request.user, AuditActivity.Event.PERMISSION_GRANTED,
                         checklist=perm.checklist_id,
                         object_type='permission', object_id=perm.pk,
                         description=f'Access for {perm.user.username} changed {old_level} → {perm.access_level}',
                         metadata={'granted_to': perm.user.username,
                                   'prev_level': old_level, 'access_level': perm.access_level})
        return Response(ChecklistPermissionSerializer(perm).data)

    def delete(self, request, checklist_id, perm_id):
        try:
            perm = ChecklistPermission.objects.select_related('user').get(
                pk=perm_id, checklist_id=checklist_id)
        except ChecklistPermission.DoesNotExist:
            return Response({'detail': 'Not found.'}, status=404)
        blocked = archived_response(perm.checklist)
        if blocked:
            return blocked
        with transaction.atomic():
            log_activity(request.user, AuditActivity.Event.PERMISSION_REVOKED,
                         checklist=perm.checklist_id,
                         object_type='permission', object_id=perm.pk,
                         description=f'Access revoked for {perm.user.username}',
                         metadata={'revoked_from': perm.user.username,
                                   'access_level': perm.access_level})
            perm.delete()
        return Response(status=204)


# ── Revisions ─────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewChecklists])
def revisions_view(request, checklist_id):
    try:
        checklist = Checklist.objects.get(pk=checklist_id)
    except Checklist.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    revs = checklist.revisions.select_related('edited_by').all()
    return Response(ChecklistRevisionSerializer(revs, many=True).data)


@api_view(['GET'])
@permission_classes([IsAdmin])
def all_revisions_view(request):
    """Admin-only cross-checklist edit feed — who edited which document, when."""
    qs = ChecklistRevision.objects.select_related('edited_by', 'checklist').all()

    search = (request.query_params.get('search') or '').strip()
    if search:
        qs = qs.filter(Q(edited_by__username__icontains=search) |
                        Q(checklist__title__icontains=search) |
                        Q(checklist__client__icontains=search) |
                        Q(note__icontains=search))

    days = request.query_params.get('days')
    if days:
        try:
            qs = qs.filter(edited_at__gte=timezone.now() - timedelta(days=int(days)))
        except ValueError:
            pass

    ordering = request.query_params.get('ordering') or '-edited_at'
    if ordering.lstrip('-') in ('edited_at', 'note'):
        qs = qs.order_by(ordering)

    try:
        limit = min(int(request.query_params.get('limit', 300)), 2000)
    except ValueError:
        limit = 300

    return Response({
        'count': qs.count(),
        'results': ChecklistRevisionFeedSerializer(qs[:limit], many=True).data,
    })


# ── Compliance assessment ───────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewChecklists])
def assessment_view(request, checklist_id):
    """Compliance assessment for one audit.

    Returns per-requirement, per-phase and whole-audit compliance rollups
    (yes / partially / no / na / unanswered) computed in
    checklist/assessment.py — the same source the reports use.
    """
    try:
        checklist = (Checklist.objects
                     .select_related('subtype_obj__type_group', 'zone__company')
                     .prefetch_related('files__question_mappings')
                     .get(pk=checklist_id))
    except Checklist.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if get_checklist_access(request.user, checklist) is None:
        return Response({'detail': 'Not found.'}, status=404)

    # Derived, non-sensitive summary: safe to cache, keyed on the checklist's
    # own updated_at so an edit produces a new key immediately.
    key = assessment_key(checklist.pk, checklist.updated_at)
    payload = safe_get(key)
    if payload is MISS:
        payload = assess_checklist(checklist)
        safe_set(key, payload, assessment_ttl())
    return Response(payload)


# ── Maturity Level (Phase 1) ──────────────────────────────────────────────────

def _get_ml_checklist(request, checklist_id):
    try:
        checklist = (Checklist.objects
                     .select_related('subtype_obj__type_group')
                     .prefetch_related('files__question_mappings',
                                       'maturity_records__requirement')
                     .get(pk=checklist_id))
    except Checklist.DoesNotExist:
        return None, Response({'detail': 'Not found.'}, status=404)
    if get_checklist_access(request.user, checklist) is None:
        return None, Response({'detail': 'Not found.'}, status=404)
    return checklist, None


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def maturity_view(request, checklist_id):
    """Per-requirement ML records + suggestion + gate status.

    Same access rule as assessment_view. 404 when ML is not enabled for
    the standard.
    """
    checklist, err = _get_ml_checklist(request, checklist_id)
    if err:
        return err
    if not (checklist.features or {}).get('ml_enabled'):
        return Response({'detail': 'Maturity Level is not enabled for this standard.'},
                        status=404)
    from .assessment import _build_maturity
    payload = _build_maturity(checklist, list(checklist.files.all()))
    if payload is None:
        return Response({'detail': 'Maturity Level is not enabled for this standard.'},
                        status=404)
    payload = dict(payload)
    payload['checklist_id'] = checklist.pk
    payload['ml_enabled'] = True
    return Response(payload)


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([CanViewChecklists])
def maturity_record_view(request, checklist_id, requirement_id):
    """Read or set the ML assessment for one requirement."""
    from .maturity import evidence_gate, suggest_ml
    from .assessment import _evidence_kind_index, compliance_of

    checklist, err = _get_ml_checklist(request, checklist_id)
    if err:
        return err
    if not (checklist.features or {}).get('ml_enabled'):
        return Response({'detail': 'Maturity Level is not enabled for this standard.'},
                        status=404)
    try:
        requirement = Requirement.objects.select_related(
            'phase__subtype').get(pk=requirement_id)
    except Requirement.DoesNotExist:
        return Response({'detail': 'Requirement not found.'}, status=404)
    subtype = checklist.subtype_obj
    if subtype is None or requirement.phase.subtype_id != subtype.pk:
        return Response({'detail': 'Requirement does not belong to this audit.'},
                        status=404)

    if request.method == 'GET':
        from .assessment import _build_maturity
        payload = _build_maturity(checklist, list(checklist.files.all())) or {}
        for r in payload.get('requirements', []):
            if str(r.get('requirement_id')) == str(requirement.pk):
                return Response(r)
        return Response({'detail': 'Requirement not in ML scope.'}, status=404)

    # PUT / PATCH — write path.
    if get_checklist_access(request.user, checklist) != 'edit':
        if get_checklist_access(request.user, checklist) is None:
            return Response({'detail': 'Not found.'}, status=404)
        return _no_edit(checklist)

    data = request.data if isinstance(request.data, dict) else {}

    def _opt_int(name, lo, hi, allow_null=True):
        if name not in data:
            return 'missing', None
        v = data.get(name)
        if v in (None, ''):
            if allow_null:
                return 'ok', None
            return 'err', f'{name} is required.'
        try:
            iv = int(v)
        except (TypeError, ValueError):
            return 'err', f'{name} must be a whole number {lo}–{hi}.'
        if iv < lo or iv > hi:
            return 'err', f'{name} must be {lo}–{hi}.'
        return 'ok', iv

    s_ach, ml_achieved = _opt_int('ml_achieved', 0, 4)
    if s_ach == 'err':
        return Response({'detail': ml_achieved}, status=400)
    s_tgt, ml_target = _opt_int('ml_target', 1, 4)
    if s_tgt == 'err':
        return Response({'detail': ml_target}, status=400)
    if 'not_applicable' in data:
        not_applicable = bool(data.get('not_applicable'))
    else:
        not_applicable = None
    rationale = str(data.get('rationale', '') or '')
    override_reason = str(data.get('override_reason', '') or '')
    s_slt, sl_target = _opt_int('sl_target', 0, 4)
    if s_slt == 'err':
        return Response({'detail': sl_target}, status=400)
    if 'decision_source' in data:
        allowed = {c for c, _ in RequirementMaturity.Source.choices}
        if str(data.get('decision_source') or '') not in allowed:
            return Response({'detail': 'Invalid decision_source.'}, status=400)

    with transaction.atomic():
        rec, _ = RequirementMaturity.objects.select_for_update().get_or_create(
            checklist=checklist, requirement=requirement)
        prev_achieved, prev_target = rec.ml_achieved, rec.ml_target

        if not_applicable is not None:
            rec.not_applicable = not_applicable
        if s_ach != 'missing':
            # Explicit null clears the assessment.
            rec.ml_achieved = ml_achieved
        if 'ml_target' in data:
            rec.ml_target = ml_target
        if 'rationale' in data:
            rec.rationale = rationale[:5000]
        if 'override_reason' in data:
            rec.override_reason = override_reason[:5000]
        # Decision basis (client input) + per-requirement Target SL
        if 'decision_source' in data:
            rec.decision_source = str(data.get('decision_source') or '')
        if 'client_contact' in data:
            rec.client_contact = str(data.get('client_contact') or '')[:200]
        if 'client_input_note' in data:
            rec.client_input_note = str(data.get('client_input_note') or '')[:5000]
        if 'sl_target' in data:
            rec.sl_target = sl_target
        prev_sl_target = RequirementMaturity.objects.filter(pk=rec.pk).values_list(
            'sl_target', flat=True).first() if rec.pk else None

        # N/A excludes the level.
        if rec.not_applicable and rec.ml_achieved is not None:
            return Response(
                {'detail': 'N/A requirements must not carry an ML — clear ml_achieved.'},
                status=400)
        # Rationale mandatory when a level is set.
        if rec.ml_achieved is not None and not (rec.rationale or '').strip():
            return Response(
                {'detail': 'rationale is required when ml_achieved is set.'},
                status=400)

        # Evidence gate.
        if rec.ml_achieved is not None and not rec.not_applicable and rec.ml_achieved >= 2:
            files = list(checklist.files.prefetch_related('question_mappings').all())
            kind_index = _evidence_kind_index(files)
            qids = [str(q.pk) for q in requirement.questions.all()]
            kinds = set()
            for qid in qids:
                kinds |= kind_index.get(qid, set())
            ok, missing = evidence_gate(rec.ml_achieved, kinds)
            if not ok and not (rec.override_reason or '').strip():
                return Response(
                    {'detail': f"ML{rec.ml_achieved} needs {', '.join(missing)} evidence "
                               f"attached to this requirement — attach it or supply "
                               f"override_reason."},
                    status=400)
            if not ok:
                # Override allowed only for admin or the audit owner.
                is_admin = get_role(request.user) == Role.ADMIN
                is_owner = checklist.author_id == getattr(request.user, 'pk', None)
                if not (is_admin or is_owner):
                    return Response(
                        {'detail': 'Only an admin or the audit owner may override '
                                   'the evidence gate.'},
                        status=403)

        rec.assessed_by = request.user
        rec.save()
        target_changed = (prev_target != rec.ml_target) or (
            'sl_target' in data and prev_sl_target != rec.sl_target)
        achieved_changed = (prev_achieved != rec.ml_achieved) or (
            'not_applicable' in data)

        if achieved_changed:
            log_activity(request.user, AuditActivity.Event.MATURITY_CHANGED,
                         checklist=checklist, object_type='requirement',
                         object_id=requirement.pk,
                         requirement_id=requirement.pk,
                         prev_value=prev_achieved, new_value=rec.ml_achieved,
                         description=f'ML for "{requirement.label}" set to '
                                     f'{rec.ml_achieved if rec.ml_achieved is not None else "—"}'
                                     f'{" (N/A)" if rec.not_applicable else ""}',
                         metadata={'rationale': rec.rationale[:500] if rec.rationale else '',
                                   'override': bool((rec.override_reason or '').strip())})
        if target_changed:
            log_activity(request.user, AuditActivity.Event.MATURITY_TARGET_CHANGED,
                         checklist=checklist, object_type='requirement',
                         object_id=requirement.pk,
                         requirement_id=requirement.pk,
                         prev_value=prev_target, new_value=rec.ml_target,
                         description=f'ML target for "{requirement.label}" set to '
                                     f'{rec.ml_target if rec.ml_target is not None else "—"}')

        _touch_checklist(checklist.pk)
        _publish_checklist_changed(checklist, event='maturity.updated')

    from .serializers import RequirementMaturitySerializer
    rec.refresh_from_db()
    return Response(RequirementMaturitySerializer(rec).data)


# ── Audit activity log ────────────────────────────────────────────────────────

def _filter_activities(qs, params):
    search = (params.get('search') or '').strip()
    if search:
        qs = qs.filter(
            Q(description__icontains=search) | Q(object_id__icontains=search) |
            Q(question_id__icontains=search) | Q(requirement_id__icontains=search) |
            Q(actor__username__icontains=search) | Q(prev_value__icontains=search) |
            Q(new_value__icontains=search))
    event = (params.get('event') or '').strip()
    if event:
        # Accept a single event or a comma-separated list (e.g. the evidence
        # family) so history views can fetch all evidence.* rows at once.
        values = [e.strip() for e in event.split(',') if e.strip()]
        if len(values) == 1:
            qs = qs.filter(event=values[0])
        elif values:
            qs = qs.filter(event__in=values)
    actor = (params.get('actor') or '').strip()
    if actor:
        qs = qs.filter(Q(actor__username__icontains=actor) |
                       (Q(actor_id=actor) if actor.isdigit() else Q()))
    object_type = (params.get('object_type') or '').strip()
    if object_type:
        qs = qs.filter(object_type=object_type)
    days = params.get('days')
    if days:
        try:
            qs = qs.filter(created_at__gte=timezone.now() - timedelta(days=int(days)))
        except ValueError:
            pass
    ordering = params.get('ordering') or '-created_at'
    if ordering.lstrip('-') in ('created_at', 'event', 'object_type'):
        qs = qs.order_by(ordering)
    else:
        qs = qs.order_by('-created_at')
    return qs


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def activities_view(request, checklist_id):
    """Append-only activity trail for one audit, newest first."""
    try:
        checklist = Checklist.objects.get(pk=checklist_id)
    except Checklist.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if get_checklist_access(request.user, checklist) is None:
        return Response({'detail': 'Not found.'}, status=404)
    qs = _filter_activities(
        AuditActivity.objects.select_related('actor', 'checklist')
        .filter(checklist=checklist), request.query_params)
    try:
        limit = min(int(request.query_params.get('limit', 300)), 2000)
    except ValueError:
        limit = 300
    return Response({
        'count': qs.count(),
        'results': AuditActivitySerializer(qs[:limit], many=True).data,
        'events': [{'value': v, 'label': l} for v, l in AuditActivity.Event.choices],
    })


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def all_activities_view(request):
    """Cross-audit activity feed. Non-admins only see audits visible to them;
    audit-scoped rows for anything else (plus global config rows for admins)."""
    if get_role(request.user) == Role.ADMIN:
        qs = AuditActivity.objects.select_related('actor', 'checklist').all()
    else:
        visible_ids = list(_visible_checklists(request.user).values_list('pk', flat=True))
        qs = (AuditActivity.objects.select_related('actor', 'checklist')
              .filter(Q(checklist_id__in=visible_ids)))
    # Scope: 'audit' (default) = events about audits only; 'admin' = user / company / settings /
    # system events. Sign-in, sign-out, password and lockout events (auth.*) belong to
    # Login Activity (AuthEvent) and are never part of the audit trail.
    scope = (request.query_params.get('scope') or 'audit').strip()
    admin_prefixes = ('user.', 'company.', 'settings.', 'system.', 'asset.')
    admin_events = [v for v, _ in AuditActivity.Event.choices
                    if v.startswith(admin_prefixes) or v == 'auth.mfa']
    auth_events = [v for v, _ in AuditActivity.Event.choices if v.startswith('auth.') and v != 'auth.mfa']
    if scope == 'admin':
        qs = qs.filter(event__in=admin_events)
        shown_events = admin_events
    else:
        qs = qs.exclude(event__in=admin_events + auth_events)
        shown_events = [v for v, _ in AuditActivity.Event.choices if v not in admin_events + auth_events]
    qs = _filter_activities(qs, request.query_params)
    try:
        limit = min(int(request.query_params.get('limit', 300)), 2000)
    except ValueError:
        limit = 300
    return Response({
        'count': qs.count(),
        'results': AuditActivitySerializer(qs[:limit], many=True).data,
        'events': [{'value': v, 'label': l} for v, l in AuditActivity.Event.choices if v in shown_events],
    })


# ── Dashboard ───────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewChecklists])
def dashboard_view(request):
    """Role-aware audit-management overview.

    Auditors see their own + shared audits; admins and viewers see all.
    All figures derive from live data via the shared assessment engine.
    Phase 1 adds a compact ML summary (only for ML-enabled standards;
    other audits behave exactly as before). Phase 2 adds a compact SL
    summary (only for SL audits with a zone).
    """
    user = request.user
    role = get_role(user)
    audits = list(
        _visible_checklists(user, request.query_params)
        .select_related('company', 'author', 'subtype_obj__type_group',
                        'zone__company')
        .prefetch_related('files__question_mappings')
        .order_by('-updated_at')[:100])

    kpis = {'total': len(audits), 'in_progress': 0, 'completed': 0,
            'open_findings': 0, 'questions_assessed': 0, 'unanswered': 0,
            'evidence_items': 0}
    compliance = {'yes': 0, 'partially': 0, 'no': 0, 'na': 0, 'unanswered': 0}
    ev_total = ev_mapped = q_with = q_without = 0
    phase_agg = {}
    attention = {'unanswered': [], 'noncompliant': [],
                 'partial': [], 'missing_evidence': []}
    rows = []

    for cl in audits:
        if cl.is_complete:
            kpis['completed'] += 1
        else:
            kpis['in_progress'] += 1
        a = assess_checklist(cl)
        t = a['totals']
        kpis['questions_assessed'] += t['answered']
        kpis['unanswered'] += t['unanswered']
        kpis['open_findings'] += t['no']
        for k in compliance:
            compliance[k] += t.get(k, 0)
        ev = a['evidence']
        ev_total += ev.get('total', 0)
        ev_mapped += ev.get('mapped', 0)
        q_with += ev.get('questions_with', 0)
        q_without += ev.get('questions_without', 0)
        for phase in a['phases']:
            agg = phase_agg.setdefault(phase['label'] or 'General',
                                       {'label': phase['label'] or 'General',
                                        'total': 0, 'answered': 0,
                                        'yes': 0, 'partially': 0, 'no': 0,
                                        'achieved': 0.0, 'possible': 0.0})
            agg['total'] += phase['counts']['total']
            agg['answered'] += phase['counts']['answered']
            for k in ('yes', 'partially', 'no', 'achieved', 'possible'):
                agg[k] += phase['counts'].get(k, 0)

        focus = None
        per = {'unanswered': 0, 'noncompliant': 0, 'partial': 0, 'missing_evidence': 0}
        for phase in a['phases']:
            for req in phase['requirements']:
                for q in req['questions']:
                    qid = str(q['id'])
                    item = {'audit_id': cl.pk, 'audit_title': cl.title,
                            'phase': phase['label'], 'requirement': req['label'],
                            'question_id': q['id'], 'ref': q.get('ref', ''),
                            'title': q.get('title', '')}
                    if not q['answered']:
                        per['unanswered'] += 1
                        if focus is None:
                            focus = {**item, 'reason': 'unanswered'}
                        if len(attention['unanswered']) < 8:
                            attention['unanswered'].append(item)
                    elif q['compliance'] == 'no':
                        per['noncompliant'] += 1
                        if focus is None:
                            focus = {**item, 'reason': 'non-compliant'}
                        if len(attention['noncompliant']) < 8:
                            attention['noncompliant'].append(item)
                    elif q['compliance'] == 'partially':
                        per['partial'] += 1
                        if focus is None:
                            focus = {**item, 'reason': 'partially compliant'}
                        if len(attention['partial']) < 8:
                            attention['partial'].append(item)
                    if not q['has_evidence']:
                        per['missing_evidence'] += 1
                        if len(attention['missing_evidence']) < 8:
                            attention['missing_evidence'].append(item)
        row = {
            'id': cl.pk, 'title': cl.title, 'client': cl.client,
            'company_name': getattr(cl.company, 'name', '') or '',
            'site': cl.effective_site,
            'system': cl.system_name, 'business_unit': cl.business_unit,
            'audit_cycle': cl.audit_cycle, 'owner': cl.author.username,
            'is_archived': cl.is_archived,
            'standard': (getattr(getattr(cl.subtype_obj, 'type_group', None), 'label', '')
                         or cl.checklist_type or ''),
            'checklist': (getattr(cl.subtype_obj, 'label', '') or cl.subtype or ''),
            'is_complete': cl.is_complete,
            'progress_pct': t.get('progress_pct', 0.0),
            'compliance_pct': t.get('compliance_pct'),
            'updated_at': cl.updated_at.isoformat() if cl.updated_at else '',
            'attention': per, 'focus': focus,
        }
        # Phase 1 (ML): compact distribution + below-target count, ML audits only.
        mat = a.get('maturity')
        if mat:
            mtotal = mat.get('total', {}) or {}
            gaps = mat.get('gaps', []) or []
            row['maturity'] = {
                'enabled': True,
                'overall_ml_weakest_link': mat.get('overall_ml_weakest_link'),
                'complete': mat.get('complete', False),
                'assessed': mtotal.get('assessed', 0),
                'applicable': mtotal.get('applicable', 0),
                'counts': mtotal.get('counts', {}),
                'below_target': sum(1 for g in gaps if (g.get('gap') or 0) < 0),
            }
        # Phase 2 (SL): compact zone + target verdict, SL audits only.
        sl = a.get('security_level')
        if sl:
            zone = sl.get('zone') or {}
            gap = sl.get('gap') or {}
            shortfalls = sum(1 for g in gap.values()
                             if isinstance(g, int) and g > 0)
            row['security_level'] = {
                'enabled': True,
                'zone': zone.get('name', ''),
                'zone_kind': zone.get('kind', ''),
                'meets_target': sl.get('meets_target', False),
                'lowest_fr_sl_a': sl.get('lowest_fr_sl_a'),
                'shortfalls': shortfalls,
            }
        rows.append(row)

    phases = []
    for agg in phase_agg.values():
        phases.append({
            'label': agg['label'], 'total': agg['total'], 'answered': agg['answered'],
            'progress_pct': round(100 * agg['answered'] / agg['total'], 1) if agg['total'] else 0.0,
            # Same centralized formula as assess_checklist (partial credit,
            # unanswered counts as 0, N/A excluded).
            'compliance_pct': _compliance_pct(agg),
        })
    phases.sort(key=lambda p: p['total'], reverse=True)

    if role == Role.ADMIN:
        visible_ids = None
    else:
        visible_ids = [cl.pk for cl in audits]
    acts = AuditActivity.objects.select_related('actor', 'checklist')
    if visible_ids is not None:
        acts = acts.filter(checklist_id__in=visible_ids)
    recent = [{
        'id': x.pk, 'event': x.event, 'event_label': x.get_event_display(),
        'actor_name': getattr(x.actor, 'username', '') or '',
        'checklist': x.checklist_id,
        'checklist_title': getattr(x.checklist, 'title', '') or '',
        'description': x.description, 'created_at': x.created_at.isoformat(),
    } for x in acts.order_by('-created_at')[:10]]

    from .gov_views import build_breakdowns, filter_options
    from .models import Finding as _Finding, RemediationAction as _RA
    _ids = [r['id'] for r in rows]
    # Count distinct audits with one or more questions missing evidence.
    attention['missing_evidence_audits'] = sum(
        1 for row in rows
        if row['attention']['missing_evidence'] > 0
    )

    # Total questions missing evidence across the visible audits.
    attention['missing_evidence_questions'] = sum(
        row['attention']['missing_evidence']
        for row in rows
    )
    kpis['findings_open'] = _Finding.objects.filter(
        checklist_id__in=_ids, status__in=['open', 'in_remediation']).count()

    # Remediation actions grouped by status for visible and filtered audits.
    remediation_counts = {
        item['status']: item['count']
        for item in (
            _RA.objects
            .filter(finding__checklist_id__in=_ids)
            .values('status')
            .annotate(count=Count('id'))
        )
    }

    remediation_status = {
        'open': remediation_counts.get('open', 0),
        'in_progress': remediation_counts.get('in_progress', 0),
        'closed': remediation_counts.get('closed', 0),
    }
    
    # Findings grouped by severity for the visible and selected audits.
    severity_counts = {
        item['severity']: item['count']
        for item in (
            _Finding.objects
            .filter(checklist_id__in=_ids)
            .exclude(status='not_applicable')
            .values('severity')
            .annotate(count=Count('id'))
        )
    }

    severity = {
        'critical': severity_counts.get('critical', 0),
        'high': severity_counts.get('high', 0),
        'medium': severity_counts.get('medium', 0),
        'low': severity_counts.get('low', 0),
    }

    kpis['remediation_overdue'] = _RA.objects.filter(
        finding__checklist_id__in=_ids).exclude(status='closed').filter(
        due_date__lt=timezone.localdate()).count()
    kpis['archived'] = sum(1 for r in rows if r.get('is_archived'))
    # NFR-02: overall compliance score visible straight after login (mean of audit scores)
    _pcts = [r['compliance_pct'] for r in rows if r.get('compliance_pct') is not None]
    kpis['compliance_pct'] = round(sum(_pcts) / len(_pcts), 1) if _pcts else None

    # BR-07: improvement across audit cycles — per facility + standard, oldest → newest
    _series = {}
    for _cl, _row in zip(audits, rows):
        if _row.get('compliance_pct') is None:
            continue
        _key = (_row['company_name'] or _row['site'] or _row['title'], _row['site'], _row['standard'])
        _series.setdefault(_key, []).append({
            'audit_id': _row['id'], 'cycle': _row['audit_cycle'] or str(_cl.date or ''),
            'date': str(_cl.date or ''), 'compliance_pct': _row['compliance_pct']})
    trend = []
    for (_co, _site, _std), pts in _series.items():
        if len(pts) < 2:
            continue
        pts.sort(key=lambda p: (p['date'], p['audit_id']))
        trend.append({'company': _co, 'site': _site, 'standard': _std, 'points': pts,
                      'change': round(pts[-1]['compliance_pct'] - pts[0]['compliance_pct'], 1)})
    trend.sort(key=lambda t: t['company'])

    payload = {
        'kpis': kpis,
        'severity': severity,
        'remediation_status': remediation_status,
        'breakdowns': build_breakdowns(rows),
        'trend': trend,
        'filter_options': filter_options(user),
        'filters_applied': {k: v for k, v in request.query_params.items() if v},
        'audits': rows[:20],
        'attention': attention,
        'evidence': {'total': ev_total, 'mapped': ev_mapped,
                     'unmapped': ev_total - ev_mapped,
                     'questions_with': q_with, 'questions_without': q_without},
        'compliance': compliance,
        'phases': phases[:12],
        'recent_activity': recent,
    }
    if role == Role.ADMIN:
        payload['admin'] = {
            'companies': Company.objects.count(),
            'users': User.objects.count(),
            'audits_total': Checklist.objects.count(),
            'jobs_queued': BackgroundJob.objects.exclude(
                status__in=BackgroundJob.TERMINAL_STATUSES).count(),
        }
    return Response(payload)


# ── Health ────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def health_view(request):
    """Liveness/readiness probe.

    Anonymous callers (load balancers, uptime monitors, curl) get ONLY ``{"status": "ok"}`` (HTTP 200) or
    ``{"status": "unavailable"}`` (HTTP 503): enough to know whether the app can serve requests, nothing about how it
    is built. The component breakdown (database / cache backend, round-trip result, error text) is returned only to a
    signed-in Administrator.

    PostgreSQL is required; Redis is not. A degraded cache does not make the probe fail as long as the database
    answers, because the app keeps serving from PostgreSQL.
    """
    db_ok, db_detail = True, 'ok'
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
            cursor.fetchone()
    except Exception as exc:
        db_ok, db_detail = False, str(exc)[:200]
        logger.warning('health check: database unavailable: %s', db_detail)

    cache_status = cache_health()
    if get_role(request.user) == Role.ADMIN:
        body = {
            'status': 'ok' if db_ok and cache_status['ok'] else ('degraded' if db_ok else 'error'),
            'database': {'ok': db_ok, 'detail': db_detail},
            'cache': cache_status,
        }
    else:
        body = {'status': 'ok' if db_ok else 'unavailable'}
    response = Response(body, status=200 if db_ok else 503)
    response['Cache-Control'] = 'no-store'
    return response
