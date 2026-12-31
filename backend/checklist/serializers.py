from rest_framework import serializers
from django.contrib.auth.models import User
from django.db import transaction
from .models import (
    Checklist, UserProfile, Role, ApprovalStatus, AuthEvent, Company, Site, Zone,
    ChecklistTypeGroup, ChecklistSubtype, ChecklistPhaseTemplate, QuestionTemplate,
    ChecklistFile, EvidenceQuestionMapping,
    ChecklistPermission, ChecklistRevision, Requirement, RequirementMaturity,
    AuditActivity,
    normalize_features, PasswordPolicy, BackgroundJob,
)


# ── User ────────────────────────────────────────────────────────────────────

class UserSerializer(serializers.ModelSerializer):
    """The signed-in user as returned by /api/login/ and /api/me/.

    Deliberately minimal (data-minimisation): only what the UI needs to render and route. E-mail, join date,
    employee id, approval state and the active flag are NOT part of a session response — administrators get
    them from the dedicated user-management endpoints (UserAdminSerializer).
    """
    role                 = serializers.SerializerMethodField()
    must_change_password = serializers.SerializerMethodField()
    idle_timeout_minutes = serializers.SerializerMethodField()

    class Meta:
        model  = User
        fields = ['id', 'username', 'first_name', 'last_name', 'role',
                  'is_superuser', 'must_change_password', 'idle_timeout_minutes']

    def get_idle_timeout_minutes(self, obj):
        from .sysconfig import get_idle_timeout_minutes
        return get_idle_timeout_minutes()

    def _profile(self, obj):
        try:
            return obj.profile
        except Exception:
            return None

    def get_must_change_password(self, obj):
        prof = self._profile(obj)
        return bool(prof and prof.must_change_password)

    def get_role(self, obj):
        if obj.is_superuser:
            return Role.ADMIN
        try:
            return obj.profile.role
        except Exception:
            return Role.VIEWER


