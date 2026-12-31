"""
checklist/reporting.py — single source of truth for audit reports.

build_report_data(checklist) assembles every value the PDF and Excel
exports show, so the two formats can never disagree. Both renderers below
consume only that dict — no independent queries, no independent maths.
"""

from __future__ import annotations

from django.utils import timezone

from .assessment import assess_checklist, compliance_of, note_of

COMPLIANCE_LABELS = {
    'yes': 'Yes / Compliant',
    'partially': 'Partially Compliant',
    'no': 'No / Non-Compliant',
    'na': 'N/A',
    None: 'Not Answered',
}


def _question_lookup(checklist):
    """{(str id): {ref, title, phase, requirement, kind}} from the template,
    or {} when the audit uses static (non-database) phases."""
    lookup = {}
    subtype = checklist.subtype_obj
    if subtype is None:
        return lookup, 'responses'
    for phase in subtype.phases.prefetch_related('requirements', 'questions').all():
        req_by_id = {r.id: r for r in phase.requirements.all()}
        for q in phase.questions.all():
            req = req_by_id.get(q.requirement_id)
            lookup[str(q.id)] = {
                'ref': q.ref or '', 'title': q.title or '',
                'phase': phase.label or '',
                'requirement': req.label if req else '',
                'kind': req.kind if req else '',
            }
    return lookup, 'template'


def _response_question_ids(responses):
    ids = set()
    for key in (responses or {}):
        base = str(key)
        for suffix in ('_compliance', '_radio', '_checkbox', '_text', '_obs'):
            if base.endswith(suffix) and len(base) > len(suffix):
                base = base[:-len(suffix)]
                break
        if base and not base.startswith('_'):
            ids.add(base)
    return sorted(ids)


