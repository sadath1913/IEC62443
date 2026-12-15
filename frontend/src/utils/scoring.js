/**
 * scoring.js — Audit scoring engine (ML/SL retired).
 *
 * Compliance value mapping:
 *   compliant         → 1.0   (Yes)
 *   partially         → 0.5   (Partial)
 *   non-compliant     → 0.0   (No)
 *   not applicable    → null  (excluded from denominator)
 *
 * Compliance % (single source of truth = backend checklist/assessment.py):
 *   weighted partial credit ÷ applicable weight × 100, where Yes = 1.0,
 *   Partial = 0.5, No = 0.0 and unanswered counts as 0.0 (treated as
 *   non-compliant). N/A is excluded from the denominator entirely;
 *   null only when nothing is applicable (e.g. all N/A).
 */

export const COMPLIANCE_VALUE = {
  yes:            1.0,
  compliant:      1.0,
  partial:        0.5,
  partially:      0.5,
  partiallycompliant: 0.5,
  no:             0.0,
  noncompliant:   0.0,
  'non-compliant':0.0,
  na:             null,
  'n/a':          null,
  notapplicable:  null,
};

export function complianceValue(raw) {
  if (raw == null || raw === '') return undefined;
  const k = String(raw).toLowerCase().replace(/[\s_]+/g, '');
  if (k in COMPLIANCE_VALUE) return COMPLIANCE_VALUE[k];
  return undefined;
}

export function complianceLabel(raw) {
  const v = complianceValue(raw);
  if (v === 1.0) return 'Compliant';
  if (v === 0.5) return 'Partially Compliant';
  if (v === 0.0) return 'Non-Compliant';
  if (v === null) return 'Not Applicable';
  return 'Not Answered';
}

export function complianceColor(raw) {
  const v = complianceValue(raw);
  if (v === 1.0) return '#10B981';
  if (v === 0.5) return '#F59E0B';
  if (v === 0.0) return '#EF4444';
  if (v === null) return '#6B7280';
  return '#9CA3AF';
}

export function ratingFromScore(pct) {
  if (pct >= 90) return { label: 'Excellent',         color: '#10B981' };
  if (pct >= 75) return { label: 'Good',              color: '#3B82F6' };
  if (pct >= 60) return { label: 'Moderate',          color: '#F59E0B' };
  if (pct >= 40) return { label: 'Needs Improvement', color: '#F97316' };
  return            { label: 'Critical',           color: '#EF4444' };
}

/**
 * Compute a full audit summary (unweighted compliance % + weighted score, no ML/SL).
 * Compliance % mirrors the backend: fulfilled ÷ applicable answered,
 * null when nothing is applicable (safe zero handling).
 * @param {Object} subtype  — { phases: [{ id, label, questions:[...] }] }
 * @param {Object} answers  — flat responses dict
 */
export function computeAuditSummary(subtype, answers = {}) {
  const phases = subtype?.phases || [];
  const phaseSummaries = [];
  const questionSummaries = [];

  let totalQuestions = 0;
  const totals = { compliant: 0, partial: 0, noncompliant: 0, notApplicable: 0, notAnswered: 0 };
  let achieved = 0;
  let possible = 0;

  for (const phase of phases) {
    const pQs = phase.questions || [];
    let pAchieved = 0;
    let pPossible = 0;
    const pStats = { compliant: 0, partial: 0, noncompliant: 0, notApplicable: 0, notAnswered: 0 };

    for (const q of pQs) {
      const raw = answers[`${q.id}_compliance`] || answers[q.id] || '';
      const v   = complianceValue(raw);
      const w   = Number.isFinite(q.weightage) ? q.weightage : 1.0;
      const obs = answers[`${q.id}_obs`]  || '';
      const txt = answers[`${q.id}_text`] || '';

      let status = 'notAnswered';
      if (v === 1.0) status = 'compliant';
      else if (v === 0.5) status = 'partial';
      else if (v === 0.0) status = 'noncompliant';
      else if (v === null) status = 'notApplicable';

      pStats[status]++;
      totals[status]++;
      totalQuestions++;

      let contribution = 0;
      if (v === null) {
        // N/A — excluded from scoring entirely.
      } else if (v === undefined) {
        // Unanswered counts as 0: keeps its weight in the denominator.
        possible += w; pPossible += w;
      } else {
        contribution = w * v;
        achieved += contribution; possible += w;
        pAchieved += contribution; pPossible += w;
      }

      questionSummaries.push({
        phaseId: phase.id,
        phaseLabel: phase.label,
        id: q.id,
        ref: q.ref,
        title: q.title,
        text: q.text,
        weightage: w,
        complianceRaw: raw,
        complianceLabel: complianceLabel(raw),
        complianceValue: v,
        status,
        scoreContribution: contribution,
        maxContribution: w,
        observations: obs,
        responseText: txt,
      });
    }

    const pPct = pPossible > 0 ? (pAchieved / pPossible) * 100 : 0;
    // Compliance % = weighted partial credit ÷ applicable weight
    // (unanswered counts as 0, N/A excluded).
    const pCompliancePct = pPossible > 0
      ? Math.round((pAchieved / pPossible) * 1000) / 10
      : null;

    phaseSummaries.push({
      id: phase.id,
      label: phase.label,
      total: pQs.length,
      stats: pStats,
      achieved: pAchieved,
      possible: pPossible,
      scorePct: pPct,
      compliancePct: pCompliancePct,
      rating: ratingFromScore(pPct),
    });
  }

  const overallPct = possible > 0 ? (achieved / possible) * 100 : 0;
  const compliancePct = possible > 0
    ? Math.round((achieved / possible) * 1000) / 10
    : null;

  return {
    totalPhases: phases.length,
    totalQuestions,
    stats: totals,
    achieved,
    possible,
    scorePct: overallPct,
    compliancePct,
    rating: ratingFromScore(overallPct),
    phases: phaseSummaries,
    questions: questionSummaries,
  };
}

export function fmt(n, d = 1) {
  if (n == null || !Number.isFinite(n)) return '—';
  return n.toFixed(d);
}
