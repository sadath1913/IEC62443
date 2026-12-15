"""
checklist/maturity.py — Phase 1 Maturity Level (ML) pure scoring logic.

No Django imports in the core functions so they are unit-testable without
a database. Django-dependent helpers (building records from ORM objects)
live at the bottom and are thin wrappers over the pure functions.

Method (IEC 62443-2-4 / 2-1:2024 cl. 4.2 / 4-1):
  * ML is scored independently per requirement (BR/RE or SPE requirement).
  * Scale: 0 = not addressed, 1 = Initial, 2 = Managed, 3 = Defined/Practiced,
    4 = Improving. Whole numbers only.
  * Evidence-gated: ML>=2 needs a current `procedure` evidence on any
    question of the requirement, ML>=3 a `record`, ML>=4 a `metric`.
  * N/A is excluded from scores and aggregates (exclusion visible).
  * Aggregation: per phase + total -> mean (1dp), min, counts{0..4},
    assessed/applicable/na, pct_at_or_above_target. Headline for 2-4-style
    standards is weakest-link (lowest ML across applicable requirements),
    shown only once every applicable requirement is assessed.
"""

from __future__ import annotations

ML_MIN = 0
ML_MAX = 4

ML_LABELS = {
    0: 'Not addressed',
    1: 'Initial — performed ad hoc, undocumented',
    2: 'Managed — written, approved, issued procedures + trained personnel',
    3: 'Defined/Practiced — documented process practiced, repeatable over time',
    4: 'Improving — metrics show effectiveness/improvement, process improved',
}

ML_SHORT = {0: 'ML0', 1: 'ML1', 2: 'ML2', 3: 'ML3', 4: 'ML4'}

# Highest ML each evidence kind unlocks.
EVIDENCE_KIND_CAPS = {'procedure': 2, 'record': 3, 'metric': 4}

# ML level -> required evidence kinds (cumulative).
GATE_REQUIREMENTS = {
    2: ('procedure',),
    3: ('procedure', 'record'),
    4: ('procedure', 'record', 'metric'),
}


def evidence_gate(ml, kinds_present):
    """Check the evidence gate for a claimed ML.

    Args:
        ml: claimed level (0..4, or None).
        kinds_present: iterable of evidence kinds present
            ('procedure' / 'record' / 'metric', ''/others ignored).

    Returns:
        (ok, missing): ok True when the gate passes; missing lists the
        required kinds (human labels) not present.
    """
    if ml is None or ml <= 1:
        return True, []
    kinds = {str(k or '').strip().lower() for k in (kinds_present or [])}
    required = GATE_REQUIREMENTS.get(int(ml), ())
    labels = {'procedure': 'Procedure / policy / training',
              'record': 'Operating record',
              'metric': 'Metric / analysis / improvement'}
    missing = [labels[k] for k in required if k not in kinds]
    return (len(missing) == 0), missing


def highest_gate_satisfied(kinds_present):
    """Highest ML whose evidence gate is fully satisfied (1..4)."""
    kinds = {str(k or '').strip().lower() for k in (kinds_present or [])}
    level = 1
    for ml in (2, 3, 4):
        required = GATE_REQUIREMENTS.get(ml, ())
        if all(k in kinds for k in required):
            level = ml
        else:
            break
    return level


def suggest_ml(compliance_states, kinds_present):
    """Suggested ML (display only, never written silently).

    0 if all questions No/unanswered (or no questions); 1 if any
    Yes/Partially; otherwise capped by the highest gate satisfied.
    """
    states = [str(s or '').strip().lower() for s in (compliance_states or [])]
    if not states:
        return 0
    positive = any(s in ('yes', 'partially', 'partial') for s in states)
    if not positive:
        return 0
    return highest_gate_satisfied(kinds_present)


def _resolve_target(record_target, default_target):
    if record_target is not None:
        return record_target
    return default_target