def build_report_data(checklist):
    """Assemble the full report payload for one audit (plain python types)."""
    from .models import AuditActivity

    responses = checklist.responses or {}
    company = getattr(checklist, 'company', None)
    author = getattr(checklist, 'author', None)
    assessment = assess_checklist(checklist)
    lookup, template_source = _question_lookup(checklist)

    files = list(
        checklist.files.select_related('uploaded_by')
        .prefetch_related('question_mappings__created_by')
        .order_by('original_name', '-version'))

    # evidence rows (current versions carry the audit-visible state)
    evidence_rows = []
    mapping_rows = []
    evidence_by_question = {}
    for f in files:
        if not f.is_current:
            continue
        mappings = sorted(
            (m for m in f.question_mappings.all()),
            key=lambda m: str(m.question_key))
        mapped_keys = [str(m.question_key) for m in mappings if str(m.question_key)]
        row = {
            'id': f.pk,
            'name': f.original_name or '',
            'evidence_kind': getattr(f, 'evidence_kind', '') or '',
            'primary_question': str(f.question_key or ''),
            'mapped_questions': mapped_keys,
            'all_questions': sorted({str(f.question_key)} | set(mapped_keys)) if str(f.question_key) else mapped_keys,
            'version': f.version,
            'size_bytes': f.size_bytes or 0,
            'mime_type': f.mime_type or '',
            'sha256': f.sha256 or '',
            'uploaded_by': getattr(f.uploaded_by, 'username', '') or '',
            'uploaded_at': f.uploaded_at.isoformat() if f.uploaded_at else '',
            'url': f.file.url if f.file else '',
        }
        evidence_rows.append(row)
        for m in mappings:
            qk = str(m.question_key)
            mapping_rows.append({
                'evidence_id': f.pk, 'evidence_name': f.original_name or '',
                'version': f.version, 'question_key': qk,
                'question_ref': (lookup.get(qk) or {}).get('ref', ''),
                'question_title': (lookup.get(qk) or {}).get('title', ''),
                'notes': m.notes or '',
                'mapped_by': getattr(m.created_by, 'username', '') or '',
                'mapped_at': m.created_at.isoformat() if m.created_at else '',
            })
        for qk in row['all_questions']:
            evidence_by_question.setdefault(qk, []).append(row)

    # questions & responses (template order; responses-only fallback for static)
    question_rows = []
    seen = set()
    for phase in assessment.get('phases', []):
        for req in phase.get('requirements', []):
            for q in req.get('questions', []):
                qid = str(q['id'])
                seen.add(qid)
                comp = q.get('compliance')
                ev = evidence_by_question.get(qid, [])
                question_rows.append({
                    'phase': phase.get('label', ''),
                    'requirement': req.get('label', ''),
                    'requirement_title': req.get('title', ''),
                    'kind': (req.get('kind') or '').upper(),
                    'question_id': q['id'], 'ref': q.get('ref', ''),
                    'question': q.get('title', ''),
                    'response': COMPLIANCE_LABELS.get(comp, comp or 'Not Answered'),
                    'compliance': comp or '',
                    'answered': q.get('answered', False),
                    'notes': q.get('note', ''),
                    'evidence': '; '.join(
                        f"{e['name']} (v{e['version']})" for e in ev) or '',
                    'evidence_count': len(ev),
                })
    if template_source == 'responses':
        for qid in _response_question_ids(responses):
            if qid in seen:
                continue
            comp = compliance_of(responses, qid)
            ev = evidence_by_question.get(qid, [])
            question_rows.append({
                'phase': '', 'requirement': '', 'kind': '',
                'question_id': qid, 'ref': '', 'question': qid,
                'response': COMPLIANCE_LABELS.get(comp, comp or 'Not Answered'),
                'compliance': comp or '',
                'answered': comp is not None,
                'notes': note_of(responses, qid),
                'evidence': '; '.join(
                    f"{e['name']} (v{e['version']})" for e in ev) or '',
                'evidence_count': len(ev),
            })

    activities = AuditActivity.objects.filter(checklist=checklist)\
        .select_related('actor').order_by('-created_at')[:500]
    activity_rows = [{
        'time': a.created_at.isoformat() if a.created_at else '',
        'event': a.event, 'event_label': a.get_event_display(),
        'actor': getattr(a.actor, 'username', '') or '',
        'description': a.description or '',
        'before': a.prev_value or '', 'after': a.new_value or '',
        'question': a.question_id or '', 'evidence_id': a.evidence_id or '',
    } for a in activities]

    totals = assessment.get('totals', {})
    security_level = assessment.get('security_level')
    sl_rows = []
    if security_level:
        for entry in security_level.get('per_fr', []):
            gap = entry.get('gap')
            sl_rows.append({
                'fr': entry.get('short', ''),
                'name': entry.get('name', ''),
                'sl_t': entry.get('sl_t'),
                'sl_c': entry.get('sl_c'),
                'sl_a': entry.get('sl_a'),
                'gap': gap,
                'blocking': '; '.join(entry.get('blocking', [])),
            })
    maturity = assessment.get('maturity')
    maturity_rows = []
    if maturity:
        for r in maturity.get('requirements', []):
            maturity_rows.append({
                'requirement': r.get('requirement_label', ''),
                'phase': r.get('phase_label', ''),
                'ml': r.get('ml_achieved'),
                'target': r.get('ml_target'),
                'gap': r.get('gap'),
                'meets_target': r.get('meets_target', False),
                'not_applicable': r.get('not_applicable', False),
                'suggested_ml': r.get('suggested_ml'),
                'evidence_kinds': ', '.join(r.get('kinds_present', [])) or '—',
                'gate_missing': ', '.join(r.get('gate_missing', [])) or '',
            })
    findings = [{
        'phase': f.get('phase', ''), 'requirement': f.get('requirement', ''),
        'ref': f.get('ref', ''), 'question': f.get('title', ''),
        'note': f.get('note', ''),
        'evidence': '; '.join(
            e['name'] for e in evidence_by_question.get(str(f.get('question_id', '')), [])) or '',
    } for f in assessment.get('findings', [])]

    # ── Recorded findings (severity) + remediation tracking ──────────────────
    from django.utils import timezone as _tz
    from .models import Finding as _Finding
    _today = _tz.localdate()
    _findings_qs = (_Finding.objects.filter(checklist=checklist)
                    .select_related('requirement', 'created_by')
                    .prefetch_related('actions__owner'))
    _sev_rank = {'critical': 0, 'high': 1, 'medium': 2, 'low': 3, 'info': 4}
    finding_records, remediation_rows = [], []
    for f in sorted(_findings_qs, key=lambda x: (_sev_rank.get(x.severity, 9), x.pk)):
        acts = list(f.actions.all())
        finding_records.append({
            'id': f.pk, 'title': f.title, 'requirement': getattr(f.requirement, 'label', '') or '',
            'severity': f.get_severity_display(), 'severity_key': f.severity,
            'status': f.get_status_display(), 'observation': f.observation,
            'comment': f.comment, 'recommendation': f.recommendation,
            'justification': f.justification, 'actions': len(acts),
            'open_actions': sum(1 for a in acts if a.status != 'closed'),
            'created_by': getattr(f.created_by, 'username', '') or '',
            'created_at': f.created_at.date().isoformat()})
        for a in acts:
            remediation_rows.append({
                'finding': f.title, 'severity': f.get_severity_display(),
                'action': a.title, 'owner': a.owner_display, 'due_date': str(a.due_date),
                'status': a.get_status_display(),
                'closed_at': a.closed_at.date().isoformat() if a.closed_at else '',
                'closure_note': a.closure_note,
                'overdue': bool(a.status != 'closed' and a.due_date < _today)})
    findings_summary = {
        'total': len(finding_records),
        'open': sum(1 for f in finding_records if f['status'] in ('Open', 'In remediation')),
        'by_severity': {k: sum(1 for f in finding_records if f['severity_key'] == k)
                        for k in ('critical', 'high', 'medium', 'low', 'info')},
        'actions_total': len(remediation_rows),
        'actions_open': sum(1 for r in remediation_rows if r['status'] != 'Closed'),
        'actions_overdue': sum(1 for r in remediation_rows if r['overdue']),
    }

    return {
        'generated_at': timezone.now().isoformat(),
        'template_source': template_source,
        # Screen-identical summary backing the PDF (mirrors the frontend
        # Audit Summary page section-for-section).
        'screen_summary': build_summary_view(checklist),
        'audit': {
            'id': checklist.pk,
            'title': checklist.title or '',
            'client': checklist.client or '',
            'site': (
                getattr(getattr(checklist, 'site_record', None), 'name', '')
                or checklist.effective_site
                or ''
            ),
            'system': checklist.system_name,
            'business_unit': checklist.business_unit, 'audit_cycle': checklist.audit_cycle,
            'domain': checklist.domain,
            'archived': bool(checklist.is_archived),
            'company': getattr(company, 'name', '') or '',
            'sector': getattr(company, 'sector', '') or '',
            'standard': getattr(getattr(checklist, 'subtype_obj', None), 'type_group', None) and
                        checklist.subtype_obj.type_group.label or '',
            'checklist_type': checklist.checklist_type or '',
            'subtype': checklist.subtype or '',
            'auditor': getattr(author, 'username', '') or '',
            'zone': getattr(getattr(checklist, 'zone', None), 'name', '') or '',
            'zone_kind': getattr(getattr(checklist, 'zone', None), 'kind', '') or '',
            'date': str(checklist.date or ''),
            'status': 'Complete' if checklist.is_complete else 'In Progress',
            'remarks': checklist.remarks or '',
            'created_at': checklist.created_at.isoformat() if checklist.created_at else '',
            'updated_at': checklist.updated_at.isoformat() if checklist.updated_at else '',
        },
        'summary': {
            'total_questions': totals.get('total', 0),
            'answered': totals.get('answered', 0),
            'unanswered': totals.get('unanswered', 0),
            'yes': totals.get('yes', 0),
            'partially': totals.get('partially', 0),
            'no': totals.get('no', 0),
            'na': totals.get('na', 0),
            # Applicable questions = fulfilled + partially + not fulfilled
            # (N/A and unanswered excluded) — the compliance denominator.
            'total_applicable': (totals.get('yes', 0) + totals.get('partially', 0)
                                 + totals.get('no', 0)),
            'compliance_pct': totals.get('compliance_pct'),
            'progress_pct': totals.get('progress_pct', 0.0),
        },
        'phases': assessment.get('phases', []),
        'distribution': assessment.get('distribution', {}),
        'maturity': maturity,
        'maturity_rows': maturity_rows,
        'security_level': security_level,
        'sl_rows': sl_rows,
        'questions': question_rows,
        'evidence': evidence_rows,
        'mappings': mapping_rows,
        'evidence_summary': assessment.get('evidence', {}),
        'findings': findings,
        'finding_records': finding_records,
        'remediation_rows': remediation_rows,
        'findings_summary': findings_summary,
        'activities': activity_rows,
    }


# ─────────────────────────────────────────────────────────────────────────────
#  Excel renderer (openpyxl)
# ─────────────────────────────────────────────────────────────────────────────

_HEADER_FILL = '1F3B57'
_HEADER_FONT_COLOR = 'FFFFFF'
_ALT_FILL = 'F2F5FA'


