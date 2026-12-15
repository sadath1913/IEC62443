"""
checklist/tasks/assessments.py — compliance recalculation and statistics.

Recalculation is a pure read + derive operation: it never mutates audit answers,
so it is fully idempotent and safe to retry. The result is cached in Redis and
summarised on the job row; PostgreSQL answers remain untouched.
"""

from __future__ import annotations

import logging

from core.cache import NS_ASSESSMENT, NS_DASHBOARD, invalidate_namespaces, safe_set

from ..cache import assessment_key, assessment_ttl
from ..jobs import mark_success
from ..models import Checklist
from .base import audit_task, progress

logger = logging.getLogger('checklist.tasks.assessments')


@audit_task(name='checklist.assessments.recalculate')
def recalculate_assessment_task(self, *, job_id=None, checklist_id=None, audit_group=None):
    """Recompute compliance summaries for one audit or a whole audit group."""
    from ..assessment import assess_checklist

    queryset = (Checklist.objects
                .select_related('subtype_obj__type_group', 'zone__company')
                .prefetch_related('files__question_mappings'))
    if checklist_id:
        checklists = list(queryset.filter(pk=checklist_id))
    elif audit_group:
        checklists = list(queryset.filter(audit_group=audit_group))
    else:
        raise ValueError('checklist_id or audit_group is required')

    total = max(1, len(checklists))
    summaries = []
    for position, checklist in enumerate(checklists, start=1):
        payload = assess_checklist(checklist)
        safe_set(assessment_key(checklist.pk, checklist.updated_at), payload, assessment_ttl())
        totals = payload.get('totals', {})
        summaries.append({'checklist': checklist.pk,
                          'compliance_pct': totals.get('compliance_pct'),
                          'progress_pct': totals.get('progress_pct')})
        progress(job_id, int(100 * position / total), f'{position}/{total} audits')

    invalidate_namespaces((NS_ASSESSMENT, NS_DASHBOARD))
    if job_id:
        mark_success(job_id, result_meta={'audits': summaries}, note='Recalculated')
    logger.info('assessment recalculated count=%s', len(summaries))
    return {'ok': True, 'audits': summaries}
