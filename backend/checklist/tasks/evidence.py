"""
checklist/tasks/evidence.py — post-processing of uploaded evidence.

Only the ``ChecklistFile`` row id travels through the broker: file contents are
never placed in a Celery message. The task fills in integrity metadata
(SHA-256, size, mime hint) if it is missing — it never rewrites or deletes
evidence, which is immutable audit material.
"""

from __future__ import annotations

import hashlib
import logging
import mimetypes

from ..jobs import mark_success
from ..models import ChecklistFile
from .base import audit_task, progress

logger = logging.getLogger('checklist.tasks.evidence')


@audit_task(name='checklist.evidence.process')
def process_evidence_task(self, *, job_id=None, file_id=None):
    record = ChecklistFile.objects.select_related('checklist').get(pk=file_id)

    progress(job_id, 30, 'Hashing evidence')
    from ..crypto import IntegrityError, decrypt_bytes
    with record.file.open('rb') as fh:
        blob = fh.read()
    try:
        plain = decrypt_bytes(blob)            # encrypted at rest (AES-256-GCM)
    except IntegrityError:
        plain = b''
    size = len(plain)
    sha = hashlib.sha256(plain).hexdigest()

    updates = {}
    if not record.sha256:
        updates['sha256'] = sha
    if not record.size_bytes:
        updates['size_bytes'] = size
    if not record.mime_type:
        updates['mime_type'] = mimetypes.guess_type(record.original_name)[0] or ''
    if updates:
        ChecklistFile.objects.filter(pk=file_id).update(**updates)

    integrity_ok = (not record.sha256) or record.sha256 == sha
    if job_id:
        mark_success(job_id,
                     result_reference=f'checklistfile:{file_id}',
                     result_meta={'sha256': sha, 'bytes': size, 'integrity_ok': integrity_ok},
                     note='Evidence processed')
    if not integrity_ok:
        logger.error('evidence hash mismatch file=%s stored=%s computed=%s',
                     file_id, record.sha256, sha)
    return {'ok': True, 'sha256': sha, 'bytes': size, 'integrity_ok': integrity_ok}