def _style_sheet(ws, headers, rows, widths=None):
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    header_fill = PatternFill('solid', fgColor=_HEADER_FILL)
    header_font = Font(bold=True, color=_HEADER_FONT_COLOR, size=10)
    alt_fill = PatternFill('solid', fgColor=_ALT_FILL)
    thin = Side(style='thin', color='D0D7E2')
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    wrap = Alignment(vertical='top', wrap_text=True)

    ws.append(headers)
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = wrap
        cell.border = border
    for i, row in enumerate(rows, start=2):
        ws.append(list(row))
        for cell in ws[i]:
            cell.alignment = wrap
            cell.border = border
            cell.font = Font(size=10)
            if i % 2 == 0:
                cell.fill = alt_fill
    if widths:
        for col, width in enumerate(widths, start=1):
            ws.column_dimensions[ws.cell(row=1, column=col).column_letter].width = width
    ws.freeze_panes = 'A2'
    ws.auto_filter.ref = ws.dimensions
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_setup.orientation = 'landscape'
    ws.sheet_properties.pageSetUpPr.fitToPage = True


STATUS_LABELS = {
    'yes': 'Compliant',
    'partially': 'Partially Compliant',
    'no': 'Non-Compliant',
    'na': 'Not Applicable',
    '': 'Not Assessed',
}


def _format_pct_column(ws, col, start_row=2):
    """Render a compliance column as real Excel percentages (blank when N/A)."""
    for row in ws.iter_rows(min_row=start_row, min_col=col, max_col=col):
        for cell in row:
            if isinstance(cell.value, (int, float)):
                cell.value = cell.value / 100
                cell.number_format = '0.0%'
            else:
                cell.value = None


ML_METHOD_NOTE = (
    'Maturity Level (ML) is scored per requirement (0 = not addressed, '
    '1 = Initial, 2 = Managed, 3 = Defined/Practiced, 4 = Improving), '
    'evidence-gated (ML2 needs procedure evidence, ML3 an operating record, '
    'ML4 metrics/analysis/improvement). N/A requirements are excluded. '
    'Headline for 2-4-style standards is the weakest link (lowest ML across '
    'applicable requirements), shown only once every applicable requirement '
    'is assessed. ML never feeds into Compliance %.'
)

SL_METHOD_NOTE = (
    'Security Level (SL): SL-T (target, from the 3-2 risk assessment), SL-A '
    '(achieved, assessed) and optional SL-C (declared capability) are each a '
    'vector of 7 values (0-4), one per Foundational Requirement FR1 IAC, FR2 '
    'UC, FR3 SI, FR4 DC, FR5 RDF, FR6 TRE, FR7 RA, assigned per zone/conduit. '
    'SL-A per FR = highest level s such that every SR/RE with minimum '
    'applicable SL <= s is fully met (Yes; Partially/unanswered = not met; '
    'N/A excluded). Gap = SL-T minus SL-A per FR. "Meets SL-T" only if every '
    'FR with a target has gap <= 0. The SR/RE to minimum-SL table comes from '
    'the licensed IEC 62443-3-3 / 4-2 standards via import.'
)


def _sl_cell(value):
    if value is None:
        return '—'
    if value == 'not assessed':
        return 'not assessed'
    return value