def aggregate(records, default_target=None):
    """Aggregate per-requirement ML records.

    Args:
        records: list of dicts with keys:
            requirement_id, requirement_label/code, phase_id, phase_label,
            ml_achieved (0..4 or None), ml_target (1..4 or None),
            not_applicable (bool), compliance_states (list of
            yes/partially/no/na/None), kinds_present (list of evidence
            kinds), rationale/override_reason (optional, for warnings).
        default_target: audit-wide default target (1..4 or None).

    Returns dict with per-phase + total aggregates, weakest-link headline,
    gaps[] and warnings[].
    """
    phases = {}
    order = []

    def _phase(pid, plabel):
        if pid not in phases:
            phases[pid] = {'phase_id': pid, 'phase_label': plabel or '',
                           'levels': [], 'assessed': 0, 'applicable': 0,
                           'na': 0, 'at_or_above': 0, 'with_target': 0}
            order.append(pid)
        return phases[pid]

    requirements_out = []
    gaps = []
    warnings = []
    total_levels = []
    total_assessed = 0
    total_applicable = 0
    total_na = 0
    total_at_or_above = 0
    total_with_target = 0
    counts = {0: 0, 1: 0, 2: 0, 3: 0, 4: 0}
    out_of_scope = 0  # legacy standalone-question buckets skipped by caller

    for r in records or []:
        pid = r.get('phase_id')
        plabel = r.get('phase_label', '')
        na = bool(r.get('not_applicable'))
        achieved = r.get('ml_achieved')
        target = _resolve_target(r.get('ml_target'), default_target)
        entry = {
            'requirement_id': r.get('requirement_id'),
            'requirement_label': r.get('requirement_label', ''),
            'phase_id': pid, 'phase_label': plabel,
            'ml_achieved': achieved,
            'ml_target': target,
            'not_applicable': na,
            'kinds_present': sorted({str(k) for k in (r.get('kinds_present') or []) if k}),
            'suggested_ml': suggest_ml(r.get('compliance_states'), r.get('kinds_present')),
        }
        ok, missing = evidence_gate(achieved if achieved is not None else 0,
                                    r.get('kinds_present'))
        entry['gate_ok'] = ok if achieved not in (None,) and not na else True
        entry['gate_missing'] = [] if (achieved in (None,) or na) else missing
        # gap
        if na:
            entry['gap'] = None
        elif achieved is None or target is None:
            entry['gap'] = None
        else:
            entry['gap'] = int(achieved) - int(target)
        entry['meets_target'] = (entry['gap'] is not None and entry['gap'] >= 0)
        requirements_out.append(entry)

        agg = _phase(pid, plabel)
        if na:
            agg['na'] += 1
            total_na += 1
            continue
        agg['applicable'] += 1
        total_applicable += 1
        if achieved is None:
            continue
        try:
            lv = int(achieved)
        except (TypeError, ValueError):
            continue
        if lv < ML_MIN or lv > ML_MAX:
            continue
        agg['levels'].append(lv)
        agg['assessed'] += 1
        total_levels.append(lv)
        total_assessed += 1
        counts[lv] = counts.get(lv, 0) + 1
        if target is not None:
            agg['with_target'] += 1
            total_with_target += 1
            if lv >= int(target):
                agg['at_or_above'] += 1
                total_at_or_above += 1
            gaps.append({'requirement_id': entry['requirement_id'],
                         'requirement_label': entry['requirement_label'],
                         'phase_label': plabel,
                         'achieved': lv, 'target': int(target),
                         'gap': lv - int(target)})

        # Warnings (non-blocking)
        states = [str(s or '').lower() for s in (r.get('compliance_states') or [])]
        if lv >= 2 and any(s in ('no',) for s in states):
            warnings.append({'requirement_id': entry['requirement_id'],
                             'code': 'ml_no_answers',
                             'message': f"{entry['requirement_label'] or 'Requirement'}: "
                                        f"ML{lv} set while a question under it is No."})
        if lv is not None and lv >= 2 and not ok and r.get('override_reason'):
            warnings.append({'requirement_id': entry['requirement_id'],
                             'code': 'ml_gate_overridden',
                             'message': f"{entry['requirement_label'] or 'Requirement'}: "
                                        f"ML{lv} set with missing evidence "
                                        f"({', '.join(missing)}) — gate overridden."})
        if lv is not None and target is None:
            warnings.append({'requirement_id': entry['requirement_id'],
                             'code': 'ml_target_missing',
                             'message': f"{entry['requirement_label'] or 'Requirement'}: "
                                        f"no ML target set."})

    def _summ(levels, assessed, applicable, na_c, at_above, with_t):
        if levels:
            mean = round(sum(levels) / len(levels), 1)
            lo = min(levels)
            dist = {str(i): 0 for i in range(5)}
            for lv in levels:
                dist[str(lv)] += 1
        else:
            mean, lo, dist = None, None, {str(i): 0 for i in range(5)}
        pct = (round(100 * at_above / with_t, 1) if with_t else None)
        return {'mean': mean, 'min': lo, 'counts': dist,
                'assessed': assessed, 'applicable': applicable, 'na': na_c,
                'pct_at_or_above_target': pct}

    per_phase = []
    for pid in order:
        a = phases[pid]
        s = _summ(a['levels'], a['assessed'], a['applicable'], a['na'],
                  a['at_or_above'], a['with_target'])
        per_phase.append({'phase_id': pid, 'phase_label': a['phase_label'], **s})

    total = _summ(total_levels, total_assessed, total_applicable, total_na,
                  total_at_or_above, total_with_target)
    total['counts'] = {str(k): counts.get(k, 0) for k in range(5)}

    gaps.sort(key=lambda g: (g['gap'], g['requirement_label'] or ''))

    complete = (total_applicable > 0 and total_assessed >= total_applicable)
    overall = min(total_levels) if (complete and total_levels) else None

    return {
        'enabled': True,
        'default_target': default_target,
        'requirements': requirements_out,
        'per_phase': per_phase,
        'total': total,
        'overall_ml_weakest_link': overall,
        'complete': complete,
        'gaps': gaps,
        'warnings': warnings,
        'out_of_scope': out_of_scope,
    }


def empty_result(default_target=None):
    """Result shape when ML is enabled but no requirements are in scope."""
    return {
        'enabled': True,
        'default_target': default_target,
        'requirements': [],
        'per_phase': [],
        'total': {'mean': None, 'min': None,
                  'counts': {str(i): 0 for i in range(5)},
                  'assessed': 0, 'applicable': 0, 'na': 0,
                  'pct_at_or_above_target': None},
        'overall_ml_weakest_link': None,
        'complete': False,
        'gaps': [],
        'warnings': [],
        'out_of_scope': 0,
    }
