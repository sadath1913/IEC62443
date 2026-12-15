"""
checklist/job_views.py — HTTP surface for background jobs.

Flow (report example):

    POST /api/reports/generate/   → authorization check → BackgroundJob row
                                  → Celery message      → 202 {job}
    GET  /api/jobs/<id>/          → poll status/progress
    GET  /api/jobs/<id>/download/ → stream the artefact once SUCCESS

Authorization is always checked *before* a task is created, and task arguments
are limited to database ids and validated flags — nothing from the frontend is
trusted verbatim.
"""

from __future__ import annotations

import logging
import os
import uuid

from django.conf import settings
from django.http import FileResponse
from rest_framework import status
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from .jobs import enqueue_job
from .models import BackgroundJob, Checklist, ChecklistFile, ChecklistSubtype, Role
from .permissions import IsAdmin, IsAdminOrAuditor, CanExportReports, get_checklist_access, get_role
from .serializers import BackgroundJobSerializer
from .tasks import (
    generate_audit_report_task,
    import_checklist_template_task,
    process_evidence_task,
    recalculate_assessment_task,
)

logger = logging.getLogger('checklist.jobs')

MAX_IMPORT_BYTES = 20 * 1024 * 1024
ALLOWED_IMPORT_EXT = ('.xlsx', '.csv')


def _visible_jobs(user):
    """Admins see every job; everyone else sees only the jobs they requested."""
    queryset = BackgroundJob.objects.select_related('requested_by', 'checklist')
    if get_role(user) == Role.ADMIN:
        return queryset
    return queryset.filter(requested_by=user)


# ── Report generation ────────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([CanExportReports])
def generate_report_view(request):
    """Queue a full audit report (PDF or Excel). Returns immediately with the job record.

    Allowed roles: superadmin, admin, auditor (class-level CanExportReports;
    viewers are rejected with 403). Additionally the requester must be
    allowed to view the audit (own or explicitly shared) — otherwise 404 —
    so exports can never leak audits the requester cannot open.
    """
    try:
        checklist_id = int(request.data.get('checklist_id') or 0)
    except (TypeError, ValueError):
        return Response({'detail': 'checklist_id must be an integer.'}, status=400)

    fmt = str(request.data.get('format') or 'pdf').lower()
    if fmt == 'csv':
        fmt = 'xlsx'  # retired legacy format maps to Excel
    if fmt not in ('pdf', 'xlsx'):
        return Response({'detail': "format must be 'pdf' or 'xlsx'."}, status=400)

    checklist = Checklist.objects.filter(pk=checklist_id).first()
    if checklist is None or get_checklist_access(request.user, checklist) is None:
        return Response({'detail': 'Not found.'}, status=404)

    job_type = (BackgroundJob.JobType.REPORT_PDF if fmt == 'pdf'
                else BackgroundJob.JobType.REPORT_EXCEL)
    job, created = enqueue_job(
        job_type=job_type,
        task=generate_audit_report_task,
        user=request.user,
        checklist=checklist,
        operation=f'Generate {fmt.upper()} audit report',
        parameters={'checklist_id': checklist.pk, 'format': fmt},
        # One live report per audit/format/user — repeated clicks reuse the job.
        dedupe_key=f'report:{checklist.pk}:{fmt}:{request.user.pk}',
        queue='reports',
        task_kwargs={'checklist_id': checklist.pk, 'fmt': fmt},
    )
    return Response(BackgroundJobSerializer(job).data,
                    status=status.HTTP_202_ACCEPTED if created else status.HTTP_200_OK)


# ── Asynchronous template import ─────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAdmin])
@parser_classes([MultiPartParser, FormParser])
def queue_template_import_view(request, subtype_id):
    """Store the uploaded template and queue its import (admin only)."""
    subtype = ChecklistSubtype.objects.filter(pk=subtype_id).first()
    if subtype is None:
        return Response({'detail': 'Checklist subtype not found.'}, status=404)

    upload = request.FILES.get('file')
    if not upload:
        return Response({'detail': 'No file uploaded.'}, status=400)
    extension = os.path.splitext(upload.name or '')[1].lower()
    if extension not in ALLOWED_IMPORT_EXT:
        return Response({'detail': 'Only .xlsx or .csv files are supported.'}, status=400)
    if upload.size > MAX_IMPORT_BYTES:
        return Response({'detail': 'File too large.'}, status=400)

    subdir = getattr(settings, 'IMPORT_SUBDIR', 'imports')
    directory = os.path.join(settings.MEDIA_ROOT, subdir)
    os.makedirs(directory, exist_ok=True)
    stored_name = f'{uuid.uuid4().hex}{extension}'
    with open(os.path.join(directory, stored_name), 'wb') as fh:
        for chunk in upload.chunks():
            fh.write(chunk)
    storage_path = os.path.join(subdir, stored_name)

    job, created = enqueue_job(
        job_type=BackgroundJob.JobType.CHECKLIST_IMPORT,
        task=import_checklist_template_task,
        user=request.user,
        operation=f'Import template into subtype {subtype.label}',
        parameters={'subtype_id': subtype.pk, 'file': upload.name[:200]},
        dedupe_key=f'import:{subtype.pk}',
        queue='imports',
        task_kwargs={'subtype_id': subtype.pk, 'storage_path': storage_path},
    )
    return Response(BackgroundJobSerializer(job).data,
                    status=status.HTTP_202_ACCEPTED if created else status.HTTP_200_OK)


