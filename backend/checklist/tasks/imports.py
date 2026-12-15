"""
checklist/tasks/imports.py — Excel/CSV checklist template import.

The API stores the uploaded file on disk (never in the Celery message) and
passes only the subtype id and the stored path. The whole import runs in one
database transaction so a failure cannot leave a half-imported questionnaire.
"""

from __future__ import annotations

import logging
import os

from django.conf import settings
from django.db import DatabaseError, DataError, IntegrityError, transaction

from ..jobs import mark_success
from ..models import ChecklistSubtype
from .base import audit_task, progress

logger = logging.getLogger('checklist.tasks.imports')


class ImportError_(Exception):
    """Permanent import problem (bad file) — retrying will not help."""


@audit_task(name='checklist.imports.import_template', max_retries=1)
def import_checklist_template_task(self, *, job_id=None, subtype_id=None, storage_path=None):
    # Import helpers from the existing synchronous implementation so both paths
    # behave identically (no duplicated parsing rules).
    from ..views import (
        _import_build_header_map, _import_cell, _import_parse_fr,
        _import_parse_kind, _import_parse_min_sl,
        _import_parse_response_type, _import_read_rows,
    )
    from ..models import (
        ChecklistPhaseTemplate, QuestionTemplate, Requirement,
    )

    subtype = ChecklistSubtype.objects.get(pk=subtype_id)
    absolute = os.path.join(settings.MEDIA_ROOT, storage_path)
    if not os.path.exists(absolute):
        raise ImportError_(f'Uploaded file no longer available: {storage_path}')

    progress(job_id, 10, 'Reading file')

    class _Upload:
        """Minimal file-like shim matching what the parser expects.

        openpyxl probes the stream (tell/seek/seekable/...) so anything not
        explicitly defined is delegated to the real file object — otherwise
        every .xlsx import fails with "'_Upload' object has no attribute …".
        """
        def __init__(self, path):
            self.name = path
            self._fh = open(path, 'rb')

        def __getattr__(self, item):
            if item.startswith('__'):
                raise AttributeError(item)
            return getattr(self.__dict__['_fh'], item)

        def read(self, *a):
            return self._fh.read(*a)

        def seek(self, *a):
            return self._fh.seek(*a)

        def tell(self):
            return self._fh.tell()

        def close(self):
            self._fh.close()

    upload = _Upload(absolute)
    try:
        header, data_rows = _import_read_rows(upload)
    except Exception as exc:
        raise ImportError_(f'Could not read file: {exc}') from exc
    finally:
        upload.close()

    if not header:
        raise ImportError_('File is empty.')

    idx = _import_build_header_map(header)
    # BR/RE kind header is optional: missing or empty cells mean "no kind".
    missing = [r for r in ('phase', 'req_code', 'question') if r not in idx]
    if missing:
        raise ImportError_('Missing required column(s): ' + ', '.join(missing))

    stats = {'phases_created': 0, 'requirements_created': 0, 'questions_imported': 0}
    total = max(1, len(data_rows))
    excel_row = 1
    req_code = ''

    try:
        with transaction.atomic():
            phase_cache, req_cache, req_q_counts = {}, {}, {}
            next_phase_order = subtype.phases.count()
            last_phase_label = ''

            for position, row in enumerate(data_rows, start=1):
                excel_row = position + 1  # header is row 1
                phase_label = _import_cell(row, idx['phase']) or last_phase_label
                req_code = _import_cell(row, idx['req_code'])
                question = _import_cell(row, idx['question'])
                if not phase_label or not question:
                    continue
                last_phase_label = phase_label

                phase = phase_cache.get(phase_label)
                if phase is None:
                    phase, created = ChecklistPhaseTemplate.objects.get_or_create(
                        subtype=subtype, label=phase_label,
                        defaults={'order': next_phase_order},
                    )
                    if created:
                        next_phase_order += 1
                        stats['phases_created'] += 1
                    phase_cache[phase_label] = phase

                kind, re_number = _import_parse_kind(_import_cell(row, idx.get('kind')))
                # Phase 2 (SL): optional FR / Min SL columns, row-level errors.
                try:
                    fr = _import_parse_fr(_import_cell(row, idx.get('fr')))
                    min_sl = _import_parse_min_sl(_import_cell(row, idx.get('min_sl')))
                except ValueError as exc:
                    raise ImportError_(
                        f'Import failed at row {excel_row}: {exc}') from exc
                req_key = (phase.id, req_code, kind, re_number)
                requirement = req_cache.get(req_key)
                if requirement is None:
                    requirement, created = Requirement.objects.get_or_create(
                        phase=phase, code=req_code, kind=kind, re_number=re_number,
                        defaults={'order': phase.requirements.count(),
                                  'foundational_req': fr, 'min_sl': min_sl},
                    )
                    if created:
                        stats['requirements_created'] += 1
                    elif fr is not None or min_sl is not None:
                        # Re-imports fill the licensed SL mapping in place.
                        touched = []
                        if fr is not None and requirement.foundational_req != fr:
                            requirement.foundational_req = fr
                            touched.append('foundational_req')
                        if min_sl is not None and requirement.min_sl != min_sl:
                            requirement.min_sl = min_sl
                            touched.append('min_sl')
                        if touched:
                            requirement.save(update_fields=touched)
                    req_cache[req_key] = requirement
                    req_q_counts[req_key] = 0

                req_q_counts[req_key] += 1
                q_index = req_q_counts[req_key]
                if kind == Requirement.Kind.RE:
                    kind_tag = f'RE{re_number}'
                    ref = f'{req_code}-{kind_tag}-{q_index}'
                elif kind == Requirement.Kind.BR:
                    ref = f'{req_code}-BR-{q_index}'
                else:
                    ref = f'{req_code}-{q_index}'

                field_types, options = _import_parse_response_type(
                    _import_cell(row, idx.get('response_type')))

                # update_or_create keeps the task idempotent on re-run.
                QuestionTemplate.objects.update_or_create(
                    phase=phase, requirement=requirement, ref=ref,
                    defaults={
                        'title': question[:300],
                        'text': question,
                        'field_types': field_types,
                        'options': options,
                        'guidance': _import_cell(row, idx.get('guidance')),
                        'evidence_required': _import_cell(row, idx.get('evidence_required')),
                        'order': q_index - 1,
                    },
                )
                stats['questions_imported'] += 1
                if position % 50 == 0:
                    progress(job_id, 10 + int(80 * position / total), f'{position}/{total} rows')
    except (DataError, IntegrityError, DatabaseError) as exc:
        logger.error('template import failed subtype=%s row=%s code=%s err=%s',
                     subtype_id, excel_row, req_code, exc)
        raise ImportError_(f'Import failed at row {excel_row}: {exc}. '
                           f'Requirement code was "{req_code}".') from exc

    # The uploaded template is transient input, not audit evidence.
    try:
        os.remove(absolute)
    except OSError:
        logger.warning('could not remove import upload %s', storage_path)

    if job_id:
        mark_success(job_id, result_meta=stats, note='Import complete')
    logger.info('template import done subtype=%s stats=%s', subtype_id, stats)
    return {'ok': True, **stats}
