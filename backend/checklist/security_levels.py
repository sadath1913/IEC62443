"""
checklist/security_levels.py — Phase 2 Security Level (SL) pure logic.

No Django imports in the core functions so they are unit-testable without
a database.

Method (IEC 62443-3-2 SL-T, 3-3 system SL-C, 4-2 component SL-C):
  * SL-T (target, from the 3-2 risk assessment), SL-A (achieved, assessed)
    and optional SL-C (capability declared by vendor/system) are each a
    vector of 7 values (0-4), one per Foundational Requirement FR1-FR7.
  * SL is assigned per zone/conduit, not per audit/site: one SL checklist
    per zone/conduit in an audit group.
  * SL-A per FR: level s is achieved iff EVERY SR/RE in that FR whose
    minimum applicable SL <= s is fully met (Yes; Partially and unanswered
    = not met; N/A excluded). SL-A[FR] = highest s such that levels 1..s
    are all achieved, 0 if level 1 fails, None if the FR has no
    requirements loaded.
  * Gap = SL-T - SL-A per FR (positive = shortfall). "Meets SL-T" only if
    every FR with a target has gap <= 0. A scalar is shown for convenience
    only as "lowest FR (SL-A)" — never as THE security level.
  * Blocking requirements: the unmet SR/REs at the first failed level, so
    the gap is actionable.

The SR/RE -> minimum-SL table comes from the licensed IEC 62443-3-3 / 4-2
tables via template import (FR + Min SL columns). It is NEVER hard-coded
here. RE(n) numbers in 2-4-style banks are NOT an SL mapping — 2-4 gets
ML only.
"""

from __future__ import annotations

FR_IDS = [1, 2, 3, 4, 5, 6, 7]

FR_NAMES = {
    1: 'IAC — Identification and Authentication Control',
    2: 'UC — Use Control',
    3: 'SI — System Integrity',
    4: 'DC — Data Confidentiality',
    5: 'RDF — Restricted Data Flow',
    6: 'TRE — Timely Response to Events',
    7: 'RA — Resource Availability',
}

FR_SHORT = {
    1: 'FR1 IAC',
    2: 'FR2 UC',
    3: 'FR3 SI',
    4: 'FR4 DC',
    5: 'FR5 RDF',
    6: 'FR6 TRE',
    7: 'FR7 RA',
}

NOT_ASSESSED = 'not assessed'


def normalize_vector(raw):
    """Normalize an SL vector to {"FR1": v|None, ...} (values 0..4 or None).

    Accepts keys "FR1".."FR7" (any case), bare "1".."7", or ints 1..7.
    Out-of-range values raise ValueError. Unknown keys are ignored.
    """
    out = {f'FR{i}': None for i in FR_IDS}
    if not raw:
        return out
    items = raw.items() if hasattr(raw, 'items') else []
    for key, value in items:
        fr = _parse_fr_key(key)
        if fr is None:
            continue
        if value in (None, ''):
            continue
        try:
            iv = int(value)
        except (TypeError, ValueError):
            raise ValueError(f'SL value for FR{fr} must be a whole number 0–4.')
        if iv < 0 or iv > 4:
            raise ValueError(f'SL value for FR{fr} must be 0–4.')
        out[f'FR{fr}'] = iv
    return out


def _parse_fr_key(key):
    try:
        s = str(key).strip().upper().replace(' ', '').replace('_', '')
    except Exception:  # noqa: BLE001
        return None
    if s.startswith('FR'):
        s = s[2:]
    if s.isdigit():
        iv = int(s)
        return iv if 1 <= iv <= 7 else None
    return None


def compute_sl_achieved(requirements):
    """Compute SL-A per FR from requirement states.

    Args:
        requirements: list of dicts with keys:
            code (str, e.g. "SR 1.1"), fr (1..7 or None),
            min_sl (1..4 or None), met (bool: fully met, i.e. Yes),
            na (bool: N/A — excluded).

    Returns:
        (sl_a, blocking, warnings) where sl_a is {"FR1": 0..4|None, ...},
        blocking is {"FR1": [codes...], ...} (unmet reqs at first failed
        level, [] when the FR is fully achieved or has no requirements),
        warnings lists human-readable notes (requirements missing min_sl
        or fr, which are excluded).
    """
    sl_a = {}
    blocking = {}
    warnings = []
    by_fr = {i: [] for i in FR_IDS}

    for r in requirements or []:
        code = str(r.get('code') or '').strip() or '(unnamed requirement)'
        if r.get('na'):
            continue
        fr = r.get('fr')
        min_sl = r.get('min_sl')
        try:
            fr = int(fr) if fr is not None else None
        except (TypeError, ValueError):
            fr = None
        try:
            min_sl = int(min_sl) if min_sl is not None else None
        except (TypeError, ValueError):
            min_sl = None
        if fr not in FR_IDS:
            warnings.append(f'{code}: no Foundational Requirement (FR1–FR7) — '
                            f'excluded from SL computation.')
            continue
        if min_sl is None:
            warnings.append(f'{code}: no Min SL — excluded from SL computation '
                            f'(fill it from the licensed standard).')
            continue
        if min_sl < 1 or min_sl > 4:
            warnings.append(f'{code}: Min SL out of range — excluded from SL '
                            f'computation.')
            continue
        by_fr[fr].append({'code': code, 'min_sl': min_sl,
                          'met': bool(r.get('met'))})

    for fr in FR_IDS:
        key = f'FR{fr}'
        reqs = by_fr[fr]
        if not reqs:
            sl_a[key] = None
            blocking[key] = []
            continue
        achieved = 0
        failed_at = None
        # SL-A can never exceed the highest level the loaded requirements define.
        top_level = max(q['min_sl'] for q in reqs)
        for level in range(1, top_level + 1):
            unmet = [q['code'] for q in reqs
                     if q['min_sl'] <= level and not q['met']]
            if unmet:
                failed_at = level
                break
            achieved = level
        sl_a[key] = achieved
        blocking[key] = ([q['code'] for q in reqs
                          if q['min_sl'] <= failed_at and not q['met']]
                         if failed_at is not None else [])
    return sl_a, blocking, warnings


