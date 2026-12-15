from rest_framework.permissions import BasePermission
from .models import Role, UserProfile, ChecklistPermission


def get_role(user):
    if not user or not user.is_authenticated:
        return None
    if user.is_superuser:
        return Role.ADMIN
    try:
        return user.profile.role
    except (UserProfile.DoesNotExist, Exception):
        return Role.VIEWER


def get_checklist_access(user, checklist):
    """
    Returns the effective access level for this user on this checklist.
    Admin → always 'edit'.
    Per-checklist permission overrides default role if it grants MORE access.
    Auditor on own checklist → 'edit'.
    Auditor on another auditor's checklist → None (no access) unless granted.
    Viewer by default → 'view', but can be upgraded to 'edit' by admin grant.
    """
    access = _raw_checklist_access(user, checklist)
    # Archived audits are permanent, read-only historical records: nobody —
    # Admins included — is ever granted more than 'view'.
    if access is not None and getattr(checklist, 'is_archived', False):
        return 'view'
    return access


def _raw_checklist_access(user, checklist):
    role = get_role(user)
    if role == Role.ADMIN:
        return 'edit'

    # Check for explicit per-checklist grant
    try:
        perm = ChecklistPermission.objects.get(checklist=checklist, user=user)
        explicit = perm.access_level  # 'view' or 'edit'
    except ChecklistPermission.DoesNotExist:
        explicit = None

    if role == Role.AUDITOR:
        # Auditors only see audits they created — anything else requires an
        # explicit per-audit grant from an administrator.
        if checklist.author == user:
            default = 'edit'
        elif explicit is None:
            return None
        else:
            default = explicit
    else:
        default = 'view'  # Viewer default

    # Take the best of default and explicit
    levels = ['view', 'edit']
    best_default  = levels.index(default)
    best_explicit = levels.index(explicit) if explicit in levels else -1
    return levels[max(best_default, best_explicit)]


class IsAdmin(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and get_role(request.user) == Role.ADMIN


class IsSuperAdmin(BasePermission):
    """Only the Django superuser account — not regular admins."""
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_superuser)


class IsAdminOrAuditor(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and get_role(request.user) in (Role.ADMIN, Role.AUDITOR)


class CanExportReports(BasePermission):
    """Who may queue audit PDF/Excel exports.

    Superadmins (is_superuser → ADMIN), admins and auditors may export.
    Viewers never — exports contain full audit data including findings,
    notes and evidence. Per-audit visibility (own or explicitly shared)
    is additionally enforced inside the export view, so an auditor can
    never export an audit they are not allowed to open.
    """
    message = 'You do not have permission to perform this action.'

    def has_permission(self, request, view):
        return request.user.is_authenticated and get_role(request.user) in (Role.ADMIN, Role.AUDITOR)


class CanViewChecklists(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and get_role(request.user) in (
            Role.ADMIN, Role.AUDITOR, Role.VIEWER
        )


class ChecklistObjectPermission(BasePermission):
    SAFE = ('GET', 'HEAD', 'OPTIONS')

    def has_object_permission(self, request, view, obj):
        access = get_checklist_access(request.user, obj)
        if access is None:
            return False
        if request.method not in self.SAFE and getattr(obj, 'is_archived', False):
            from .governance import ARCHIVED_MESSAGE
            self.message = ARCHIVED_MESSAGE
            return False
        if request.method in self.SAFE:
            return access in ('view', 'edit')
        # Mutating methods need 'edit'
        return access == 'edit'
