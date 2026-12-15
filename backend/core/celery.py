"""
core/celery.py — Celery application for the OT Audit backend.

Architecture
------------
    React → Django REST API → PostgreSQL
                            → Celery task queue → Redis broker
                                                → Celery worker → background work

Redis is the broker and the (short-lived) result backend. PostgreSQL stays the
authoritative store: every user-visible background job is persisted as a
``checklist.BackgroundJob`` row so audit history survives a Redis flush.

Configuration comes from the environment only (see backend/.env.example);
nothing is hard-coded here:

    CELERY_BROKER_URL=redis://127.0.0.1:6379/2
    CELERY_RESULT_BACKEND=redis://127.0.0.1:6379/3

Start a worker / scheduler:

    celery -A core worker -l info -Q default,reports,imports,maintenance
    celery -A core beat   -l info
"""

import logging
import os

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'core.settings')

logger = logging.getLogger('core.celery')

try:
    from celery import Celery
    from celery.signals import (
        task_failure,
        task_prerun,
        task_postrun,
        task_retry,
        setup_logging,
    )
except ImportError:  # pragma: no cover - Celery optional (cache/Redis still work)
    Celery = None
    app = None
else:
    app = Celery('ot_audit')
    # All CELERY_* settings from core/settings.py.
    app.config_from_object('django.conf:settings', namespace='CELERY')
    # Automatic discovery of <app>/tasks.py and <app>/tasks/*.py modules.
    app.autodiscover_tasks()

    @setup_logging.connect
    def _use_django_logging(**_kwargs):  # pragma: no cover
        """Keep Django's LOGGING config (structured, single format) in workers."""
        from logging.config import dictConfig
        from django.conf import settings as dj_settings
        dictConfig(dj_settings.LOGGING)

    # ── Structured task lifecycle logging ────────────────────────────────────
    # Makes it possible to answer: which task ran, on which worker, did it
    # succeed, why did it fail, was it retried.

    @task_prerun.connect
    def _log_prerun(task_id=None, task=None, **_kwargs):
        logger.info('task start name=%s task_id=%s worker=%s',
                    getattr(task, 'name', '?'), task_id, _hostname())

    @task_postrun.connect
    def _log_postrun(task_id=None, task=None, state=None, **_kwargs):
        logger.info('task end name=%s task_id=%s state=%s worker=%s',
                    getattr(task, 'name', '?'), task_id, state, _hostname())

    @task_retry.connect
    def _log_retry(request=None, reason=None, **_kwargs):
        logger.warning('task retry name=%s task_id=%s reason=%s',
                       getattr(request, 'task', '?'), getattr(request, 'id', '?'), reason)

    @task_failure.connect
    def _log_failure(task_id=None, exception=None, sender=None, **_kwargs):
        logger.error('task failed name=%s task_id=%s error=%s',
                     getattr(sender, 'name', '?'), task_id, exception, exc_info=True)

    def _hostname():
        try:
            return app.current_worker_task.request.hostname  # type: ignore[union-attr]
        except Exception:
            return os.environ.get('HOSTNAME', 'local')

    @app.task(bind=True, ignore_result=True)
    def debug_task(self):  # pragma: no cover - smoke test helper
        logger.info('celery debug_task ok request=%r', self.request)