def gap_vector(sl_t, sl_a):
    """Per-FR gap = SL-T − SL-A.

    Gaps are ints where both sides exist, None where no target is set,
    and the string "not assessed" where a target exists but the FR has
    no SL-A (no requirements loaded).
    """
    gaps = {}
    for fr in FR_IDS:
        key = f'FR{fr}'
        t = (sl_t or {}).get(key)
        a = (sl_a or {}).get(key)
        if t is None:
            gaps[key] = None
        elif a is None:
            gaps[key] = NOT_ASSESSED
        else:
            gaps[key] = int(t) - int(a)
    return gaps


def meets_target(gaps):
    """True only if every FR with a numeric gap has gap <= 0.

    FRs without a target are ignored; "not assessed" fails the check.
    """
    any_target = False
    for _fr, g in (gaps or {}).items():
        if g is None:
            continue
        any_target = True
        if g == NOT_ASSESSED:
            return False
        try:
            if int(g) > 0:
                return False
        except (TypeError, ValueError):
            return False
    return any_target


def lowest_fr_sl_a(sl_a):
    """Convenience scalar: lowest achieved FR (None when nothing assessed)."""
    vals = [v for v in (sl_a or {}).values() if v is not None]
    return min(vals) if vals else None


def build_result(zone_info, sl_t_raw, sl_c_raw, requirements):
    """Assemble the full security_level payload for one checklist.

    zone_info: {"id":.., "name":.., "kind":..} (or None).
    """
    sl_t = normalize_vector(sl_t_raw)
    sl_c = normalize_vector(sl_c_raw)
    sl_a, blocking, warnings = compute_sl_achieved(requirements)
    gaps = gap_vector(sl_t, sl_a)
    per_fr = []
    for fr in FR_IDS:
        key = f'FR{fr}'
        per_fr.append({
            'fr': fr,
            'key': key,
            'name': FR_NAMES[fr],
            'short': FR_SHORT[fr],
            'sl_t': sl_t.get(key),
            'sl_c': sl_c.get(key),
            'sl_a': sl_a.get(key),
            'gap': gaps.get(key),
            'blocking': blocking.get(key, []),
        })
    # FRs with a target but no requirements loaded need a visible warning.
    for entry in per_fr:
        if entry['sl_t'] is not None and entry['sl_a'] is None:
            warnings.append(f"{entry['short']}: SL-T set but no assessed "
                            f"requirements loaded — gap not assessed.")
    return {
        'enabled': True,
        'zone': zone_info,
        'sl_t': sl_t,
        'sl_c': sl_c,
        'sl_a': sl_a,
        'gap': gaps,
        'meets_target': meets_target(gaps),
        'lowest_fr_sl_a': lowest_fr_sl_a(sl_a),
        'per_fr': per_fr,
        'warnings': warnings,
    }


def empty_result(zone_info=None, sl_t_raw=None, sl_c_raw=None):
    """Result shape when SL is enabled but no zone/checklist data applies."""
    sl_t = normalize_vector(sl_t_raw)
    sl_c = normalize_vector(sl_c_raw)
    return {
        'enabled': True,
        'zone': zone_info,
        'sl_t': sl_t,
        'sl_c': sl_c,
        'sl_a': {f'FR{i}': None for i in FR_IDS},
        'gap': {f'FR{i}': None for i in FR_IDS},
        'meets_target': False,
        'lowest_fr_sl_a': None,
        'per_fr': [{
            'fr': fr, 'key': f'FR{fr}', 'name': FR_NAMES[fr],
            'short': FR_SHORT[fr], 'sl_t': sl_t.get(f'FR{fr}'),
            'sl_c': sl_c.get(f'FR{fr}'), 'sl_a': None, 'gap': None,
            'blocking': [],
        } for fr in FR_IDS],
        'warnings': [],
    }
