"""
assessment.py — compliance assessment engine.

Active assessment model (Phase 1: ML per-requirement alongside compliance):


    Audit → Function Area/Phase → BR/RE Requirement → Questions
      → Responses → Compliance → Findings/Notes → Evidence

Every question resolves to one of: yes / partially / no / na / unanswered.
Rollups count those states per requirement, per phase and per audit:

  * progress_pct    — answered questions ÷ all questions
  * compliance_pct  — weighted partial-credit score ÷ applicable weight,
    where yes = 1.0, partially = 0.5, no = 0.0 and unanswered counts
    as 0.0 (treated as non-compliant). N/A questions are excluded
    from the denominator entirely. Each question is weighted by its
    weightage (default 1.0). None only when nothing is applicable
    (e.g. every question is N/A).
  * findings        — questions explicitly answered "no" (unanswered
    questions lower the score but are never listed as findings)
"""

YES, PARTIALLY, NO, NA = 'yes', 'partially', 'no', 'na'

_COMPLIANCE_ALIASES = {
    'yes': YES, 'compliant': YES, 'y': YES,
    'partially': PARTIALLY, 'partial': PARTIALLY, 'partiallycompliant': PARTIALLY,
    'no': NO, 'noncompliant': NO, 'non-compliant': NO, 'n': NO,
    'na': NA, 'n/a': NA, 'notapplicable': NA,
}


def normalize_compliance(raw):
    """Map any stored answer onto YES / PARTIALLY / NO / NA (or None)."""
    if raw is None or raw == '':
        return None
    key = str(raw).strip().lower().replace(' ', '').replace('_', '')
    return _COMPLIANCE_ALIASES.get(key)


def compliance_of(responses, question_id):
    key = str(question_id)
    return normalize_compliance(responses.get(f'{key}_compliance', responses.get(key)))


def note_of(responses, question_id):
    """Free-text finding/note for a question (observation or short text)."""
    key = str(question_id)
    for suffix in ('_obs', '_text'):
        val = responses.get(f'{key}{suffix}')
        if val and str(val).strip():
            return str(val).strip()
    return ''


def _has_answer(responses, question_id):
    key = str(question_id)
    return any(responses.get(f'{key}{suf}') not in (None, '')
               for suf in ('_compliance', '_obs', '_text')) or responses.get(key) not in (None, '')


def group_questions(phase, responses=None):
    """Group a summary level's questions into BR/RE requirement buckets.

    Legacy questions that predate the Requirement model (requirement=None)
    each become a standalone bucket, so old checklists keep working.

    Retired questions (QuestionTemplate.is_active=False) are skipped unless
    ``responses`` already holds an answer for them, so history is preserved
    while new audits never see them.
    """
    groups = []
    by_req = {}
    for req in phase.requirements.all():
        bucket = {'key': f'req_{req.id}', 'requirement': req, 'label': req.label,
                  'kind': req.kind, 'title': req.title, 'questions': []}
        by_req[req.id] = bucket
        groups.append(bucket)
    for q in phase.questions.all():
        if (responses is not None and not getattr(q, 'is_active', True)
                and not _has_answer(responses, q.id)):
            continue
        if q.requirement_id and q.requirement_id in by_req:
            by_req[q.requirement_id]['questions'].append(q)
        else:
            groups.append({'key': f'q_{q.id}', 'requirement': None,
                           'kind': None, 'label': q.ref or q.title,
                           'title': q.title, 'questions': [q]})
    return [g for g in groups if g['questions']]


def _evidence_index(files):
    """{question_key: count} over *current* evidence versions.

    A file counts for its primary question AND every extra question it is
    mapped to (EvidenceQuestionMapping).
    """
    index = {}
    for f in files:
        if not f.is_current:
            continue
        keys = {str(f.question_key)} | {
            str(m.question_key) for m in (f.question_mappings.all() if hasattr(f, 'question_mappings') else [])
            if str(m.question_key)
        }
        for k in keys:
            index[k] = index.get(k, 0) + 1
    return index


def _question_weight(question):
    """Weightage for one template question (default 1.0; 0 allowed)."""
    try:
        w = float(getattr(question, 'weightage', 1.0))
    except (TypeError, ValueError):
        return 1.0
    if w != w:  # NaN guard
        return 1.0
    return max(0.0, w)


