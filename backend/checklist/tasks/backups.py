"""
checklist/tasks/backups.py — scheduled backup of audits + files (Celery Beat).

Runs the same `manage.py backup` routine on a nightly schedule so the
database and media/ can never drift apart unattended, then prunes
timestamped backup folders beyond the retention limit.

Like the other maintenance tasks this runs jobless from Beat (job_id=None):
progress and outcome go to the worker log, and when triggered with a job_id
(e.g. a manual run) the BackgroundJob row is updated like any other task.
"""

from __future__ import annotations

import logging
import os
import shutil

from django.conf import settings
from django.core.management import call_command

from ..jobs import mark_success
from .base import audit_task, progress

logger = logging.getLogger('checklist.tasks.backups')


def _backup_parent(dest: str = '') -> str:
    configured = dest or getattr(settings, 'BACKUP_DIR', '') or ''
    return os.path.abspath(configured or os.path.join(str(settings.BASE_DIR), 'backups'))


def _prune_backups(parent: str, keep: int) -> list[str]:
    """Delete oldest icat-backup-* folders, keeping the newest `keep`."""
    keep = max(1, int(keep))
    try:
        entries = sorted(
            d for d in os.listdir(parent)
            if d.startswith('icat-backup-')
            and os.path.isdir(os.path.join(parent, d))
        )
    except OSError:
        return []
    pruned = []
    for stale in entries[:-keep] if len(entries) > keep else []:
        try:
            shutil.rmtree(os.path.join(parent, stale))
            pruned.append(stale)
        except OSError as exc:
            logger.warning('backup prune skipped %s: %s', stale, exc)
    return pruned


@audit_task(name='checklist.backups.nightly_backup', max_retries=1)
def nightly_backup_task(self, *, job_id=None, dest='', keep_count=None):
    parent = _backup_parent(dest)
    keep = (int(keep_count) if keep_count is not None
            else int(getattr(settings, 'BACKUP_KEEP_COUNT', 7)))

    progress(job_id, 10, 'Backing up database + media')
    # Reuses the exact routine as `manage.py backup` (pg_dump with dumpdata
    # fallback, media.tgz, manifest.json) — one code path, no drift.
    call_command('backup', dest=parent, trigger='nightly', verbosity=0)

    progress(job_id, 90, 'Pruning old backups')
    pruned = _prune_backups(parent, keep)

    try:
        newest = sorted(
            d for d in os.listdir(parent) if d.startswith('icat-backup-'))
        latest = newest[-1] if newest else ''
    except OSError:
        latest = ''

    if job_id:
        mark_success(job_id,
                      result_reference=os.path.join(parent, latest) if latest else parent,
                      result_meta={'backup': latest, 'pruned': pruned, 'kept': keep},
                      note='Nightly backup complete')
    logger.info('nightly backup done dir=%s pruned=%s', latest, pruned)
    return {'ok': True, 'backup': latest, 'pruned': pruned, 'kept': keep}
