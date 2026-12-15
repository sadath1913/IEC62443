"""Core project package.

Importing the Celery app here makes @shared_task work everywhere once Celery
is installed. It is guarded so the project runs fine without Celery.
"""

try:
    from .celery import app as celery_app  # noqa: F401
    __all__ = ('celery_app',)
except Exception:  # pragma: no cover - Celery is optional
    __all__ = ()