def _empty_counts():
    return {'total': 0, 'answered': 0, 'unanswered': 0,
            'yes': 0, 'partially': 0, 'no': 0, 'na': 0,
            'achieved': 0.0, 'possible': 0.0}


def _add_counts(into, other):
    for k in into:
        into[k] += other.get(k, 0)
    return into


def _compliance_pct(counts):
    """Compliance % = weighted partial credit ÷ applicable weight × 100.

    yes = 1.0, partially = 0.5, no = 0.0, unanswered = 0.0 (treated
    as non-compliant); N/A questions are excluded from the
    denominator entirely. Returns None only when nothing is
    applicable (e.g. every question is N/A).
    """
    possible = counts.get('possible', 0) or 0
    if not possible:
        return None
    return round(100 * (counts.get('achieved', 0) or 0) / possible, 1)


def _progress_pct(counts):
    if not counts['total']:
        return 0.0
    return round(100 * counts['answered'] / counts['total'], 1)


def assess_checklist(checklist):
    """Full compliance assessment for one audit.

    Shape (shared by the API, PDF/Excel reports and the dashboard):
      { phases: [{id, label, requirements: [{key, label, kind, title,
                   questions: [{id, ref, title, compliance, answered,
                                has_evidence, note}], counts, compliance_pct,
                   progress_pct}], counts, compliance_pct, progress_pct}],
        totals: {counts, compliance_pct, progress_pct},
        distribution: {yes, partially, no, na, unanswered},
        findings: [{phase, requirement, question_id, ref, title, note}],
        evidence: {total, mapped, unmapped, questions_with, questions_without} }
    """
    responses = checklist.responses or {}
    subtype = checklist.subtype_obj
    files = list(checklist.files.prefetch_related('question_mappings').all())
    evidence_index = _evidence_index(files)

    result = {'phases': [], 'totals': _empty_counts(),
              'distribution': {'yes': 0, 'partially': 0, 'no': 0,
                               'na': 0, 'unanswered': 0},
              'findings': [], 'evidence': {}}
    if subtype is None:
        _finish_evidence(result, files, evidence_index, set())
        return result

    all_question_ids = set()
    phases = subtype.phases.prefetch_related('requirements', 'questions').all()
    for phase in phases:
        entry = {'id': phase.id, 'label': phase.label,
                 'requirements': [], 'counts': _empty_counts()}
        for group in group_questions(phase, responses):
            req_entry = {'key': group['key'], 'label': group['label'],
                         'kind': group['kind'], 'title': group['title'],
                         'questions': [], 'counts': _empty_counts()}
            for q in group['questions']:
                qid = str(q.id)
                all_question_ids.add(qid)
                comp = compliance_of(responses, q.id)
                answered = comp is not None
                has_ev = evidence_index.get(qid, 0) > 0
                note = note_of(responses, q.id)
                q_entry = {'id': q.id, 'ref': q.ref or '', 'title': q.title,
                           'compliance': comp, 'answered': answered,
                           'has_evidence': has_ev,
                           'evidence_count': evidence_index.get(qid, 0),
                           'note': note}
                req_entry['questions'].append(q_entry)
                c = req_entry['counts']
                c['total'] += 1
                if comp == NA:
                    c['na'] += 1
                    # N/A is excluded from scoring entirely.
                else:
                    w = _question_weight(q)
                    c['possible'] += w
                    if comp == YES:
                        c['achieved'] += w
                    elif comp == PARTIALLY:
                        c['achieved'] += 0.5 * w
                    # NO and unanswered earn 0 but keep their weight.
                    if answered:
                        c['answered'] += 1
                        c[comp] += 1
                    else:
                        c['unanswered'] += 1
                if comp == NO:
                    result['findings'].append({
                        'phase': phase.label, 'requirement': group['label'],
                        'question_id': q.id, 'ref': q.ref or '',
                        'title': q.title, 'note': note,
                        'has_evidence': has_ev,
                    })
            req_entry['compliance_pct'] = _compliance_pct(req_entry['counts'])
            req_entry['progress_pct'] = _progress_pct(req_entry['counts'])
            entry['requirements'].append(req_entry)
            _add_counts(entry['counts'], req_entry['counts'])
        entry['compliance_pct'] = _compliance_pct(entry['counts'])
        entry['progress_pct'] = _progress_pct(entry['counts'])
        result['phases'].append(entry)
        _add_counts(result['totals'], entry['counts'])

    totals = result['totals']
    result['totals'] = {**totals,
                        'compliance_pct': _compliance_pct(totals),
                        'progress_pct': _progress_pct(totals)}
    result['distribution'] = {
        'yes': totals['yes'], 'partially': totals['partially'],
        'no': totals['no'], 'na': totals['na'],
        'unanswered': totals['unanswered'],
    }
    _finish_evidence(result, files, evidence_index, all_question_ids)
    # Phase 1 (ML): additive top-level key, only when the standard's
    # ml_enabled flag is on. Compliance shape above is untouched.
    try:
        maturity = _build_maturity(checklist, files)
    except Exception:  # noqa: BLE001
        maturity = None
    if maturity is not None:
        result['maturity'] = maturity
    # Phase 2 (SL): additive top-level key, only when the standard's
    # sl_enabled flag is on AND the checklist is bound to a zone.
    try:
        security_level = _build_security_level(checklist)
    except Exception:  # noqa: BLE001
        security_level = None
    if security_level is not None:
        result['security_level'] = security_level
    return result


