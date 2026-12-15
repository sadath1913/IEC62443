"""
checklist/activity.py — append-only audit activity logging.

log_activity() never raises: logging must never break the request it observes.
Callers should wrap the mutation + its log call in transaction.atomic() where
practical so the change and its trail stay consistent.
"""

import logging

logger = logging.getLogger('checklist.activity')

MAX_VALUE_LEN = 2000


def _short(value):
    text = '' if value is None else str(value)
    return text[:MAX_VALUE_LEN]


def log_activity(actor, event, *, checklist=None, object_type='', object_id='',
                 requirement_id='', question_id='', evidence_id=None,
                 evidence_version=None, prev_value='', new_value='',
                 description='', metadata=None):
    """Create one AuditActivity row. Returns the row, or None on failure."""
    from .models import AuditActivity
    try:
        user_id = getattr(actor, 'pk', None) if actor is not None else None
        cl_id = getattr(checklist, 'pk', None) if checklist is not None else None
        if cl_id is None and isinstance(checklist, int):
            cl_id = checklist  # allow passing a raw pk
        return AuditActivity.objects.create(
            checklist_id=cl_id,
            actor_id=user_id,
            event=event,
            object_type=str(object_type or '')[:32],
            object_id=str(object_id or '')[:100],
            requirement_id=str(requirement_id or '')[:100],
            question_id=str(question_id or '')[:100],
            evidence_id=evidence_id,
            evidence_version=evidence_version,
            prev_value=_short(prev_value),
            new_value=_short(new_value),
            description=str(description or event)[:300],
            metadata=dict(metadata or {}),
        )
    except Exception:                                   # noqa: BLE001
        logger.exception('audit activity logging failed (event=%s)', event)
        return None


def audit_snapshot(checklist):
    """Small immutable snapshot stored when an audit is deleted."""
    if checklist is None:
        return {}
    get = lambda name: getattr(checklist, name, '')
    return {
        'audit_id': getattr(checklist, 'pk', None),
        'title': str(get('title') or ''),
        'client': str(get('client') or ''),
        'company': str(getattr(getattr(checklist, 'company', None), 'name', '') or ''),
        'is_complete': bool(get('is_complete')),
    }
