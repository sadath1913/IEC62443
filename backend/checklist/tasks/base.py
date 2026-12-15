"""
checklist/tasks/base.py — shared task scaffolding.

``AuditTask`` ties every Celery task to its persistent ``BackgroundJob`` row so
that state transitions (QUEUED → STARTED → SUCCESS/FAILED/RETRY), timing,
worker identity, retry counts and error text are always recorded in
PostgreSQL — a failure is never silently lost.
"""

from __future__ import annotations

import functools
import logging

from celery import Task, shared_task
from django.core.exceptions import ObjectDoesNotExist, ValidationError

from ..jobs import mark_failed, mark_retry, mark_started, set_progress

logger = logging.getLogger('checklist.tasks')

# Errors that will never succeed on a retry — they are recorded as FAILED
# immediately instead of consuming the retry budget.
PERMANENT_ERRORS = (ObjectDoesNotExist, ValidationError, ValueError, TypeError,
                    KeyError, FileNotFoundError)

# Conservative defaults: bounded retries with exponential backoff + jitter, and
# hard/soft time limits so a stuck job cannot occupy a worker forever.
DEFAULT_TASK_KWARGS = dict(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=10,
    retry_backoff_max=600,
    retry_jitter=True,
    max_retries=3,
    acks_late=True,
    soft_time_limit=540,
    time_limit=600,
)


class AuditTask(Task):
    """Base task that mirrors Celery state into the BackgroundJob row."""

    def on_retry(self, exc, task_id, args, kwargs, einfo):
        job_id = kwargs.get('job_id')
        if job_id:
            mark_retry(job_id, exc, self.request.retries)
        super().on_retry(exc, task_id, args, kwargs, einfo)

    def on_failure(self, exc, task_id, args, kwargs, einfo):
        job_id = kwargs.get('job_id')
        if job_id:
            mark_failed(job_id, exc, self.request.retries)
        super().on_failure(exc, task_id, args, kwargs, einfo)


def audit_task(**options):
    """Decorator: a shared_task using AuditTask plus job start bookkeeping."""
    def decorator(func):
        @functools.wraps(func)
        def wrapper(self, *args, job_id: int | None = None, **kwargs):
            if job_id is not None:
                job = mark_started(job_id, task_id=self.request.id,
                                   worker=str(self.request.hostname or ''))
                if job is None:
                    # Job row gone (e.g. purged) — nothing to report against.
                    logger.error('task %s aborted: job %s missing', self.name, job_id)
                    return {'ok': False, 'detail': 'job row missing'}
                if job.status == 'SUCCESS':  # idempotency: already produced
                    logger.info('task %s skipped: job %s already complete', self.name, job_id)
                    return {'ok': True, 'detail': 'already complete'}
            try:
                return func(self, *args, job_id=job_id, **kwargs)
            except PERMANENT_ERRORS as exc:
                # Bad input (missing row, invalid argument, unreadable file):
                # retrying cannot help, so record the failure and stop.
                logger.error('task %s permanent failure job=%s err=%s',
                             self.name, job_id, exc)
                if job_id is not None:
                    mark_failed(job_id, exc, self.request.retries)
                return {'ok': False, 'detail': str(exc)[:300]}

        task_kwargs = {**DEFAULT_TASK_KWARGS, 'base': AuditTask, **options}
        return shared_task(**task_kwargs)(wrapper)
    return decorator


def progress(job_id: int | None, percent: int, note: str = '') -> None:
    if job_id is not None:
        set_progress(job_id, percent, note)
