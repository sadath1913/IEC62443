# Celery integration — OT Audit backend

Long-running work never happens inside an HTTP request. Django creates a job
record, queues a Celery message on Redis, and returns immediately; a worker does
the work and updates the job.

```
React → Django REST API → PostgreSQL (BackgroundJob row)
                        → Celery task queue → Redis broker
                                            → Celery worker → background processing
React polls GET /api/jobs/<id>/ → downloads the artefact when SUCCESS
```

PostgreSQL is authoritative. Redis holds only transient broker/result state
(`CELERY_RESULT_EXPIRES`, 1h by default); audit history lives in the
`checklist.BackgroundJob` table.

## Layout

```
backend/
├── core/celery.py                 Celery app, autodiscovery, lifecycle logging
├── core/settings.py               CELERY_* configuration (env driven)
└── checklist/
    ├── jobs.py                    job creation + state transitions
    ├── job_views.py               REST endpoints (queue / poll / download)
    ├── models.py                  BackgroundJob
    └── tasks/
        ├── base.py                AuditTask base, retry/timeout defaults
        ├── reports.py             PDF/Excel audit reports
        ├── imports.py             Excel/CSV template import
        ├── assessments.py         compliance recalculation
        ├── evidence.py            evidence hashing / integrity metadata
        ├── notifications.py       e-mail delivery
        └── maintenance.py         cleanup jobs (Beat-ready)
```

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/reports/generate/` | queue a report (`checklist_id`, `format=pdf\|xlsx`) |
| POST | `/api/subtypes/<id>/import-async/` | queue a template import (multipart `file`) |
| POST | `/api/assessments/recalculate/` | queue compliance recalculation (`checklist_id`) |
| POST | `/api/evidence/<file_id>/process/` | queue evidence processing |
| GET | `/api/jobs/` | recent jobs (admins see all, others their own) |
| GET | `/api/jobs/<id>/` | status, progress, error, timings |
| GET | `/api/jobs/<id>/download/` | artefact once status is `SUCCESS` |

Queueing returns `202` with the job record. Statuses: `QUEUED` → `STARTED` →
(`RETRY`) → `SUCCESS` / `FAILED`, plus `progress` (0-100) and `progress_note`.

The original synchronous import endpoint (`/api/subtypes/<id>/import/`) is
unchanged, so the existing React UI keeps working as-is.

## Environment

```bash
CELERY_BROKER_URL=redis://127.0.0.1:6379/2
CELERY_RESULT_BACKEND=redis://127.0.0.1:6379/3
# production: rediss://:<password>@redis.internal:6379/2   (TLS, private network)

CELERY_CONCURRENCY=2
CELERY_PREFETCH=1
CELERY_MAX_TASKS_PER_CHILD=100
CELERY_SOFT_TIME_LIMIT=540
CELERY_TIME_LIMIT=600
CELERY_RESULT_EXPIRES=3600
CELERY_TASK_ALWAYS_EAGER=0     # 1 = run inline (tests/offline development)
REPORT_RETENTION_DAYS=30
```

## Running

```bash
pip install -r requirements.txt
python manage.py migrate                      # creates the BackgroundJob table

celery -A core worker -l info -Q default,reports,imports,maintenance
celery -A core beat -l info                   # only needed for scheduled jobs
celery -A core inspect active                 # what is running right now
```

With Docker: `docker compose up -d` starts PostgreSQL, Redis, a worker and Beat.

Queues: `reports`, `imports`, `maintenance`, `default`. Run separate workers per
queue in production so a 5-minute report cannot delay a notification.

## Task guarantees

* **Idempotent** — imports use `update_or_create`, recalculation is a pure
  derivation, and a job already marked `SUCCESS` is skipped on redelivery.
* **No lost failures** — every exception is written to `BackgroundJob.error_message`
  with the retry count; the row never stays `STARTED` after a crash beyond the
  time limit, and a broker publish failure marks the job `FAILED` at once.
* **Bounded retries** — 3 attempts by default, exponential backoff (10s → 10min)
  with jitter. Permanent errors (missing row, invalid file, bad argument) fail
  immediately instead of retrying.
* **Late acknowledgement** — `acks_late` + `reject_on_worker_lost` re-queue work
  if a worker dies mid-task.
* **Transactional** — the template import runs in a single `transaction.atomic()`
  block, so a failure cannot leave a half-imported questionnaire.
* **Deduplicated** — a `dedupe_key` per (operation, scope, user) reuses the live
  job instead of queueing the same work twice.

## Audit traceability

Every job row records: `requested_by`, `operation`, `checklist`, `task_id`,
`parameters` (ids/flags only), `status`, `progress`, `retries`, `worker`,
`created_at`, `started_at`, `completed_at`, `error_message`, `result_reference`.
Jobs are also visible read-only in the Django admin.

## Security

* Task arguments carry database ids and validated flags only — never passwords,
  tokens or session data; anything key-like is stripped before it is persisted.
* Evidence files are never placed in a Celery message; uploads are written to
  disk and referenced by path/id.
* Authorization is checked in the view *before* a job is created, and job
  visibility/downloads are re-checked on every poll and download.
* Download paths are confined to `MEDIA_ROOT`.
* Redis and workers belong on a private network; never expose Redis publicly.
  Use `rediss://` plus a password in shared environments.

## Scheduled jobs (Celery Beat)

`nightly-backup` (`checklist.backups.nightly_backup`, 02:30 by default) is
scheduled out of the box — env-driven via `BACKUP_ENABLED` / `BACKUP_CRON` /
`BACKUP_KEEP_COUNT` / `BACKUP_DIR` (see `backend/.env.example`). It runs the
same routine as `python manage.py backup` (database + `media/` + manifest),
then prunes backup folders beyond the retention limit. It only fires while
Beat + worker + Redis are running.

Registered but unscheduled tasks:
`checklist.maintenance.cleanup_reports`, `checklist.maintenance.cleanup_temp_files`.
Enable one by adding an entry:

```python
from celery.schedules import crontab
CELERY_BEAT_SCHEDULE = {
    'nightly-report-cleanup': {
        'task': 'checklist.maintenance.cleanup_reports',
        'schedule': crontab(hour=2, minute=30),
    },
}
```

Cleanup only ever removes generated reports and abandoned import uploads —
audit answers, revisions and evidence are never touched.

## Verification

```bash
python manage.py cache_check                  # Redis connectivity
CELERY_TASK_ALWAYS_EAGER=1 python manage.py shell -c "
from django.contrib.auth.models import User
from checklist.jobs import enqueue_job
from checklist.models import BackgroundJob, Checklist
from checklist.tasks import generate_audit_report_task
c = Checklist.objects.first()
job, _ = enqueue_job(job_type=BackgroundJob.JobType.REPORT_PDF,
                     task=generate_audit_report_task, user=c.author, checklist=c,
                     dedupe_key='verify', task_kwargs={'checklist_id': c.pk, 'fmt': 'pdf'})
job.refresh_from_db(); print(job.status, job.result_reference)"
```

Verified behaviour: report artefact produced and recorded (`SUCCESS`, 100%),
duplicate requests reuse the live job, a missing audit is recorded as `FAILED`
with the error text, recalculation refreshes cached summaries, and
password/token-like parameters are stripped before persistence.
