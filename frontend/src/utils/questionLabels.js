import { PHASES as STATIC_PHASES } from '../data/questionsData';

export const RESPONSE_SUFFIXES = ['_compliance', '_radio', '_checkbox', '_text', '_obs'];

const FIELD_NAMES = {
  _compliance: 'Compliance',
  _radio: 'Response',
  _checkbox: 'Response',
  _text: 'Response',
  _obs: 'Note',
};

/** Split a raw snapshot key into { qid, suffix }. '1049_compliance' -> { qid:'1049', suffix:'_compliance' }. */
export function splitResponseKey(key) {
  const base = String(key ?? '');
  for (const suffix of RESPONSE_SUFFIXES) {
    if (base.endsWith(suffix) && base.length > suffix.length) {
      return { qid: base.slice(0, -suffix.length), suffix };
    }
  }
  return { qid: base, suffix: '' };
}

export function fieldNameForSuffix(suffix) {
  return FIELD_NAMES[suffix] || 'Answer';
}

/** Build a Map<qid, {ref,title}> from subtype detail payload (phases[].questions[]). */
export function buildQuestionMapFromSubtype(subtypeData) {
  const map = new Map();
  for (const p of subtypeData?.phases || []) {
    for (const q of p.questions || []) {
      map.set(String(q.id), { ref: q.ref || '', title: q.title || '' });
    }
  }
  return map;
}

/** Fallback map for legacy audits without subtype_obj (static question ids like q1_1). */
export function buildStaticQuestionMap() {
  const map = new Map();
  for (const p of STATIC_PHASES || []) {
    for (const q of p.questions || []) {
      map.set(String(q.id), { ref: q.ref || '', title: q.title || '' });
    }
  }
  return map;
}

/**
 * Human label for one raw key. Returns { primary, secondary, removed }.
 * primary: 'Q-3.2.1 — Unique accounts' or 'Question 1049 (removed)'.
 * secondary: '1049_compliance · Compliance' (raw key always preserved).
 */
export function formatQuestionKeyLabel(questionMap, rawKey) {
  const { qid, suffix } = splitResponseKey(rawKey);
  const field = fieldNameForSuffix(suffix);
  const found = questionMap?.get(String(qid));
  if (!found) {
    return {
      primary: `Question ${qid} (removed)`,
      secondary: `${rawKey} · ${field}`,
      removed: true,
    };
  }
  const head = [found.ref, found.title].filter(Boolean).join(' — ') || `Question ${qid}`;
  return { primary: head, secondary: `${rawKey} · ${field}`, removed: false };
}

/** Backwards-compatible single-line label (same as Questions page questionLabel). */
export function questionLabel(questionMap, key) {
  const found = questionMap?.get(String(key));
  if (!found) return `Question ${key}`;
  return [found.ref, found.title].filter(Boolean).join(' — ') || `Question ${key}`;
}

/** Diff two response snapshots into human-labelled changes (skips internal _ keys). */
export function diffSnapshots(prev, curr, questionMap) {
  const changes = [];
  const allKeys = new Set([...Object.keys(prev || {}), ...Object.keys(curr || {})]);
  for (const k of allKeys) {
    if (String(k).startsWith('_')) continue;
    const a = JSON.stringify(prev?.[k] ?? '');
    const b = JSON.stringify(curr?.[k] ?? '');
    if (a !== b) {
      changes.push({ key: k, before: prev?.[k] ?? '', after: curr?.[k] ?? '', ...formatQuestionKeyLabel(questionMap, k) });
    }
  }
  return changes;
}