# ── Assessment recalculation ─────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAdminOrAuditor])
def queue_recalculation_view(request):
    try:
        checklist_id = int(request.data.get('checklist_id') or 0)
    except (TypeError, ValueError):
        return Response({'detail': 'checklist_id must be an integer.'}, status=400)

    checklist = Checklist.objects.filter(pk=checklist_id).first()
    if checklist is None or get_checklist_access(request.user, checklist) is None:
        return Response({'detail': 'Not found.'}, status=404)

    job, created = enqueue_job(
        job_type=BackgroundJob.JobType.ASSESSMENT_RECALC,
        task=recalculate_assessment_task,
        user=request.user,
        checklist=checklist,
        operation='Recalculate compliance assessment',
        parameters={'checklist_id': checklist.pk},
        dedupe_key=f'recalc:{checklist.pk}',
        task_kwargs={'checklist_id': checklist.pk},
    )
    return Response(BackgroundJobSerializer(job).data,
                    status=status.HTTP_202_ACCEPTED if created else status.HTTP_200_OK)


# ── Evidence processing ──────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAdminOrAuditor])
def queue_evidence_processing_view(request, file_id):
    record = (ChecklistFile.objects
              .select_related('checklist')
              .filter(pk=file_id)
              .first())
    if record is None or get_checklist_access(request.user, record.checklist) != 'edit':
        return Response({'detail': 'Not found.'}, status=404)

    job, created = enqueue_job(
        job_type=BackgroundJob.JobType.EVIDENCE_PROCESS,
        task=process_evidence_task,
        user=request.user,
        checklist=record.checklist,
        operation=f'Process evidence #{record.pk}',
        parameters={'file_id': record.pk},
        dedupe_key=f'evidence:{record.pk}',
        task_kwargs={'file_id': record.pk},
    )
    return Response(BackgroundJobSerializer(job).data,
                    status=status.HTTP_202_ACCEPTED if created else status.HTTP_200_OK)


# ── Job status / artefacts ───────────────────────────────────────────────────

@api_view(['GET'])
def jobs_view(request):
    """Recent background jobs for the caller (admins: everyone's)."""
    queryset = _visible_jobs(request.user)
    job_type = request.query_params.get('job_type')
    job_status = request.query_params.get('status')
    checklist_id = request.query_params.get('checklist_id')
    if job_type:
        queryset = queryset.filter(job_type=job_type)
    if job_status:
        queryset = queryset.filter(status=job_status.upper())
    if checklist_id and checklist_id.isdigit():
        queryset = queryset.filter(checklist_id=int(checklist_id))
    return Response(BackgroundJobSerializer(queryset[:100], many=True).data)


@api_view(['GET'])
def job_detail_view(request, job_id):
    job = _visible_jobs(request.user).filter(pk=job_id).first()
    if job is None:
        return Response({'detail': 'Not found.'}, status=404)
    return Response(BackgroundJobSerializer(job).data)


@api_view(['GET'])
def job_download_view(request, job_id):
    job = _visible_jobs(request.user).filter(pk=job_id).first()
    if job is None:
        return Response({'detail': 'Not found.'}, status=404)
    if job.status != BackgroundJob.Status.SUCCESS or not job.result_reference:
        return Response({'detail': 'Result is not available yet.', 'status': job.status},
                        status=409)

    # result_reference is written by the worker; still refuse anything that
    # tries to escape MEDIA_ROOT.
    base = os.path.realpath(settings.MEDIA_ROOT)
    path = os.path.realpath(os.path.join(base, job.result_reference))
    if not path.startswith(base + os.sep) or not os.path.isfile(path):
        return Response({'detail': 'Result file is no longer available.'}, status=410)

    return FileResponse(open(path, 'rb'), as_attachment=True,
                        filename=os.path.basename(path))