def _evidence_kind_index(files):
    """{question_key: set(evidence_kind)} over *current* evidence versions.

    Mirrors _evidence_index but collects evidence_kind values (procedure /
    record / metric) instead of counts, counting the primary question_key
    AND every EvidenceQuestionMapping row.
    """
    index = {}
    for f in files:
        if not getattr(f, 'is_current', True):
            continue
        kind = str(getattr(f, 'evidence_kind', '') or '').strip().lower()
        keys = {str(getattr(f, 'question_key', ''))} | {
            str(m.question_key) for m in (f.question_mappings.all() if hasattr(f, 'question_mappings') else [])
            if str(m.question_key)
        }
        for k in keys:
            if not k:
                continue
            index.setdefault(k, set()).add(kind)
    # Drop empty/unspecified kinds.
    return {k: {v for v in kinds if v} for k, kinds in index.items()}


def _build_maturity(checklist, files):
    """Build the Phase 1 ML payload, or None when ML is disabled.

    Additive only: never alters compliance counts. Only requirements backed
    by a Requirement row take part; legacy standalone-question buckets are
    skipped (counted as out-of-scope).
    """
    try:
        features = checklist.features
    except Exception:  # noqa: BLE001
        features = {}
    if not (features or {}).get('ml_enabled'):
        return None
    from .maturity import aggregate, empty_result, suggest_ml, evidence_gate

    subtype = checklist.subtype_obj
    if subtype is None:
        return empty_result(getattr(checklist, 'ml_target_default', None))

    kind_index = _evidence_kind_index(files)
    responses = checklist.responses or {}

    try:
        existing = {m.requirement_id: m for m in checklist.maturity_records.all()}
    except Exception:  # noqa: BLE001
        existing = {}

    records = []
    out_of_scope = 0
    try:
        phases = subtype.phases.prefetch_related('requirements', 'questions').all()
    except Exception:  # noqa: BLE001
        return empty_result(getattr(checklist, 'ml_target_default', None))
    for phase in phases:
        # Map requirement id -> questions for compliance states + evidence.
        req_questions = {}
        for q in phase.questions.all():
            if q.requirement_id:
                req_questions.setdefault(q.requirement_id, []).append(q)
        for req in phase.requirements.all():
            qs = req_questions.get(req.id, [])
            if not qs:
                # Requirement with no questions: still in scope, unassessed
                # unless a maturity record exists.
                pass
            states = [compliance_of(responses, q.id) for q in qs]
            kinds = set()
            for q in qs:
                kinds |= kind_index.get(str(q.id), set())
            m = existing.get(req.id)
            records.append({
                'requirement_id': req.id,
                'requirement_label': req.label,
                'phase_id': phase.id,
                'phase_label': phase.label,
                'ml_achieved': getattr(m, 'ml_achieved', None) if m else None,
                'ml_target': getattr(m, 'ml_target', None) if m else None,
                'not_applicable': bool(getattr(m, 'not_applicable', False)) if m else False,
                'compliance_states': states,
                'kinds_present': sorted(kinds),
                'rationale': getattr(m, 'rationale', '') if m else '',
                'override_reason': getattr(m, 'override_reason', '') if m else '',
                'decision_source': getattr(m, 'decision_source', '') if m else '',
                'client_contact': getattr(m, 'client_contact', '') if m else '',
                'client_input_note': getattr(m, 'client_input_note', '') if m else '',
                'sl_target': getattr(m, 'sl_target', None) if m else None,
            })
        # Count legacy standalone-question buckets as out-of-scope.
        try:
            groups = group_questions(phase, checklist.responses or {})
        except Exception:  # noqa: BLE001
            groups = []
        out_of_scope += sum(1 for g in groups if not g.get('requirement'))

    default_target = getattr(checklist, 'ml_target_default', None)
    result = aggregate(records, default_target=default_target)
    result['out_of_scope'] = out_of_scope
    return result