def render_excel(data):
    """Render the shared report payload as .xlsx bytes (concise workbook).

    Sheets: Audit Information, Summary, Phase Summary,
    Requirements & Questions, Evidence (+ Evidence Mapping only when
    mappings exist), Maturity (only when the standard has ML enabled),
    Security Level (only when SL applies). No internal metadata, no
    activity log.
    """
    from openpyxl import Workbook

    wb = Workbook()
    a, s = data['audit'], data['summary']

    # 1. Audit Information
    ws = wb.active
    ws.title = 'Audit Information'
    info_rows = [
        ('Audit ID', a['id']), ('Audit name', a['title']),
        ('Company', a['company']), ('Sector', a['sector']), ('Site', a['site']),
        ('Standard', a['standard']),
        ('Checklist / standard', ' / '.join(x for x in (a['checklist_type'], a['subtype']) if x)),
        ('Auditor(s)', a['auditor']), ('Audit date', a['date']),
        ('Status', a['status']), ('Remarks', a['remarks'] or '—'),
        ('System', a.get('system') or '—'), ('Business unit', a.get('business_unit') or '—'),
        ('Audit cycle', a.get('audit_cycle') or '—'), ('Domain', a.get('domain') or '—'),
        ('Archived (read-only)', 'Yes' if a.get('archived') else 'No'),
        ('Overall compliance %',
         s['compliance_pct'] if s['compliance_pct'] is not None else 'N/A'),
        ('Report generated (UTC)', data['generated_at']),
    ]
    if data.get('security_level'):
        sl = data['security_level']
        zone = sl.get('zone') or {}
        info_rows[5:5] = [
            ('Zone / conduit', zone.get('name', '') or '—'),
            ('Zone kind', zone.get('kind', '') or '—'),
            ('SL verdict', 'Meets SL-T' if sl.get('meets_target') else 'Does not meet SL-T'),
        ]
    _style_sheet(ws, ['Field', 'Value'], info_rows, widths=[26, 90])
    for row in ws.iter_rows(min_row=2, max_col=2):
        if row[0].value == 'Overall compliance %' and isinstance(row[1].value, (int, float)):
            row[1].value = row[1].value / 100
            row[1].number_format = '0.0%'

    # 2. Summary (centralized counts — matches dashboard / API / PDF)
    ws = wb.create_sheet('Summary')
    _style_sheet(ws, ['Metric', 'Value'], [
        ('Total applicable questions', s['total_applicable']),
        ('Fulfilled / Compliant', s['yes']),
        ('Partially fulfilled', s['partially']),
        ('Not fulfilled', s['no']),
        ('Not applicable (N/A)', s['na']),
        ('Not assessed / unanswered', s['unanswered']),
        ('Compliance %',
         s['compliance_pct'] if s['compliance_pct'] is not None else 'N/A'),
        ('Progress %', s['progress_pct']),
    ], widths=[30, 90])
    for row in ws.iter_rows(min_row=2, max_col=2):
        if row[0].value in ('Compliance %', 'Progress %') and isinstance(row[1].value, (int, float)):
            row[1].value = row[1].value / 100
            row[1].number_format = '0.0%'

    # 3. Phase Summary
    ws = wb.create_sheet('Phase Summary')
    rows = [[p.get('label', ''), p['counts']['total'], p['counts']['answered'],
             p.get('compliance_pct'), p.get('progress_pct')]
            for p in data['phases']]
    _style_sheet(ws, ['Function Area / Phase', 'Questions', 'Answered',
                      'Compliance %', 'Progress %'], rows,
                 widths=[40, 14, 14, 16, 14])
    _format_pct_column(ws, 4)
    _format_pct_column(ws, 5)

    # 4. Requirements & Questions (BR/RE per question)
    ws = wb.create_sheet('Requirements & Questions')
    rows = [[q['phase'], q['requirement'], q['kind'], q.get('requirement_title', ''),
             q['ref'], q['question'], q['response'],
             STATUS_LABELS.get(q.get('compliance', ''), 'Not Assessed'),
             q['notes'], q['evidence']] for q in data['questions']]
    _style_sheet(ws, ['Function Area / Phase', 'Requirement ID', 'BR/RE',
                      'Requirement Title', 'Question Ref', 'Question',
                      'Response', 'Compliance Status', 'Notes / Findings',
                      'Evidence'], rows,
                 widths=[28, 16, 10, 40, 12, 55, 20, 20, 45, 40])

    # 5. Evidence
    ws = wb.create_sheet('Evidence')
    rows = [[e['name'], e['mime_type'] or '—', e.get('evidence_kind') or '—',
             '; '.join(e['all_questions']) or '—',
             e['version'], e['uploaded_by'] or '—', e['uploaded_at'] or '—']
            for e in data['evidence']]
    _style_sheet(ws, ['Evidence Name', 'Type', 'Evidence Kind', 'Associated Questions',
                      'Version', 'Uploaded By', 'Upload Date'], rows,
                 widths=[45, 25, 16, 35, 10, 20, 22])

    # 6. Evidence Mapping — only when mappings exist
    if data['mappings']:
        ws = wb.create_sheet('Evidence Mapping')
        rows = [[m['evidence_name'], m['version'], m['question_key'], m['question_ref'],
                 m['question_title'], m['notes'] or '—', m['mapped_by'] or '—',
                 m['mapped_at'] or '—']
                for m in data['mappings']]
        _style_sheet(ws, ['Evidence', 'Version', 'Question ID', 'Ref', 'Question',
                          'Mapping notes', 'Mapped by', 'Mapped at'], rows,
                     widths=[40, 10, 14, 12, 50, 40, 18, 22])

    # 7. Maturity — only when ML is enabled for the standard.
    if data.get('maturity'):
        ws = wb.create_sheet('Maturity')
        rows = []
        for r in data.get('maturity_rows', []):
            ml = r['ml']
            rows.append([
                r['phase'], r['requirement'],
                'N/A' if r['not_applicable'] else (ml if ml is not None else '—'),
                r['target'] if r['target'] is not None else '—',
                r['gap'] if r['gap'] is not None else '—',
                'Yes' if r['meets_target'] else ('N/A' if r['not_applicable'] else 'No'),
                r['suggested_ml'] if r['suggested_ml'] is not None else '—',
                r['evidence_kinds'], r['gate_missing'] or '—',
            ])
        _style_sheet(ws, ['Phase', 'Requirement', 'ML achieved', 'ML target',
                          'Gap', 'Meets target', 'Suggested ML',
                          'Evidence kinds present', 'Gate missing'], rows,
                     widths=[28, 22, 14, 12, 10, 14, 14, 30, 30])
        # Method note as a trailing merged row.
        ws.append([])
        ws.append([ML_METHOD_NOTE])

    # 8. Security Level — only when SL applies (sl_enabled + zone bound).
    # The zone + verdict headline lives in the Audit Information sheet;
    # this sheet holds the per-FR vectors, gaps and blocking requirements.
    if data.get('security_level'):
        sl = data['security_level']
        zone = sl.get('zone') or {}
        ws = wb.create_sheet('Security Level')
        vec_rows = []
        for r in data.get('sl_rows', []):
            vec_rows.append([
                r['fr'], r['name'],
                _sl_cell(r['sl_t']), _sl_cell(r['sl_c']), _sl_cell(r['sl_a']),
                _sl_cell(r['gap']), r['blocking'] or '—',
            ])
        _style_sheet(ws, ['FR', 'Foundational Requirement', 'SL-T', 'SL-C',
                          'SL-A', 'Gap (SL-T − SL-A)',
                          f'Blocking requirements (zone: {zone.get("name", "") or "—"})'],
                     vec_rows, widths=[12, 46, 10, 10, 10, 14, 44])
        verdict = 'Meets SL-T' if sl.get('meets_target') else 'Does not meet SL-T'
        ws.append([])
        ws.append([f'Zone/conduit: {zone.get("name", "") or "—"} '
                   f'({zone.get("kind", "") or "—"}) — verdict: {verdict}.'])
        ws.append([SL_METHOD_NOTE])
        if sl.get('warnings'):
            for w in sl['warnings']:
                ws.append([str(w)])

    # Findings & remediation (always present — shows recorded findings, severity
    # and the remediation tracker; empty sheets state that nothing is recorded).
    ws = wb.create_sheet('Findings')
    _style_sheet(ws, ['ID', 'Severity', 'Status', 'Requirement', 'Finding', 'Observation',
                      'Comment', 'Recommendation', 'N/A justification', 'Actions', 'Open actions',
                      'Raised by', 'Raised on'],
                 [[f['id'], f['severity'], f['status'], f['requirement'], f['title'],
                   f['observation'], f['comment'], f['recommendation'], f['justification'],
                   f['actions'], f['open_actions'], f['created_by'], f['created_at']]
                  for f in data.get('finding_records', [])] or [['—'] + [''] * 12],
                 widths=[8, 12, 16, 22, 40, 40, 30, 40, 30, 9, 12, 14, 12])
    ws = wb.create_sheet('Remediation')
    _style_sheet(ws, ['Finding', 'Severity', 'Action', 'Owner', 'Due date', 'Status',
                      'Overdue', 'Closed on', 'Closure note'],
                 [[r['finding'], r['severity'], r['action'], r['owner'], r['due_date'], r['status'],
                   'YES' if r['overdue'] else '', r['closed_at'], r['closure_note']]
                  for r in data.get('remediation_rows', [])] or [['—'] + [''] * 8],
                 widths=[40, 12, 40, 18, 12, 14, 9, 12, 40])

    import io as _io
    buffer = _io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


# ─────────────────────────────────────────────────────────────────────────────
#  Audit Summary view — exact backend mirror of the frontend Audit Summary
#  page (frontend/src/utils/scoring.js :: computeAuditSummary).
#
#  The exported PDF renders THIS payload section-for-section in the same
#  order as the Summary screen, so the PDF and the screen can never disagree:
#  same weighted-score maths, same compliance denominator, same rating bands.
# ─────────────────────────────────────────────────────────────────────────────

_SUMMARY_SCORE = {'yes': 1.0, 'partially': 0.5, 'no': 0.0, 'na': None}
_SUMMARY_LABEL = {1.0: 'Compliant', 0.5: 'Partially Compliant',
                  0.0: 'Non-Compliant', None: 'Not Applicable'}
