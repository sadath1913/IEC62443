"""
checklist/jobs.py — lifecycle helpers for persistent background jobs.

The HTTP layer calls :func:`enqueue_job`; the Celery task layer calls the
``mark_*`` helpers. Everything about a job that matters for audit traceability
lives in PostgreSQL (``BackgroundJob``), never only in Redis.

Rules enforced here:

* Task arguments are database IDs and plain flags — never credentials, never
  file contents.
* Duplicate work is suppressed with ``dedupe_key``: while a job of the same
  type/scope is QUEUED/STARTED, the existing job is returned instead of a
  second one being queued.
* A job row is created and committed *before* the message is published, so a
  worker can never receive a task whose job row does not exist yet
  (``transaction.on_commit``).
"""

from __future__ import annotations

import logging
import time

from django.db import transaction
from django.utils import timezone

from .models import BackgroundJob

logger = logging.getLogger('checklist.jobs')

LIVE_STATUSES = (BackgroundJob.Status.QUEUED, BackgroundJob.Status.STARTED,
                 BackgroundJob.Status.RETRY)


# ── Worker availability ──────────────────────────────────────────────────────
# Reports/imports need a Celery worker. If none is answering (not started, Redis
# down, broker not configured) a queued job would sit in QUEUED forever and the
# user would just see a spinner. So when no worker answers, the task is run
# right here instead (see enqueue_job). Results are cached briefly so a burst of
# requests does not ping the broker every time.
_WORKER_CACHE = {'checked_at': 0.0, 'ok': False}
_WORKER_OK_TTL = 30.0       # trust "a worker answered" for 30 s
_WORKER_BAD_TTL = 10.0      # re-check "no worker" after 10 s (so a started worker is noticed fast)


def worker_available(force: bool = False) -> bool:
    """True if jobs can be handled by a Celery worker (or run eagerly)."""
    try:
        from celery import current_app
    except Exception:                                    # Celery not installed
        return False
    if current_app.conf.task_always_eager:
        return True
    from django.conf import settings
    if not getattr(settings, 'CELERY_BROKER_URL', ''):   # no broker configured → never queue
        return False
    now = time.monotonic()
    ttl = _WORKER_OK_TTL if _WORKER_CACHE['ok'] else _WORKER_BAD_TTL
    if not force and now - _WORKER_CACHE['checked_at'] < ttl:
        return _WORKER_CACHE['ok']
    ok = False
    try:
        ok = bool(current_app.control.inspect(timeout=1.0).ping())
    except Exception as exc:                             # broker unreachable
        logger.warning('worker check failed (%s) — will run jobs inline', exc)
    _WORKER_CACHE.update(checked_at=time.monotonic(), ok=ok)
    return ok


def find_live_job(job_type: str, dedupe_key: str) -> BackgroundJob | None:
    if not dedupe_key:
        return None
    return (BackgroundJob.objects
            .filter(job_type=job_type, dedupe_key=dedupe_key, status__in=LIVE_STATUSES)
            .order_by('-created_at')
            .first())


