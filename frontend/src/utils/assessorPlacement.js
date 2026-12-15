/**
 * assessorPlacement.js — decides where each Maturity Level assessor set appears among the questions.
 *
 * Association is by STABLE ids only: a question belongs to a requirement through requirement.questions[].id
 * (reqByQid maps question id → requirement); the assessor set (one per requirement) is placed immediately after the
 * last visible question of that requirement — never by array position or by question text.
 *
 * Returns an ordered list: { type: 'question', question } | { type: 'assessor', requirement, questionCount }
 * Questions without a requirement get no assessor set. Requirements none of whose questions are visible
 * (filtered out) produce no entry — they are shown again when the filter is cleared.
 */
export function placeAssessorSets(visibleQuestions, reqByQid, enabled = true) {
  const lastIdx = {};
  visibleQuestions.forEach((q, i) => {
    const r = reqByQid[String(q.id)];
    if (r) lastIdx[r.id] = i;
  });
  const out = [];
  visibleQuestions.forEach((q, i) => {
    out.push({ type: 'question', question: q });
    const r = reqByQid[String(q.id)];
    if (enabled && r && lastIdx[r.id] === i) {
      out.push({ type: 'assessor', requirement: r, questionCount: (r.questions || []).length });
    }
  });
  return out;
}
