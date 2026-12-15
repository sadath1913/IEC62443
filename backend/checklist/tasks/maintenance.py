"""
checklist/tasks/maintenance.py — housekeeping tasks (Celery Beat ready).

These tasks are registered but *not* scheduled by default: add entries to
``CELERY_BEAT_SCHEDULE`` in core/settings.py when you actually want them to run
(see backend/CELERY.md). They only ever remove generated artefacts and stale
job rows — never audit answers, revisions or uploaded evidence.
"""

from __future__ import annotations

import logging
import os
import time

from django.conf import settings
from django.utils import timezone

from ..jobs import mark_success
from ..models import BackgroundJob
from .base import audit_task

logger = logging.getLogger('checklist.tasks.maintenance')


def _older_than(path: str, days: int) -> bool:
    try:
        return (time.time() - os.path.getmtime(path)) > days * 86400
    except OSError:
        return False


@audit_task(name='checklist.maintenance.cleanup_reports', max_retries=1)
def cleanup_reports_task(self, *, job_id=None, older_than_days=None):
    """Delete generated report files past their retention window."""
    days = int(older_than_days or getattr(settings, 'REPORT_RETENTION_DAYS', 30))
    directory = os.path.join(settings.MEDIA_ROOT, getattr(settings, 'REPORT_SUBDIR', 'reports'))
    removed = 0
    if os.path.isdir(directory):
        for name in os.listdir(directory):
            path = os.path.join(directory, name)
            if os.path.isfile(path) and _older_than(path, days):
                try:
                    os.remove(path)
                    removed += 1
                except OSError as exc:
                    logger.warning('report cleanup skipped %s: %s', name, exc)

    stale = timezone.now() - timezone.timedelta(days=days)
    marked = (BackgroundJob.objects
              .filter(status=BackgroundJob.Status.SUCCESS, completed_at__lt=stale)
              .exclude(result_reference='')
              .update(result_reference='', progress_note='artefact expired'))

    if job_id:
        mark_success(job_id, result_meta={'files_removed': removed, 'jobs_cleared': marked},
                     note='Report cleanup done')
    logger.info('report cleanup removed=%s jobs_cleared=%s', removed, marked)
    return {'ok': True, 'files_removed': removed, 'jobs_cleared': marked}


@audit_task(name='checklist.maintenance.cleanup_temp_files', max_retries=1)
def cleanup_temp_files_task(self, *, job_id=None, older_than_days=1):
    """Remove abandoned import uploads (transient input, not evidence)."""
    directory = os.path.join(settings.MEDIA_ROOT, getattr(settings, 'IMPORT_SUBDIR', 'imports'))
    removed = 0
    if os.path.isdir(directory):
        for name in os.listdir(directory):
            path = os.path.join(directory, name)
            if os.path.isfile(path) and _older_than(path, int(older_than_days)):
                try:
                    os.remove(path)
                    removed += 1
                except OSError as exc:
                    logger.warning('temp cleanup skipped %s: %s', name, exc)
    if job_id:
        mark_success(job_id, result_meta={'files_removed': removed}, note='Temp cleanup done')
    logger.info('temp cleanup removed=%s', removed)
    return {'ok': True, 'files_removed': removed}