def enqueue_job(*, job_type: str, task, user=None, checklist=None,
                operation: str = '', parameters: dict | None = None,
                dedupe_key: str = '', queue: str | None = None,
                task_kwargs: dict | None = None) -> tuple[BackgroundJob, bool]:
    """Create the job row and publish the Celery message after commit.

    Returns ``(job, created)``; ``created=False`` means an identical job was
    already in flight and is being reused (idempotent request handling).
    """
    existing = find_live_job(job_type, dedupe_key)
    if existing is not None:
        logger.info('job reused type=%s id=%s dedupe=%s', job_type, existing.pk, dedupe_key)
        return existing, False

    job = BackgroundJob.objects.create(
        job_type=job_type,
        status=BackgroundJob.Status.QUEUED,
        requested_by=user if (user and getattr(user, 'is_authenticated', False)) else None,
        checklist=checklist,
        operation=operation or job_type,
        parameters=_safe_parameters(parameters),
        dedupe_key=dedupe_key,
    )

    kwargs = dict(task_kwargs or {})
    kwargs['job_id'] = job.pk

    def _publish():
        if not worker_available():
            # No worker is listening: run the task here so the user still gets
            # their report/import. Failures are recorded on the job row by the
            # task base class (mark_failed), exactly as they would be in a worker.
            logger.warning('no Celery worker answering — running job inline type=%s id=%s',
                           job_type, job.pk)
            try:
                result = task.apply(kwargs=kwargs, throw=False)
                BackgroundJob.objects.filter(pk=job.pk).update(task_id=result.id or '')
                if result.failed():
                    BackgroundJob.objects.filter(pk=job.pk, status__in=LIVE_STATUSES).update(
                        status=BackgroundJob.Status.FAILED,
                        error_message=str(result.result)[:2000],
                        completed_at=timezone.now())
            except Exception as exc:
                logger.error('inline job failed type=%s id=%s err=%s', job_type, job.pk, exc)
                BackgroundJob.objects.filter(pk=job.pk).update(
                    status=BackgroundJob.Status.FAILED,
                    error_message=str(exc)[:2000],
                    completed_at=timezone.now())
            return
        try:
            async_result = task.apply_async(kwargs=kwargs, queue=queue)
        except Exception as exc:  # broker unreachable → job must not look queued
            # In eager mode (local dev: CELERY_TASK_ALWAYS_EAGER=1) apply_async
            # runs the task inline, so a raised error IS the task's failure —
            # labelling it "could not queue" would send users chasing the
            # broker instead of the real problem.
            from celery import current_app
            if current_app.conf.task_always_eager:
                logger.error('eager task failed type=%s id=%s err=%s', job_type, job.pk, exc)
                BackgroundJob.objects.filter(pk=job.pk).update(
                    status=BackgroundJob.Status.FAILED,
                    error_message=str(exc)[:2000],
                    completed_at=timezone.now(),
                )
                return
            logger.error('job publish failed type=%s id=%s err=%s', job_type, job.pk, exc)
            BackgroundJob.objects.filter(pk=job.pk).update(
                status=BackgroundJob.Status.FAILED,
                error_message=f'Could not queue task: {exc}'[:2000],
                completed_at=timezone.now(),
            )
            return
        BackgroundJob.objects.filter(pk=job.pk).update(task_id=async_result.id)
        logger.info('job queued type=%s id=%s task_id=%s', job_type, job.pk, async_result.id)

    transaction.on_commit(_publish)
    return job, True


def _safe_parameters(parameters: dict | None) -> dict:
    """Strip anything that looks sensitive before persisting/logging."""
    banned = ('password', 'secret', 'token', 'credential', 'captcha', 'key')
    clean = {}
    for key, value in (parameters or {}).items():
        if any(bad in key.lower() for bad in banned):
            continue
        if isinstance(value, (str, int, float, bool, type(None))):
            clean[key] = value
        elif isinstance(value, (list, tuple, dict)):
            clean[key] = value
    return clean


# ── State transitions (called from tasks) ────────────────────────────────────

def mark_started(job_id: int, task_id: str = '', worker: str = '') -> BackgroundJob | None:
    job = BackgroundJob.objects.filter(pk=job_id).first()
    if job is None:
        logger.error('job missing on start id=%s', job_id)
        return None
    updates = {'status': BackgroundJob.Status.STARTED, 'progress': 0,
               'error_message': '', 'completed_at': None}
    if job.started_at is None:
        updates['started_at'] = timezone.now()
    if task_id:
        updates['task_id'] = task_id
    if worker:
        updates['worker'] = worker
    BackgroundJob.objects.filter(pk=job_id).update(**updates)
    return BackgroundJob.objects.get(pk=job_id)


def set_progress(job_id: int, percent: int, note: str = '') -> None:
    percent = max(0, min(100, int(percent)))
    BackgroundJob.objects.filter(pk=job_id).update(progress=percent, progress_note=note[:200])


def mark_success(job_id: int, *, result_reference: str = '', result_meta: dict | None = None,
                 note: str = '') -> None:
    BackgroundJob.objects.filter(pk=job_id).update(
        status=BackgroundJob.Status.SUCCESS,
        progress=100,
        progress_note=note[:200],
        result_reference=result_reference[:500],
        result_meta=result_meta or {},
        error_message='',
        completed_at=timezone.now(),
    )
    logger.info('job success id=%s ref=%s', job_id, result_reference)


def mark_retry(job_id: int, error: str, retries: int) -> None:
    BackgroundJob.objects.filter(pk=job_id).update(
        status=BackgroundJob.Status.RETRY,
        retries=retries,
        error_message=str(error)[:2000],
    )
    logger.warning('job retry id=%s attempt=%s err=%s', job_id, retries, error)


def mark_failed(job_id: int, error: str, retries: int = 0) -> None:
    BackgroundJob.objects.filter(pk=job_id).update(
        status=BackgroundJob.Status.FAILED,
        error_message=str(error)[:2000],
        retries=retries,
        completed_at=timezone.now(),
    )
    logger.error('job failed id=%s err=%s', job_id, error)