class UserAdminSerializer(serializers.ModelSerializer):
    role     = serializers.ChoiceField(choices=Role.choices, default=Role.VIEWER)
    password = serializers.CharField(write_only=True, required=False, allow_blank=True)

    class Meta:
        model  = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name',
                  'role', 'password', 'is_active', 'is_superuser', 'date_joined',
                  'employee_id', 'approval_status', 'must_change_password',
                  'locked_until', 'last_login', 'setup']
        read_only_fields = ['id', 'is_superuser', 'date_joined', 'approval_status',
                            'locked_until', 'last_login', 'setup']

    employee_id          = serializers.CharField(required=False, allow_blank=True)
    approval_status      = serializers.CharField(read_only=True)
    must_change_password = serializers.BooleanField(required=False)
    locked_until         = serializers.DateTimeField(read_only=True)
    setup                = serializers.SerializerMethodField()

    def get_setup(self, obj):
        from .account_setup import setup_state
        return setup_state(obj)

    def validate_username(self, value):
        from .security import validate_username, username_taken
        cleaned, error = validate_username(value)
        if error:
            raise serializers.ValidationError(error)
        exclude = self.instance.pk if self.instance else None
        if username_taken(cleaned, exclude_user_id=exclude):
            raise serializers.ValidationError('That username is already taken.')
        return cleaned

    def validate(self, attrs):
        from .security import validate_password_policy
        from django.core.exceptions import ValidationError as DjangoValidationError
        from django.core.validators import validate_email as django_validate_email

        def _require_email(value):
            email = (value or '').strip()
            if not email:
                raise serializers.ValidationError({'email': 'Email is required.'})
            try:
                django_validate_email(email)
            except DjangoValidationError:
                raise serializers.ValidationError({'email': 'Enter a valid email address.'})
            return email

        if self.instance is None:
            # Create — username (via validate_username), first name and email
            # are all mandatory.
            if not (attrs.get('first_name') or '').strip():
                raise serializers.ValidationError({'first_name': 'First name is required.'})
            attrs['email'] = _require_email(attrs.get('email'))
        else:
            # Update — a supplied identity field may not be cleared.
            if 'first_name' in attrs and not (attrs.get('first_name') or '').strip():
                raise serializers.ValidationError({'first_name': 'First name is required.'})
            if 'email' in attrs:
                attrs['email'] = _require_email(attrs.get('email'))

        password = attrs.get('password')
        if password:
            # Strip stray leading/trailing whitespace so the password an admin
            # copy-pastes into this field (and later hands to the new user)
            # can't silently differ from what actually gets hashed.
            password = password.strip()
            attrs['password'] = password
            errors = validate_password_policy(
                password,
                username=attrs.get('username') or getattr(self.instance, 'username', ''),
                email=attrs.get('email') or getattr(self.instance, 'email', ''),
                employee_id=attrs.get('employee_id', ''),
                first_name=attrs.get('first_name', ''),
                last_name=attrs.get('last_name', ''),
            )
            if errors:
                raise serializers.ValidationError({'password': errors})
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        prof = getattr(instance, 'profile', None)
        data['employee_id']          = getattr(prof, 'employee_id', '') or ''
        data['approval_status']      = getattr(prof, 'approval_status', ApprovalStatus.APPROVED)
        data['must_change_password'] = bool(getattr(prof, 'must_change_password', False))
        data['locked_until']         = getattr(prof, 'locked_until', None)
        if instance.is_superuser:
            data['role'] = Role.ADMIN
        else:
            try:
                data['role'] = instance.profile.role
            except Exception:
                data['role'] = Role.VIEWER
        return data

    def create(self, validated_data):
        role        = validated_data.pop('role', Role.VIEWER)
        password    = validated_data.pop('password', None)
        employee_id = validated_data.pop('employee_id', '')
        must_change = validated_data.pop('must_change_password', True)
        user = User(**validated_data)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save()
        UserProfile.objects.filter(user=user).update(
            role=role, employee_id=employee_id,
            approval_status=ApprovalStatus.APPROVED,
            must_change_password=bool(password) and must_change,
        )
        return user

    def update(self, instance, validated_data):
        role        = validated_data.pop('role', None)
        password    = validated_data.pop('password', None)
        employee_id = validated_data.pop('employee_id', None)
        must_change = validated_data.pop('must_change_password', None)
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        if password:
            instance.set_password(password)
        instance.save()
        updates = {}
        if role is not None:
            updates['role'] = role
        if employee_id is not None:
            updates['employee_id'] = employee_id
        if password:
            updates['must_change_password'] = True if must_change is None else must_change
        elif must_change is not None:
            updates['must_change_password'] = must_change
        if updates:
            UserProfile.objects.filter(user=instance).update(**updates)
        return instance


class PendingUserSerializer(serializers.ModelSerializer):
    employee_id     = serializers.CharField(source='profile.employee_id', read_only=True, default='')
    requested_role  = serializers.CharField(source='profile.role', read_only=True, default='')
    approval_status = serializers.CharField(source='profile.approval_status', read_only=True, default='')

    class Meta:
        model  = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name',
                  'date_joined', 'employee_id', 'requested_role', 'approval_status']


class PasswordPolicySerializer(serializers.ModelSerializer):
    updated_by_name = serializers.CharField(source='updated_by.username', read_only=True, default='')

    class Meta:
        model  = PasswordPolicy
        fields = ['expiry_days', 'updated_by_name', 'updated_at']
        read_only_fields = ['updated_by_name', 'updated_at']

    def validate_expiry_days(self, value):
        if value and not (1 <= value <= 365):
            raise serializers.ValidationError('Must be 0 (disabled) or between 1 and 365 days.')
        return value


class AuthEventSerializer(serializers.ModelSerializer):
    event_label = serializers.CharField(source='get_event_display', read_only=True)

    class Meta:
        model  = AuthEvent
        fields = ['id', 'username', 'event', 'event_label', 'ip_address',
                  'user_agent', 'detail', 'created_at']


#Site Serializer
class SiteSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(
        source='company.name',
        read_only=True
    )

    class Meta:
        model = Site
        fields = [
            'id',
            'company',
            'company_name',
            'name',
            'location',
            'description',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'company_name',
            'created_at',
            'updated_at',
        ]


class CompanySerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')
    audit_count = serializers.SerializerMethodField()
    # Accept site objects during company create/update. Response includes the
    # persisted Site rows, including their IDs.
    sites = serializers.ListField(
        child=serializers.DictField(), required=False, write_only=True
    )
    delete_site_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, write_only=True
    )

    class Meta:
        model = Company
        fields = [
            'id', 'name', 'sector', 'contact', 'notes', 'sites',
            'delete_site_ids', 'created_by_name', 'created_at', 'audit_count',
        ]
        read_only_fields = ['id', 'created_by_name', 'created_at', 'audit_count']

    def get_audit_count(self, obj):
        from .models import Checklist
        return Checklist.objects.filter(client__iexact=obj.name).count()

    def validate_name(self, value):
        name = (value or '').strip()
        if len(name) < 2:
            raise serializers.ValidationError('Company name must be at least 2 characters.')
        qs = Company.objects.filter(name__iexact=name)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('A company with that name already exists.')
        return name

    def validate_sites(self, value):
        for index, site in enumerate(value):
            if not isinstance(site, dict):
                raise serializers.ValidationError(f'Site at index {index} must be an object.')
            name = (site.get('name') or '').strip()
            if not name:
                raise serializers.ValidationError(f'Site at index {index}: name is required.')
            if len(name) > 200:
                raise serializers.ValidationError(f'Site at index {index}: name must be at most 200 characters.')
            site['name'] = name
            for field, max_length in (('location', 200),):
                site[field] = (site.get(field) or '').strip()
                if len(site[field]) > max_length:
                    raise serializers.ValidationError(f'Site at index {index}: {field} must be at most {max_length} characters.')
            site['description'] = (site.get('description') or '').strip()
            if site.get('id') is not None:
                try:
                    site['id'] = int(site['id'])
                except (TypeError, ValueError):
                    raise serializers.ValidationError(f'Site at index {index}: id must be an integer.')
        return value

    def _apply_sites(self, company, sites_data, delete_site_ids=None):
        delete_site_ids = delete_site_ids or []
        if delete_site_ids:
            owned_ids = set(company.sites.filter(pk__in=delete_site_ids).values_list('pk', flat=True))
            if owned_ids != set(delete_site_ids):
                raise serializers.ValidationError({'delete_site_ids': 'One or more site IDs do not belong to this company.'})
            company.sites.filter(pk__in=delete_site_ids).delete()

        for site_data in sites_data or []:
            site_data = dict(site_data)
            site_id = site_data.pop('id', None)
            if site_id:
                site = company.sites.filter(pk=site_id).first()
                if site is None:
                    raise serializers.ValidationError({'sites': f'Site ID {site_id} does not belong to this company.'})
                for field in ('name', 'location', 'description'):
                    if field in site_data:
                        setattr(site, field, site_data[field])
                site.save()
            else:
                company.sites.create(
                    name=site_data.get('name', '').strip(),
                    location=site_data.get('location', '').strip(),
                    description=site_data.get('description', '').strip(),
                )

    @transaction.atomic
    def create(self, validated_data):
        sites_data = validated_data.pop('sites', [])
        validated_data.pop('delete_site_ids', None)
        company = Company.objects.create(**validated_data)
        self._apply_sites(company, sites_data)
        return company

    @transaction.atomic
    def update(self, instance, validated_data):
        sites_data = validated_data.pop('sites', None)
        delete_site_ids = validated_data.pop('delete_site_ids', [])
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        if sites_data is not None or delete_site_ids:
            self._apply_sites(instance, sites_data or [], delete_site_ids)
        return instance

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['sites'] = SiteSerializer(instance.sites.all(), many=True).data
        return data

# ── Zones (Phase 2 SL) ─────────────────────────────────────────────────────────

