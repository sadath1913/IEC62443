"""
checklist/tasks/reports.py — audit report generation (PDF / Excel).

Reports can take many seconds for a large audit, so they never run inside the
HTTP request cycle: the API creates a BackgroundJob, queues this task and
returns the job id. The produced file is written under
``MEDIA_ROOT/<REPORT_SUBDIR>/`` and only its path is stored on the job row.

Both formats render the same shared payload from checklist.reporting so PDF
and Excel can never disagree.
"""

from __future__ import annotations

import logging
import os
import uuid

from django.conf import settings
from django.utils import timezone

from ..activity import log_activity
from ..jobs import mark_success
from ..models import AuditActivity, BackgroundJob, Checklist
from ..reporting import build_report_data, render_excel, render_pdf
from .base import audit_task, progress

logger = logging.getLogger('checklist.tasks.reports')

REPORT_FORMATS = {'pdf': BackgroundJob.JobType.REPORT_PDF,
                  'xlsx': BackgroundJob.JobType.REPORT_EXCEL}


def _report_dir() -> str:
    path = os.path.join(settings.MEDIA_ROOT, getattr(settings, 'REPORT_SUBDIR', 'reports'))
    os.makedirs(path, exist_ok=True)
    return path


@audit_task(name='checklist.reports.generate_audit_report')
def generate_audit_report_task(self, *, job_id=None, checklist_id=None, fmt='pdf'):
    """Generate a full audit report (PDF or Excel) from the shared builder.

    Idempotent: re-running overwrites the job's artefact for the same job id
    rather than creating audit-visible duplicates.
    """
    checklist = (Checklist.objects
                 .select_related('company', 'author', 'subtype_obj__type_group')
                 .prefetch_related('files__question_mappings')
                 .get(pk=checklist_id))

    progress(job_id, 20, 'Collecting audit data')
    data = build_report_data(checklist)

    progress(job_id, 60, 'Rendering report')
    subdir = getattr(settings, 'REPORT_SUBDIR', 'reports')
    stem = f'audit-{checklist.pk}-job{job_id or uuid.uuid4().hex[:8]}'
    if fmt == 'xlsx':
        payload, ext = render_excel(data), '.xlsx'
    else:
        fmt = 'pdf'
        payload, ext = render_pdf(data), '.pdf'
    path = os.path.join(_report_dir(), stem + ext)
    with open(path, 'wb') as fh:
        fh.write(payload)

    relative = os.path.join(subdir, os.path.basename(path))
    size = os.path.getsize(path)
    summary = data['summary']
    if job_id:
        mark_success(job_id, result_reference=relative,
                     result_meta={'bytes': size, 'format': fmt,
                                  'compliance_pct': summary.get('compliance_pct'),
                                  'progress_pct': summary.get('progress_pct')},
                     note='Report ready')
        job = BackgroundJob.objects.select_related('requested_by').filter(pk=job_id).first()
        actor = getattr(job, 'requested_by', None)
        log_activity(actor, AuditActivity.Event.REPORT_GENERATED, checklist=checklist,
                     object_type='report', object_id=job_id,
                     description=f'{fmt.upper()} report generated for "{checklist.title}"',
                     metadata={'format': fmt, 'bytes': size})
    logger.info('report generated checklist=%s file=%s bytes=%s', checklist.pk, relative, size)
    return {'ok': True, 'file': relative, 'bytes': size, 'format': fmt}
