"""
checklist/governance.py — shared guards and helpers for the governance layer:

  * last-Admin protection
  * archived-audit (read-only) guard
  * finalisation rules (scope must link at least one requirement)
  * N/A justification rules
"""
from django.contrib.auth.models import User
from rest_framework.response import Response

from .models import ApprovalStatus, Checklist, QuestionTemplate, Requirement, Role

ARCHIVED_MESSAGE = ('This audit is archived: it is a read-only historical record '
                    'and cannot be modified or deleted.')


# ── Last Admin ────────────────────────────────────────────────────────────────

def active_admins():
    """Users who can currently act as Admin (active, approved, admin role/superuser)."""
    from django.db.models import Q
    return (User.objects.filter(is_active=True)
            .filter(Q(is_superuser=True) | Q(profile__role=Role.ADMIN))
            .exclude(profile__approval_status__in=[ApprovalStatus.PENDING, ApprovalStatus.REJECTED])
            .distinct())


def is_admin_user(user):
    if user.is_superuser:
        return True
    prof = getattr(user, 'profile', None)
    return bool(prof and prof.role == Role.ADMIN)


def would_remove_last_admin(user, *, new_role=None, new_active=None, deleting=False):
    """True when applying the change would leave the system with no active Admin."""
    if not (user.is_active and is_admin_user(user)):
        return False                                   # not currently an active admin
    still_admin = (not deleting
                   and (new_active is None or bool(new_active))
                   and (user.is_superuser or new_role is None or new_role == Role.ADMIN))
    if still_admin:
        return False
    return not active_admins().exclude(pk=user.pk).exists()


LAST_ADMIN_MESSAGE = ('This is the last remaining active Admin. Promote or enable another '
                      'Admin before disabling, demoting or deleting this account.')


# ── Archive guard ─────────────────────────────────────────────────────────────

def archived_response(checklist):
    """409 Response if the audit is archived, else None."""
    if checklist is not None and getattr(checklist, 'is_archived', False):
        return Response({'detail': ARCHIVED_MESSAGE, 'archived': True}, status=409)
    return None


# ── Finalisation / scope ──────────────────────────────────────────────────────

def scope_summary(checklist):
    """What the audit is scoped to: standard part + requirement / question counts
    (active questions only)."""
    st = checklist.subtype_obj
    if st is None:
        return {'part': '', 'standard': '', 'requirements': 0, 'questions': 0}
    reqs = Requirement.objects.filter(phase__subtype=st).count()
    qs = QuestionTemplate.objects.filter(phase__subtype=st, is_active=True).count()
    tg = st.type_group
    return {'part': tg.part, 'standard': tg.label, 'requirements': reqs, 'questions': qs}


def finalisation_errors(checklist):
    """Reasons an audit cannot be finalised (marked complete). Empty = OK.

    An assessment must be scoped to an IEC 62443 standard and link at least one
    requirement (a BR/RE requirement, or — for legacy banks without
    requirements — at least one active question).
    """
    errors = []
    if checklist.subtype_obj_id is None:
        errors.append('Select an IEC 62443 part (scope) for this assessment before finalising.')
        return errors
    sc = scope_summary(checklist)
    if sc['requirements'] == 0 and sc['questions'] == 0:
        errors.append('The assessment must link at least one requirement before it can be '
                      'finalised — import or add requirements to the selected standard.')
    return errors


# ── Not-Applicable justification ──────────────────────────────────────────────

def na_without_justification(old_responses, new_responses):
    """Question ids newly set to N/A with no note. Only *changes* are checked, so
    older audits that already contain bare N/A answers can still be saved."""
    from .assessment import NA, compliance_of, note_of
    bad = []
    old_responses = old_responses or {}
    for key in list((new_responses or {}).keys()):
        if not str(key).endswith('_compliance'):
            continue
        qid = str(key)[:-len('_compliance')]
        if compliance_of(new_responses, qid) != NA:
            continue
        if compliance_of(old_responses, qid) == NA and not note_of(new_responses, qid) \
                and note_of(old_responses, qid) == '':
            continue                                   # pre-existing bare N/A — leave alone
        if not note_of(new_responses, qid):
            bad.append(qid)
    return bad