def _build_security_level(checklist):
    """Build the Phase 2 SL payload, or None when SL is not applicable.

    Applicable only when the standard's sl_enabled flag is on AND the
    checklist is bound to a zone. Only requirements carrying both
    foundational_req and min_sl take part (others are excluded with a
    warning); legacy standalone-question buckets are out of scope.
    """
    try:
        features = checklist.features
    except Exception:  # noqa: BLE001
        features = {}
    if not (features or {}).get('sl_enabled'):
        return None
    from .security_levels import build_result

    zone = getattr(checklist, 'zone', None)
    # zone may be an id when the relation is not prefetched — resolve it.
    zone_id = getattr(checklist, 'zone_id', None)
    if zone is None and zone_id is None:
        return None
    try:
        if zone is None:
            from .models import Zone as _Zone
            zone = _Zone.objects.select_related('company').get(pk=zone_id)
    except Exception:  # noqa: BLE001
        return None

    zone_info = {'id': zone.pk, 'name': zone.name,
                 'kind': zone.kind,
                 'company_id': getattr(zone, 'company_id', None),
                 'company': getattr(getattr(zone, 'company', None), 'name', '') or ''}

    subtype = checklist.subtype_obj
    if subtype is None:
        return build_result(zone_info, getattr(zone, 'sl_t', None),
                            getattr(zone, 'sl_c', None), [])

    responses = checklist.responses or {}
    requirements = []
    try:
        phases = subtype.phases.prefetch_related('requirements', 'questions').all()
    except Exception:  # noqa: BLE001
        return build_result(zone_info, getattr(zone, 'sl_t', None),
                            getattr(zone, 'sl_c', None), [])
    for phase in phases:
        req_by_id = {r.id: r for r in phase.requirements.all()}
        q_by_req = {}
        for q in phase.questions.all():
            if q.requirement_id and q.requirement_id in req_by_id:
                q_by_req.setdefault(q.requirement_id, []).append(q)
        for req_id, req in req_by_id.items():
            for q in q_by_req.get(req_id, []):
                comp = compliance_of(responses, q.id)
                requirements.append({
                    'code': req.label or (q.ref or f'Q{q.id}'),
                    'fr': getattr(req, 'foundational_req', None),
                    'min_sl': getattr(req, 'min_sl', None),
                    # Only a full Yes counts as met; Partially and
                    # unanswered = not met; N/A excluded via na=True.
                    'met': comp == YES,
                    'na': comp == NA,
                })
    return build_result(zone_info, getattr(zone, 'sl_t', None),
                        getattr(zone, 'sl_c', None), requirements)


def _finish_evidence(result, files, evidence_index, all_question_ids):
    current = [f for f in files if f.is_current]
    mapped = sum(1 for f in current
                 if str(f.question_key) or
                 any(str(m.question_key)
                     for m in (f.question_mappings.all() if hasattr(f, 'question_mappings') else [])))
    with_ev = sum(1 for qid in all_question_ids if evidence_index.get(qid, 0) > 0)
    result['evidence'] = {
        'total': len(current),
        'mapped': mapped,
        'unmapped': len(current) - mapped,
        'questions_with': with_ev,
        'questions_without': len(all_question_ids) - with_ev,
    }