class ZoneSerializer(serializers.ModelSerializer):
    company_name   = serializers.CharField(source='company.name', read_only=True, default='')
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')
    checklist_count = serializers.SerializerMethodField()

    class Meta:
        model  = Zone
        fields = ['id', 'company', 'company_name', 'name', 'kind', 'description',
                  'sl_t', 'sl_c', 'sl_t_rationale',
                  'sl_t_decision_source', 'sl_t_client_contact',
                  'created_by_name', 'created_at', 'updated_at', 'checklist_count']
        read_only_fields = ['id', 'company', 'company_name', 'created_by_name',
                            'created_at', 'updated_at', 'checklist_count']

    def get_checklist_count(self, obj):
        try:
            return obj.checklists.count()
        except Exception:
            return 0

    def _validate_vector(self, value, field_name):
        from .security_levels import normalize_vector
        if value in (None, ''):
            return {}
        if not isinstance(value, dict):
            raise serializers.ValidationError(
                f'{field_name} must be an object like {{"FR1": 2, ... "FR7": 3}}.')
        try:
            return normalize_vector(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))

    def validate_sl_t(self, value):
        return self._validate_vector(value, 'sl_t')

    def validate_sl_c(self, value):
        return self._validate_vector(value, 'sl_c')

    def validate_name(self, value):
        name = (value or '').strip()
        if not name:
            raise serializers.ValidationError('Zone/conduit name is required.')
        return name

    def to_representation(self, instance):
        from .security_levels import normalize_vector
        data = super().to_representation(instance)
        try:
            data['sl_t'] = normalize_vector(instance.sl_t)
        except ValueError:
            pass
        try:
            data['sl_c'] = normalize_vector(instance.sl_c)
        except ValueError:
            pass
        return data


# ── Type system ──────────────────────────────────────────────────────────────

COMPLIANCE_VALUES  = {'yes', 'partially', 'partial', 'no', 'na'}
COMPLIANCE_DEFAULT_SCORES = {'yes': 1.0, 'partially': 0.5, 'partial': 0.5, 'no': 0.0, 'na': None}


class QuestionTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model  = QuestionTemplate
        fields = [
            'id', 'ref', 'title', 'text', 'field_types', 'options',
            'placeholder', 'required', 'order',
            # Assessor guidance (from bulk import)
            'guidance', 'evidence_required',
            # BR/RE this evaluation criterion belongs to (null = standalone)
            'requirement',
            # Scoring
            'max_score', 'weightage',
            # File config
            'file_required', 'allowed_types', 'max_file_size_mb', 'max_files',
            # Retirement (soft-delete): retired questions are hidden from new audits
            'is_active', 'retired_at',
        ]
        read_only_fields = ['retired_at']

    def validate_weightage(self, value):
        if value is None:
            return value
        if value <= 0:
            raise serializers.ValidationError('Weightage must be greater than 0.')
        if value > 100:
            raise serializers.ValidationError('Weightage cannot exceed 100.')
        return value

    def validate_options(self, options):
        """Guard the compliance scale: only YES / PARTIALLY / NO / NA are valid,
        their weights must satisfy YES > PARTIALLY > NO, and NA must never
        contribute to the score."""
        if not isinstance(options, list):
            return options

        comp = [o for o in options if isinstance(o, dict) and o.get('_for') == 'compliance']
        if not comp:
            return options

        scores = {}
        for opt in comp:
            value = str(opt.get('value', '')).strip().lower()
            if value not in COMPLIANCE_VALUES:
                raise serializers.ValidationError(
                    'Compliance options must be YES, PARTIALLY, NO or NA '
                    f'(got "{opt.get("value")}").'
                )
            key = 'partially' if value in ('partial', 'partially') else value
            if key in scores:
                raise serializers.ValidationError(f'Duplicate compliance option "{key.upper()}".')
            raw = opt.get('score', opt.get('weight'))
            scores[key] = COMPLIANCE_DEFAULT_SCORES[key] if raw in (None, '') else float(raw)

        for required in ('yes', 'partially', 'no'):
            if required not in scores:
                raise serializers.ValidationError(
                    'The compliance scale must include YES, PARTIALLY and NO.'
                )

        if scores.get('na') not in (None, 0, 0.0):
            raise serializers.ValidationError(
                'NA must not carry a score — it is excluded from scoring entirely.'
            )
        if not (scores['yes'] > scores['partially'] > scores['no']):
            raise serializers.ValidationError(
                'Invalid weight configuration: YES must score higher than '
                'PARTIALLY, which must score higher than NO.'
            )
        return options