_SUMMARY_STATUS = {1.0: 'compliant', 0.5: 'partial',
                   0.0: 'noncompliant', None: 'notApplicable'}
_SUMMARY_COLOR = {'compliant': '#10B981', 'partial': '#F59E0B',
                  'noncompliant': '#EF4444', 'notApplicable': '#6B7280',
                  'notAnswered': '#CBD5E1'}

_RATING_BANDS = [(90, 'Excellent', '#10B981'),
                 (75, 'Good', '#3B82F6'),
                 (60, 'Moderate', '#F59E0B'),
                 (40, 'Needs Improvement', '#F97316')]


def _rating_for(score_pct):
    for threshold, label, color in _RATING_BANDS:
        if score_pct >= threshold:
            return {'label': label, 'color': color}
    return {'label': 'Critical', 'color': '#EF4444'}


def _empty_summary_stats():
    return {'compliant': 0, 'partial': 0, 'noncompliant': 0,
            'notApplicable': 0, 'notAnswered': 0}


def _summary_compliance_pct(stats, achieved=0.0, possible=0.0):
    """Partial-credit compliance: unanswered counts as 0, N/A excluded."""
    if possible <= 0:
        return None
    return round(achieved / possible * 1000) / 10


def build_summary_view(checklist):
    """Replicate frontend computeAuditSummary(subtype, responses).

    Weightage comes from the same template questions the subtype API
    serves the frontend, so every number below equals the Summary screen.
    """
    import math

    from .assessment import normalize_compliance

    responses = checklist.responses or {}
    subtype = checklist.subtype_obj
    totals = _empty_summary_stats()
    achieved = possible = 0.0
    total_questions = 0
    phases_out, questions_out = [], []

    if subtype is not None:
        for phase in subtype.phases.prefetch_related('questions').all():
            p_stats = _empty_summary_stats()
            p_achieved = p_possible = 0.0
            p_questions = list(phase.questions.all())
            for q in p_questions:
                qid = str(q.id)
                raw = responses.get(f'{qid}_compliance', responses.get(qid, '')) or ''
                norm = normalize_compliance(raw)
                if norm == 'na':
                    status, value = 'notApplicable', None
                elif norm == 'yes':
                    status, value = 'compliant', 1.0
                elif norm == 'partially':
                    status, value = 'partial', 0.5
                elif norm == 'no':
                    status, value = 'noncompliant', 0.0
                else:
                    # Unanswered — or an unknown answer string, which the
                    # frontend likewise excludes from scoring.
                    status, value = 'notAnswered', 'unanswered'
                w = float(getattr(q, 'weightage', 1.0) or 0.0)
                if not math.isfinite(w):
                    w = 1.0
                obs = responses.get(f'{qid}_obs') or ''
                txt = responses.get(f'{qid}_text') or ''

                p_stats[status] += 1
                totals[status] += 1
                total_questions += 1

                contribution = 0.0
                if value is not None and value != 'unanswered':
                    # Answered (N/A excluded above via value None): full/partial credit.
                    contribution = w * value
                    achieved += contribution
                    possible += w
                    p_achieved += contribution
                    p_possible += w
                elif value == 'unanswered':
                    # Unanswered counts as 0: keeps its weight in the denominator.
                    possible += w
                    p_possible += w

                questions_out.append({
                    'phase_id': phase.id, 'phase_label': phase.label or '',
                    'id': q.id, 'ref': q.ref or '', 'title': q.title or '',
                    'text': q.text or '', 'weightage': w,
                    'compliance_raw': raw,
                    'compliance_label': _SUMMARY_LABEL.get(value, 'Not Answered'),
                    'status': status,
                    'score_contribution': contribution,
                    'max_contribution': w,
                    'observations': obs, 'response_text': txt,
                })

            p_score = (p_achieved / p_possible * 100) if p_possible > 0 else 0.0
            phases_out.append({
                'id': phase.id, 'label': phase.label or '',
                'total': len(p_questions), 'stats': p_stats,
                'achieved': p_achieved, 'possible': p_possible,
                'score_pct': p_score,
                'compliance_pct': _summary_compliance_pct(p_stats, p_achieved, p_possible),
                'rating': _rating_for(p_score),
            })

    score_pct = (achieved / possible * 100) if possible > 0 else 0.0
    return {
        'total_phases': len(phases_out),
        'total_questions': total_questions,
        'stats': totals,
        'achieved': achieved, 'possible': possible,
        'score_pct': score_pct,
        'compliance_pct': _summary_compliance_pct(totals, achieved, possible),
        'rating': _rating_for(score_pct),
        'phases': phases_out,
        'questions': questions_out,
    }


# ─────────────────────────────────────────────────────────────────────────────
#  PDF renderer (reportlab) — mirrors the Audit Summary screen
# ─────────────────────────────────────────────────────────────────────────────

def _pdf_header_footer(canvas, doc, audit):
    canvas.saveState()
    title = audit['title'] or 'Audit report'
    if doc.page > 1:
        canvas.setFont('Helvetica', 7.5)
        canvas.setFillColorRGB(0.55, 0.6, 0.68)
        canvas.drawString(doc.leftMargin, doc.pagesize[1] - 28, title[:95])
    canvas.setFont('Helvetica', 7.5)
    canvas.setFillColorRGB(0.55, 0.6, 0.68)
    canvas.drawCentredString(
        doc.pagesize[0] / 2, 22,
        f"{title[:60]} · {audit['date']} · Page {doc.page}")
    canvas.restoreState()


