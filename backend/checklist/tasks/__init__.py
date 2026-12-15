"""
checklist/tasks — Celery tasks grouped by domain.

Celery's autodiscovery imports this package, so every task module must be
imported here to be registered:

    reports.py       PDF / Excel audit report generation
    imports.py       Excel/CSV checklist template import
    assessments.py   compliance recalculation and statistics
    evidence.py      uploaded evidence post-processing (hashing, metadata)
    notifications.py e-mail / notification delivery
    maintenance.py   scheduled cleanup jobs (Celery Beat)
    backups.py       scheduled backup of audits + files (Celery Beat)

Only long-running or resource-intensive work belongs here — ordinary CRUD stays
in the request/response cycle.
"""

from .assessments import recalculate_assessment_task  # noqa: F401
from .backups import nightly_backup_task  # noqa: F401
from .evidence import process_evidence_task  # noqa: F401
from .imports import import_checklist_template_task  # noqa: F401
from .maintenance import cleanup_temp_files_task, cleanup_reports_task  # noqa: F401
from .notifications import send_notification_task  # noqa: F401
from .reports import generate_audit_report_task  # noqa: F401

__all__ = [
    'generate_audit_report_task',
    'import_checklist_template_task',
    'recalculate_assessment_task',
    'process_evidence_task',
    'send_notification_task',
    'cleanup_temp_files_task',
    'cleanup_reports_task',
    'nightly_backup_task',
]