class RequirementSerializer(serializers.ModelSerializer):
    label     = serializers.CharField(read_only=True)
    questions = QuestionTemplateSerializer(many=True, read_only=True)

    class Meta:
        model  = Requirement
        fields = ['id', 'code', 'kind', 're_number', 'label', 'title', 'description',
                   'order', 'weightage',
                   # Tagging (domain + free tags)
                   'domain', 'tags',
                   # Phase 2 (SL): FR mapping + minimum applicable SL.
                   'foundational_req', 'min_sl',
                   'questions']
        read_only_fields = ['id', 'label']

    def validate_tags(self, value):
        if value in (None, ''):
            return []
        if not isinstance(value, list) or any(not isinstance(t, str) for t in value):
            raise serializers.ValidationError('Tags must be a list of text values.')
        cleaned = []
        for t in value:
            t = t.strip()[:60]
            if t and t.lower() not in [c.lower() for c in cleaned]:
                cleaned.append(t)
        if len(cleaned) > 30:
            raise serializers.ValidationError('At most 30 tags per requirement.')
        return cleaned

    def validate_foundational_req(self, value):
        if value in (None, ''):
            return None
        try:
            iv = int(value)
        except (TypeError, ValueError):
            raise serializers.ValidationError('FR must be 1–7.')
        if iv < 1 or iv > 7:
            raise serializers.ValidationError('FR must be 1–7.')
        return iv

    def validate_min_sl(self, value):
        if value in (None, ''):
            return None
        try:
            iv = int(value)
        except (TypeError, ValueError):
            raise serializers.ValidationError('Min SL must be 1–4.')
        if iv < 1 or iv > 4:
            raise serializers.ValidationError('Min SL must be 1–4.')
        return iv

    def validate(self, attrs):
        kind = attrs.get('kind', getattr(self.instance, 'kind', Requirement.Kind.NONE))
        num  = attrs.get('re_number', getattr(self.instance, 're_number', 0))
        if kind == Requirement.Kind.RE and not num:
            attrs['re_number'] = 1
        if kind in (Requirement.Kind.BR, Requirement.Kind.NONE):
            attrs['re_number'] = 0
        return attrs


class PhaseTemplateSerializer(serializers.ModelSerializer):
    questions    = QuestionTemplateSerializer(many=True, read_only=True)
    requirements = RequirementSerializer(many=True, read_only=True)

    class Meta:
        model  = ChecklistPhaseTemplate
        fields = ['id', 'label', 'order', 'requirements', 'questions']


class SubtypeSerializer(serializers.ModelSerializer):
    phases = PhaseTemplateSerializer(many=True, read_only=True)

    class Meta:
        model  = ChecklistSubtype
        fields = ['id', 'label', 'order', 'phases']


class TypeGroupSerializer(serializers.ModelSerializer):
    subtypes        = SubtypeSerializer(many=True, read_only=True)
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')

    class Meta:
        model  = ChecklistTypeGroup
        fields = ['id', 'label', 'standard_code', 'features',
                  'is_builtin', 'created_by', 'created_by_name', 'created_at', 'updated_at', 'subtypes']
        read_only_fields = ['id', 'created_by', 'created_at', 'updated_at']

    def validate_features(self, value):
        if value in (None, ''):
            return normalize_features(None)
        if not isinstance(value, dict):
            raise serializers.ValidationError('Features must be an object of on/off switches.')
        return normalize_features(value)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['features'] = normalize_features(instance.features)
        return data


class TypeGroupListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for listing (no nested questions)."""
    subtypes        = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')

    class Meta:
        model  = ChecklistTypeGroup
        fields = ['id', 'label', 'standard_code', 'features',
                  'is_builtin', 'created_by_name', 'updated_at', 'subtypes']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['features'] = normalize_features(instance.features)
        return data

    def get_subtypes(self, obj):
        return [{'id': s.id, 'label': s.label, 'order': s.order} for s in obj.subtypes.all()]


# ── Checklist ────────────────────────────────────────────────────────────────

class EvidenceQuestionMappingSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')

    class Meta:
        model  = EvidenceQuestionMapping
        fields = ['id', 'question_key', 'notes', 'created_by_name', 'created_at']
        read_only_fields = ['id', 'created_by_name', 'created_at']


class ChecklistFileSerializer(serializers.ModelSerializer):
    url           = serializers.SerializerMethodField()
    exists        = serializers.SerializerMethodField()
    uploaded_by_name = serializers.CharField(source='uploaded_by.username', read_only=True, default='')
    mapped_questions = EvidenceQuestionMappingSerializer(
        source='question_mappings', many=True, read_only=True)
    # Flat list of extra question keys (convenience for question views).
    linked_question_keys = serializers.SerializerMethodField()

    class Meta:
        model  = ChecklistFile
        fields = [
            'id', 'question_key', 'linked_question_keys', 'mapped_questions',
            'scope', 'evidence_kind', 'title', 'description',
            'integrity_status', 'integrity_checked_at', 'encrypted',
            'original_name', 'mime_type', 'size_bytes',
            'uploaded_at', 'uploaded_by_name', 'url', 'exists',
            # Integrity & versioning
            'sha256', 'version', 'is_current', 'replaces',
        ]
        read_only_fields = ['sha256', 'version', 'is_current', 'replaces',
                            'linked_question_keys', 'mapped_questions',
                            'url', 'exists', 'integrity_status', 'integrity_checked_at', 'encrypted']

    def get_linked_question_keys(self, obj):
        keys = set()
        for m in (obj.question_mappings.all()
                  if hasattr(obj, 'question_mappings') else []):
            if str(m.question_key):
                keys.add(str(m.question_key))
        return sorted(keys)

    def get_exists(self, obj):
        """True when the file bytes are actually present in storage.

        A row can outlive its bytes (storage wiped, manual delete) — callers
        use this to render "missing, please re-upload" instead of a dead link
        that lands on Django's 404 page.
        """
        try:
            name = obj.file.name if obj.file else ''
            if not name:
                return False
            return obj.file.storage.exists(name)
        except Exception:
            return False

    def get_url(self, obj):
        # Authenticated, permission-checked download endpoint — never the raw
        # /media/ URL (public, unauthorised, and an HTML 404 page when the
        # bytes are missing). None when missing so the UI shows a
        # "missing" state instead of a broken link.
        if not self.get_exists(obj):
            return None
        path = f'/api/checklists/{obj.checklist_id}/files/{obj.pk}/download/'
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(path)
        return path


class ChecklistPermissionSerializer(serializers.ModelSerializer):
    username        = serializers.CharField(source='user.username', read_only=True)
    granted_by_name = serializers.CharField(source='granted_by.username', read_only=True, default='')

    class Meta:
        model  = ChecklistPermission
        fields = ['id', 'user', 'username', 'access_level', 'granted_by_name', 'granted_at']
        read_only_fields = ['id', 'granted_by', 'granted_at']


class ChecklistRevisionSerializer(serializers.ModelSerializer):
    edited_by_name = serializers.CharField(source='edited_by.username', read_only=True, default='Unknown')

    class Meta:
        model  = ChecklistRevision
        fields = ['id', 'edited_by_name', 'edited_at', 'is_complete', 'note', 'responses_snapshot']


class ChecklistRevisionFeedSerializer(serializers.ModelSerializer):
    """Flat cross-checklist revision feed for the admin Activity Log — omits the
    (potentially large) responses_snapshot and adds checklist identity fields
    so a single list can span every checklist, not just one."""
    edited_by_name   = serializers.CharField(source='edited_by.username', read_only=True, default='Unknown')
    checklist_title  = serializers.CharField(source='checklist.title', read_only=True, default='')
    checklist_client = serializers.CharField(source='checklist.client', read_only=True, default='')

    class Meta:
        model  = ChecklistRevision
        fields = ['id', 'checklist', 'checklist_title', 'checklist_client',
                  'edited_by_name', 'edited_at', 'is_complete', 'note']


class AuditActivitySerializer(serializers.ModelSerializer):
    actor_name      = serializers.CharField(source='actor.username', read_only=True, default='')
    checklist_title = serializers.CharField(source='checklist.title', read_only=True, default='')
    event_label     = serializers.SerializerMethodField()

    class Meta:
        model  = AuditActivity
        fields = ['id', 'checklist', 'checklist_title', 'actor', 'actor_name',
                  'event', 'event_label', 'object_type', 'object_id',
                  'requirement_id', 'question_id', 'evidence_id', 'evidence_version',
                  'prev_value', 'new_value', 'description', 'metadata', 'created_at']
        read_only_fields = fields

    def get_event_label(self, obj):
        try:
            return obj.get_event_display()
        except Exception:
            return obj.event


class ChecklistSerializer(serializers.ModelSerializer):
    author_name    = serializers.CharField(source='author.username', read_only=True)
    author_role    = serializers.SerializerMethodField()
    subtype_label  = serializers.CharField(source='subtype_obj.label', read_only=True, default='')
    type_label     = serializers.CharField(source='subtype_obj.type_group.label', read_only=True, default='')
    my_access      = serializers.SerializerMethodField()
    company_name   = serializers.CharField(source='company.name', read_only=True, default='')
    features       = serializers.SerializerMethodField()
    standard_code  = serializers.CharField(source='subtype_obj.type_group.standard_code',
                                           read_only=True, default='')
    zone_name      = serializers.CharField(source='zone.name', read_only=True, default='')
    zone_kind      = serializers.CharField(source='zone.kind', read_only=True, default='')
    effective_site = serializers.CharField(read_only=True)
    standard_part  = serializers.SerializerMethodField()

    def get_standard_part(self, obj):
        std = obj.standard
        return std.part if std else ''

    site_id = serializers.PrimaryKeyRelatedField(
        source='site_record',
        queryset=Site.objects.select_related('company').all(),
        required=False,
        allow_null=True,
    )
    site_name = serializers.CharField(
        source='site_record.name',
        read_only=True,
        default='',
    )
    site_location = serializers.CharField(
        source='site_record.location',
        read_only=True,
        default='',
    )

    class Meta:
        model  = Checklist
        fields = [
            'id', 'title', 'client', 'company', 'company_name', 'audit_group',
            'author', 'author_name', 'author_role',
            'date', 'remarks', 'checklist_type', 'subtype', 'subtype_obj',
            'subtype_label', 'type_label',
            'responses', 'is_complete', 'ml_target_default',
            # Tags (dashboards / filtering) + archive state
            'site_id', 'site_name', 'site_location',
            'system_name', 'business_unit', 'audit_cycle', 'domain',
            'effective_site', 'is_archived', 'archived_at', 'standard_part',
            # Phase 2 (SL): zone/conduit this checklist assesses.
            'zone', 'zone_name', 'zone_kind',
            'created_at', 'updated_at',
            'my_access', 'features', 'standard_code',
        ]
        read_only_fields = ['author', 'author_name', 'author_role', 'created_at', 'updated_at',
                            'subtype_label', 'type_label', 'my_access', 'company_name',
                            'zone_name', 'zone_kind', 'features', 'standard_code',
                            'is_archived', 'archived_at', 'effective_site', 'standard_part',
                            'site_name', 'site_location']

    def get_features(self, obj):
        return obj.features

    def get_my_access(self, obj):
        request = self.context.get('request') if hasattr(self, 'context') else None
        if not request or not getattr(request, 'user', None) or not request.user.is_authenticated:
            return None
        try:
            from .permissions import get_checklist_access
            return get_checklist_access(request.user, obj)
        except Exception:
            return None

    def get_author_role(self, obj):
        if obj.author.is_superuser:
            return Role.ADMIN
        try:
            return obj.author.profile.role
        except Exception:
            return None

    def validate_ml_target_default(self, value):
        if value in (None, ''):
            return None
        try:
            iv = int(value)
        except (TypeError, ValueError):
            raise serializers.ValidationError('ML default target must be 1–4.')
        if iv < 1 or iv > 4:
            raise serializers.ValidationError('ML default target must be 1–4.')
        return iv

    def validate(self, attrs):
        from .governance import finalisation_errors, na_without_justification
        if self.instance is not None and self.instance.is_archived:
            raise serializers.ValidationError(
                'This audit is archived: it is a read-only historical record.')
        # Finalising requires a scope (IEC 62443 part) linking >= 1 requirement.
        if attrs.get('is_complete') and not getattr(self.instance, 'is_complete', False):
            probe = self.instance
            if probe is None or 'subtype_obj' in attrs:
                probe = Checklist(subtype_obj=attrs.get('subtype_obj',
                                                        getattr(self.instance, 'subtype_obj', None)))
            errs = finalisation_errors(probe)
            if errs:
                raise serializers.ValidationError({'is_complete': errs})
        # Not Applicable needs a justification note (checked on change only).
        if 'responses' in attrs and self.instance is not None:
            bad = na_without_justification(self.instance.responses, attrs['responses'])
            if bad:
                raise serializers.ValidationError({'responses': [
                    'A justification note is required whenever an answer is set to '
                    f'Not Applicable (missing for {len(bad)} question(s): '
                    f'{", ".join(bad[:8])}{"…" if len(bad) > 8 else ""}).']})
        # Structured Site must belong to the checklist's Company.
        site = attrs.get('site_record', getattr(self.instance, 'site_record', None))
        company = attrs.get('company', getattr(self.instance, 'company', None))
        company_id = getattr(company, 'pk', company)
        if site is not None and company_id:
            if int(site.company_id) != int(company_id):
                raise serializers.ValidationError({
                    'site_id': 'Site does not belong to this audit\'s company.'
                })

        # Phase 2 (SL): a zone must belong to the checklist's company when
        # both are set.
        zone = attrs.get('zone', getattr(self.instance, 'zone', None))
        company = attrs.get('company', getattr(self.instance, 'company', None))
        company_id = getattr(company, 'pk', company)
        if zone is not None and company_id:
            zone_company = getattr(zone, 'company_id', None)
            if zone_company and int(zone_company) != int(company_id):
                raise serializers.ValidationError(
                    {'zone': 'Zone does not belong to this audit\'s company.'})
        return attrs


class RequirementMaturitySerializer(serializers.ModelSerializer):
    requirement_label = serializers.CharField(source='requirement.label', read_only=True)
    assessed_by_name = serializers.CharField(source='assessed_by.username', read_only=True, default='')

    class Meta:
        model = RequirementMaturity
        fields = ['id', 'checklist', 'requirement', 'requirement_label',
                  'ml_achieved', 'ml_target', 'not_applicable',
                  'rationale', 'override_reason',
                  'decision_source', 'client_contact', 'client_input_note', 'sl_target',
                  'assessed_by', 'assessed_by_name', 'assessed_at']
        read_only_fields = ['id', 'checklist', 'requirement', 'requirement_label',
                            'assessed_by', 'assessed_by_name', 'assessed_at']


class ChecklistDetailSerializer(ChecklistSerializer):
    """Includes files, permissions, and revision history."""
    files       = ChecklistFileSerializer(many=True, read_only=True)
    permissions = ChecklistPermissionSerializer(many=True, read_only=True)
    revisions   = ChecklistRevisionSerializer(many=True, read_only=True)

    class Meta(ChecklistSerializer.Meta):
        fields = ChecklistSerializer.Meta.fields + ['files', 'permissions', 'revisions']


# ─────────────────────────────────────────────────────────────
#  Background jobs (Celery)
# ─────────────────────────────────────────────────────────────

class BackgroundJobSerializer(serializers.ModelSerializer):
    """Read-only job view for polling from React.

    Deliberately excludes nothing sensitive because job rows only ever contain
    database ids, flags and error text — never credentials or file contents.
    """
    requested_by_username = serializers.CharField(source='requested_by.username',
                                                  default=None, read_only=True)
    checklist_title = serializers.CharField(source='checklist.title',
                                            default=None, read_only=True)
    duration_seconds = serializers.SerializerMethodField()
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = BackgroundJob
        fields = [
            'id', 'task_id', 'job_type', 'status', 'operation', 'parameters',
            'progress', 'progress_note', 'result_reference', 'result_meta',
            'error_message', 'retries', 'worker', 'requested_by',
            'requested_by_username', 'checklist', 'checklist_title',
            'created_at', 'started_at', 'completed_at', 'duration_seconds',
            'download_url',
        ]
        read_only_fields = fields

    def get_duration_seconds(self, obj):
        return obj.duration_seconds

    def get_download_url(self, obj):
        if obj.status == BackgroundJob.Status.SUCCESS and obj.result_reference:
            return f'/api/jobs/{obj.pk}/download/'
        return None