def render_pdf(data):
    """Render the Audit Summary screen as PDF bytes (reportlab platypus).

    Sections and numbers mirror the frontend Audit Summary page backed by
    build_summary_view — the PDF *is* the summary, not a separate report.
    """
    import io as _io

    from reportlab.graphics.charts.piecharts import Pie
    from reportlab.graphics.shapes import Drawing
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (Paragraph, SimpleDocTemplate, Spacer,
                                    Table, TableStyle)
    from xml.sax.saxutils import escape as _escape

    a = data['audit']
    # Screen-identical summary (same numbers as the Audit Summary page).
    summary = data['screen_summary']
    stats = summary['stats']

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle('Cover', parent=styles['Title'], fontSize=20,
                                 leading=24, textColor=colors.HexColor('#0F172A'))
    h1 = ParagraphStyle('H1', parent=styles['Heading1'], fontSize=13, leading=16,
                        textColor=colors.HexColor('#1F3B57'), spaceBefore=14,
                        spaceAfter=8, keepWithNext=True)
    h2 = ParagraphStyle('H2', parent=styles['Heading2'], fontSize=10.5, leading=14,
                        textColor=colors.HexColor('#1F3B57'), spaceBefore=10,
                        spaceAfter=6, keepWithNext=True)
    body = ParagraphStyle('Body', parent=styles['Normal'], fontSize=9, leading=12.5)
    small = ParagraphStyle('Small', parent=styles['Normal'], fontSize=8.2, leading=11)
    cell = ParagraphStyle('Cell', parent=styles['Normal'], fontSize=8.2, leading=10.5)
    cell_h = ParagraphStyle('CellH', parent=cell, textColor=colors.white,
                            fontName='Helvetica-Bold')
    cell_white = ParagraphStyle('CellW', parent=cell, textColor=colors.white,
                                fontName='Helvetica-Bold')
    # NOTE: numeric 0 must render as "0" — only None/'' become '—'.
    P = lambda text, style=cell: Paragraph(  # noqa: E731
        _escape(str(text)) if text is not None and str(text) != '' else '—', style)
    E = lambda text: _escape(str(text or ''))  # noqa: E731

    header_bg = colors.HexColor('#1F3B57')
    grid = TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), header_bg),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 8.2),
        ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#9AA7BB')),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F2F5FA')]),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
    ])

    def table(headers, rows, widths=None):
        t = Table([[P(h, cell_h) for h in headers]] +
                  [[P(c) for c in row] for row in rows],
                  colWidths=widths, repeatRows=1)
        t.setStyle(grid)
        return t

    def fmt1(v):
        return '—' if v is None else f'{v:.1f}%'

    def rating_box(rating, score_pct):
        color = colors.HexColor(rating['color'])
        t = Table([
            [Paragraph(f"<font size=20><b>{score_pct:.1f}%</b></font>", cell_white)],
            [Paragraph(f"<b>{E(rating['label']).upper()}</b>", cell_white)],
            [Paragraph('Overall Weighted Audit Score', cell_white)],
        ], colWidths=[55 * mm])
        t.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), color),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 4),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
            ('ROUNDEDCORNERS', [6, 6, 6, 6]),
        ]))
        return t

    def distribution_pie():
        order = [('compliant', 'Compliant'), ('partial', 'Partially Compliant'),
                 ('noncompliant', 'Non-Compliant'), ('notApplicable', 'Not Applicable'),
                 ('notAnswered', 'Not Answered')]
        slices = [(label, stats[key], _SUMMARY_COLOR[key])
                  for key, label in order if stats[key] > 0]
        if not slices:
            return Paragraph('No data.', body)
        pie = Pie()
        pie.x, pie.y, pie.width, pie.height = 10, 10, 130, 130
        pie.data = [v for _, v, _ in slices]
        pie.labels = None
        pie.slices.strokeColor = colors.white
        pie.slices.strokeWidth = 1.5
        for i, (_, _, color) in enumerate(slices):
            pie.slices[i].fillColor = colors.HexColor(color)
        legend = [[Paragraph(f"<font color='{c}'>■</font> {E(label)}: <b>{v}</b>", small)]
                  for label, v, c in slices]
        drawing = Drawing(150, 150)
        drawing.add(pie)
        legend_table = Table(legend, colWidths=[110 * mm])
        legend_table.setStyle(TableStyle([
            ('VALIGN', (0, 0), (-1, -1), 'TOP'),
            ('LEFTPADDING', (0, 0), (-1, -1), 2),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
        ]))
        outer = Table([[drawing, legend_table]], colWidths=[60 * mm, 115 * mm])
        outer.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
        return outer

    story = []
    # ── Cover (mirrors the Summary screen header) ──
    story.append(Paragraph('OT SECURITY AUDIT REPORT', ParagraphStyle(
        'Kicker', parent=styles['Normal'], fontSize=10, leading=12,
        textColor=colors.HexColor('#2563EB'))))
    story.append(Paragraph(E(a['title']) or 'Audit', title_style))
    audit_type = a['checklist_type'] or ''
    if a['subtype']:
        audit_type += f" / {a['subtype']}"
    cover_meta = Table([
        [Paragraph('<b>Client / Organization</b><br/>' + (E(a['client']) or '—'), small),
         Paragraph('<b>Audit Date</b><br/>' + (E(a['date']) or '—'), small)],
        [Paragraph('<b>Auditor</b><br/>' + (E(a['auditor']) or '—'), small),
         Paragraph('<b>Audit Type</b><br/>' + (E(audit_type) or '—'), small)],
    ], colWidths=[60 * mm, 55 * mm])
    cover_meta.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
    ]))
    story.append(Table(
        [[cover_meta, rating_box(summary['rating'], summary['score_pct'])]],
        colWidths=[115 * mm, 60 * mm]))
    story.append(Spacer(1, 4 * mm))

    # ── Overall Snapshot (KPI cards → table) ──
    story.append(Paragraph('Overall Snapshot', h1))
    story.append(table(
        ['Phases', 'Questions', 'Compliant', 'Partial', 'Non-Compliant',
         'N/A', 'Compliance', 'Score'],
        [[summary['total_phases'], summary['total_questions'],
          stats['compliant'], stats['partial'], stats['noncompliant'],
          stats['notApplicable'], fmt1(summary['compliance_pct']),
          f"{summary['score_pct']:.1f}%"]]))

    # ── Overall Analytics ──
    story.append(Paragraph('Overall Analytics', h1))
    story.append(Paragraph('Compliance Distribution', h2))
    story.append(distribution_pie())
    story.append(Spacer(1, 3 * mm))
    story.append(Paragraph('Audit Score', h2))
    story.append(Paragraph(
        f"Weighted achieved <b>{summary['achieved']:.2f}</b> / "
        f"<b>{summary['possible']:.2f}</b> max possible — "
        f"<b>{summary['score_pct']:.1f}% ({E(summary['rating']['label'])})</b>.", body))
    story.append(Spacer(1, 2 * mm))
    story.append(table(
        ['Status', 'Questions'],
        [['Compliant', stats['compliant']],
         ['Partially Compliant', stats['partial']],
         ['Non-Compliant', stats['noncompliant']],
         ['Not Applicable', stats['notApplicable']],
         ['Not Answered', stats['notAnswered']]],
        widths=[90 * mm, 85 * mm]))

    # ── Phase-Wise Analysis ──
    story.append(Paragraph('Phase-Wise Analysis', h1))
    story.append(Paragraph('Phase Score Comparison', h2))
    story.append(table(
        ['Phase', 'Score', 'Rating'],
        [[p['label'], f"{p['score_pct']:.1f}%", p['rating']['label']]
         for p in summary['phases']],
        widths=[90 * mm, 40 * mm, 45 * mm]))
    story.append(Spacer(1, 3 * mm))
    story.append(Paragraph('Phase Compliance %', h2))
    story.append(table(
        ['Phase', 'Compliance'],
        [[p['label'], fmt1(p['compliance_pct'])] for p in summary['phases']],
        widths=[90 * mm, 85 * mm]))
    story.append(Spacer(1, 3 * mm))
    story.append(Paragraph('Risk Heatmap by Phase', h2))
    heat_rows, heat_style = [], [('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                                 ('LEFTPADDING', (0, 0), (-1, -1), 8),
                                 ('TOPPADDING', (0, 0), (-1, -1), 6),
                                 ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]
    for i, p in enumerate(summary['phases']):
        heat_rows.append([Paragraph(
            f"<b>{E(p['label'])}</b> — {p['score_pct']:.1f}%", cell_white)])
        heat_style.append(('BACKGROUND', (0, i), (0, i),
                           colors.HexColor(p['rating']['color'])))
        heat_style.append(('TEXTCOLOR', (0, i), (0, i), colors.white))
    if heat_rows:      # an audit with no phases/questions yet has nothing to draw
        heat = Table(heat_rows, colWidths=[175 * mm])
        heat.setStyle(TableStyle(heat_style))
        story.append(heat)
    else:
        story.append(Paragraph('No phases are defined for this audit yet.', cell))
    story.append(Spacer(1, 3 * mm))
    story.append(Paragraph('Phase Compliance Breakdown', h2))
    story.append(table(
        ['Phase', 'Total', 'Compliant', 'Partial', 'Non-Comp', 'N/A',
         'Score', 'Rating'],
        [[p['label'], p['total'], p['stats']['compliant'], p['stats']['partial'],
          p['stats']['noncompliant'], p['stats']['notApplicable'],
          f"{p['score_pct']:.1f}%", p['rating']['label']]
         for p in summary['phases']],
        widths=[52 * mm, 14 * mm, 20 * mm, 16 * mm, 20 * mm, 14 * mm,
                18 * mm, 21 * mm]))

    # ── Critical Findings ──
    critical = [q for q in summary['questions'] if q['status'] == 'noncompliant']
    story.append(Paragraph(f"Critical Findings ({len(critical)})", h1))
    if critical:
        story.append(table(
            ['Ref', 'Finding', 'Phase', 'Weightage', 'Remarks'],
            [[q['ref'] or '—', q['title'], q['phase_label'],
              f"{q['weightage']:.1f}", q['observations'] or '—']
             for q in critical[:20]],
            widths=[16 * mm, 62 * mm, 38 * mm, 20 * mm, 39 * mm]))
    else:
        story.append(Paragraph('No critical findings.', body))

    # ── Risk & Score Insights ──
    story.append(Paragraph('Risk & Score Insights', h1))
    top_risk = sorted(
        (q for q in summary['questions'] if q['status'] in ('noncompliant', 'partial')),
        key=lambda q: q['weightage'], reverse=True)[:8]
    story.append(Paragraph('Highest Risk (high weight × low compliance)', h2))
    if top_risk:
        story.append(table(
            ['Ref', 'Question', 'Weight', 'Status'],
            [[q['ref'] or '—', q['title'], f"{q['weightage']:.1f}",
              q['compliance_label']] for q in top_risk],
            widths=[16 * mm, 95 * mm, 20 * mm, 44 * mm]))
    else:
        story.append(Paragraph('No risks detected.', body))
    lowest = sorted(
        (q for q in summary['questions']
         if isinstance(q['score_contribution'], float) and q['max_contribution'] > 0
         and q['status'] not in ('notApplicable', 'notAnswered')),
        key=lambda q: q['score_contribution'] / max(q['max_contribution'], 1e-9))[:8]
    story.append(Paragraph('Lowest Scoring Questions', h2))
    if lowest:
        story.append(table(
            ['Ref', 'Question', 'Score'],
            [[q['ref'] or '—', q['title'],
              f"{q['score_contribution']:.2f} / {q['max_contribution']:.2f}"]
             for q in lowest],
            widths=[16 * mm, 109 * mm, 50 * mm]))
    else:
        story.append(Paragraph('No data.', body))

    # ── Question-Wise Results ──
    story.append(Paragraph('Question-Wise Results', h1))
    for p in summary['phases']:
        qs = [q for q in summary['questions'] if q['phase_id'] == p['id']]
        story.append(Paragraph(
            f"{E(p['label'])} — {p['score_pct']:.1f}% · {E(p['rating']['label'])}", h2))
        if qs:
            story.append(table(
                ['Ref', 'Question', 'Status', 'Weight', 'Score', 'Remarks'],
                [[q['ref'] or '—', q['title'], q['compliance_label'],
                  f"{q['weightage']:.1f}",
                  f"{q['score_contribution']:.2f} / {q['max_contribution']:.2f}",
                  q['observations'] or '—'] for q in qs],
                widths=[14 * mm, 58 * mm, 30 * mm, 15 * mm, 28 * mm, 30 * mm]))
        else:
            story.append(Paragraph('No questions in this phase.', body))

    # ── Conclusion (same wording as the Summary screen) ──
    story.append(Paragraph('Conclusion', h1))
    story.append(Paragraph(
        f"The audit \"<b>{E(a['title'])}</b>\" achieved an overall weighted "
        f"score of <b>{summary['score_pct']:.1f}%</b>, placing it in the "
        f"<b>{E(summary['rating']['label'])}</b> band.", body))
    story.append(Paragraph(
        f"Out of <b>{summary['total_questions']}</b> questions across "
        f"{summary['total_phases']} phase(s), <b>{stats['compliant']}</b> were "
        f"fully compliant, <b>{stats['partial']}</b> partially compliant, and "
        f"<b>{stats['noncompliant']}</b> non-compliant "
        f"({stats['notApplicable']} marked N/A).", body))
    story.append(Paragraph(
        f"Recommended focus areas: address the {len(critical)} critical "
        f"finding(s) first, then the highest-weight partially-compliant items "
        f"to maximise score uplift.", body))

    # ── Maturity Assessment (Phase 1, only when ML is enabled) ──
    maturity = data.get('maturity')
    if maturity:
        story.append(Paragraph('Maturity Assessment', h1))
        story.append(Paragraph(
            'Method: Maturity Level (ML) measures how well established a process is, '
            'per requirement: ML0 not addressed · ML1 Initial (performed ad hoc, '
            'undocumented) · ML2 Managed (written, approved, issued procedures + '
            'trained personnel) · ML3 Defined/Practiced (documented process actually '
            'practiced, repeatable over time) · ML4 Improving (metrics show '
            'effectiveness/improvement, process improved as a result). Evidence-gated: '
            'ML2 needs procedure evidence, ML3 an operating record, ML4 metrics / '
            'analysis / improvement. N/A requirements are excluded. Headline for '
            '2-4-style standards is the weakest link (lowest ML across applicable '
            'requirements), shown only once every applicable requirement is assessed. '
            'ML never feeds into Compliance %.', small))
        total = maturity.get('total', {})
        if maturity.get('complete') and maturity.get('overall_ml_weakest_link') is not None:
            story.append(Paragraph(
                f"Overall ML (weakest link): <b>ML{maturity['overall_ml_weakest_link']}</b> "
                f"— mean {total.get('mean')} · min {total.get('min')} · "
                f"{total.get('assessed')}/{total.get('applicable')} assessed.", body))
        else:
            story.append(Paragraph(
                f"Maturity incomplete: {total.get('assessed', 0)} of "
                f"{total.get('applicable', 0)} applicable requirements assessed.", body))
        rows = []
        for r in data.get('maturity_rows', []):
            ml = r['ml']
            rows.append([
                r['phase'], r['requirement'],
                'N/A' if r['not_applicable'] else (str(ml) if ml is not None else '—'),
                str(r['target']) if r['target'] is not None else '—',
                str(r['gap']) if r['gap'] is not None else '—',
                r['evidence_kinds'],
            ])
        if rows:
            story.append(table(
                ['Phase', 'Requirement', 'ML', 'Target', 'Gap', 'Evidence'],
                rows, widths=[42 * mm, 30 * mm, 14 * mm, 16 * mm, 14 * mm, 59 * mm]))
        gaps = maturity.get('gaps', []) or []
        below = [g for g in gaps if g.get('gap', 0) < 0]
        if below:
            story.append(Paragraph('Largest gaps (below target)', h2))
            story.append(table(
                ['Requirement', 'Achieved', 'Target', 'Gap'],
                [[g.get('requirement_label', ''), str(g.get('achieved')),
                  str(g.get('target')), str(g.get('gap'))] for g in below[:15]],
                widths=[80 * mm, 30 * mm, 30 * mm, 35 * mm]))

    # ── Security Level (Phase 2, only when SL applies) ──
    sl = data.get('security_level')
    if sl:
        zone = sl.get('zone') or {}
        story.append(Paragraph('Security Level', h1))
        story.append(Paragraph(
            'Method: SL-T (target, from the 3-2 risk assessment), SL-A (achieved, '
            'assessed) and optional SL-C (declared capability) are each a vector of '
            '7 values (0-4), one per Foundational Requirement FR1 IAC, FR2 UC, FR3 '
            'SI, FR4 DC, FR5 RDF, FR6 TRE, FR7 RA, assigned per zone/conduit. SL-A '
            'per FR is the highest level s such that every SR/RE with minimum '
            'applicable SL at or below s is fully met (Yes; Partially/unanswered = '
            'not met; N/A excluded). Gap = SL-T minus SL-A per FR. "Meets SL-T" '
            'only if every FR with a target has gap of 0 or less. The SR/RE to '
            'minimum-SL table comes from the licensed IEC 62443-3-3 / 4-2 '
            'standards via import.', small))
        verdict = 'Meets SL-T' if sl.get('meets_target') else 'Does not meet SL-T'
        story.append(Paragraph(
            f"Zone/conduit: <b>{E(zone.get('name', '')) or '—'}</b> "
            f"({E(zone.get('kind', '')) or '—'}) — verdict: <b>{verdict}</b>. "
            f"Lowest achieved FR (SL-A): "
            f"<b>{sl.get('lowest_fr_sl_a') if sl.get('lowest_fr_sl_a') is not None else '—'}</b> "
            f"(convenience scalar only — never the security level).", body))
        vec = []
        for r in data.get('sl_rows', []):
            vec.append([
                r['fr'], r['name'],
                _sl_cell(r['sl_t']), _sl_cell(r['sl_c']), _sl_cell(r['sl_a']),
                _sl_cell(r['gap']),
                (r['blocking'][:90] + '…') if len(r['blocking']) > 90 else (r['blocking'] or '—'),
            ])
        if vec:
            story.append(table(
                ['FR', 'Foundational Requirement', 'SL-T', 'SL-C', 'SL-A',
                 'Gap', 'Blocking requirements'],
                [[str(c) for c in row] for row in vec],
                widths=[12 * mm, 52 * mm, 12 * mm, 12 * mm, 12 * mm,
                        14 * mm, 61 * mm]))
        if sl.get('warnings'):
            story.append(Paragraph('SL notes', h2))
            for w in sl['warnings'][:10]:
                story.append(Paragraph(f'• {E(w)}', small))

    # ── Findings & remediation ───────────────────────────────────────────────
    fs = data.get('findings_summary') or {}
    story.append(Paragraph('Findings & Remediation', h1))
    sev = fs.get('by_severity', {})
    story.append(Paragraph(
        f"Recorded findings: <b>{fs.get('total', 0)}</b> (open / in remediation: {fs.get('open', 0)}). "
        f"Critical {sev.get('critical', 0)} · High {sev.get('high', 0)} · Medium {sev.get('medium', 0)} · "
        f"Low {sev.get('low', 0)} · Info {sev.get('info', 0)}. "
        f"Remediation actions: {fs.get('actions_total', 0)} "
        f"(open {fs.get('actions_open', 0)}, overdue {fs.get('actions_overdue', 0)}).", body))
    if data.get('finding_records'):
        story.append(Spacer(1, 2 * mm))
        story.append(table(
            ['Severity', 'Status', 'Requirement', 'Finding', 'Recommendation', 'Open actions'],
            [[f['severity'], f['status'], f['requirement'] or '—', f['title'],
              f['recommendation'] or '—', str(f['open_actions'])] for f in data['finding_records']],
            widths=[20 * mm, 24 * mm, 28 * mm, 52 * mm, 40 * mm, 16 * mm]))
    else:
        story.append(Paragraph('No findings have been recorded for this audit.', body))
    if data.get('remediation_rows'):
        story.append(Paragraph('Remediation Tracker', h2))
        story.append(table(
            ['Action', 'Finding', 'Owner', 'Due', 'Status'],
            [[r['action'], r['finding'], r['owner'] or '—',
              r['due_date'] + (' (OVERDUE)' if r['overdue'] else ''), r['status']]
             for r in data['remediation_rows']],
            widths=[48 * mm, 48 * mm, 28 * mm, 28 * mm, 22 * mm]))

    buffer = _io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, title=f"Audit report — {a['title']}",
                            author=a['auditor'] or 'ICAT')
    doc.build(story, onFirstPage=lambda c, d: _pdf_header_footer(c, d, a),
              onLaterPages=lambda c, d: _pdf_header_footer(c, d, a))
    return buffer.getvalue()
