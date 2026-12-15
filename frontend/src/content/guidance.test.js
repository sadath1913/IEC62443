import {
  AUDIT_STEPS, EXAMPLES_DISCLAIMER, FRS, HELP, ML_GATES, ML_LEVELS, ML_NAMES, SL_LEVELS, TOUR_STEPS, WORKED_EXAMPLES,
} from './guidance';

describe('Maturity Level guidance', () => {
  test('covers every level 0-4 with all required fields', () => {
    expect(ML_LEVELS.map(l => l.level)).toEqual([0, 1, 2, 3, 4]);
    ML_LEVELS.forEach(l => {
      expect(l.name.length).toBeGreaterThan(3);
      ['meaning', 'demonstrate', 'example', 'selectWhen', 'blockers'].forEach(k => expect(String(l[k]).length).toBeGreaterThan(10));
      expect(l.evidence.length).toBeGreaterThan(0);
      expect(l.name).toBe(ML_NAMES[String(l.level)]);
    });
  });
  test('evidence the guide asks for matches the evidence gate used by the server', () => {
    [2, 3, 4].forEach(n => {
      const needed = ML_GATES[String(n)];
      expect(ML_LEVELS[n].evidenceKind).toBe(needed[needed.length - 1]);
    });
    expect(ML_LEVELS[0].evidenceKind).toBeNull();
    expect(ML_LEVELS[1].evidenceKind).toBeNull();
  });
});

describe('Security Level guidance', () => {
  test('covers SL0-SL4 and the seven foundational requirements', () => {
    expect(SL_LEVELS.map(l => l.level)).toEqual([0, 1, 2, 3, 4]);
    SL_LEVELS.forEach(l => { expect(l.meaning.length).toBeGreaterThan(10); expect(l.selectWhen.length).toBeGreaterThan(10); expect(l.evidence.length).toBeGreaterThan(0); });
    expect(FRS.map(f => f.code)).toEqual(['FR1', 'FR2', 'FR3', 'FR4', 'FR5', 'FR6', 'FR7']);
  });
});

describe('Audit guide', () => {
  test('has the 10 steps in order, each actionable', () => {
    expect(AUDIT_STEPS.map(s => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    AUDIT_STEPS.forEach(s => { expect(s.details.length).toBeGreaterThanOrEqual(3); expect(s.tip.length).toBeGreaterThan(10); if (s.link) expect(s.link.to.startsWith('/')).toBe(true); });
  });
  test('every "read more" link points at a section that exists on the Guide page', () => {
    const anchors = new Set(['overview', 'steps', 'maturity-levels', 'security-levels', 'compare', 'evidence', 'examples', 'glossary', ...AUDIT_STEPS.map(s => `step-${s.n}`)]);
    Object.values(HELP).forEach(h => { const [path, hash] = h.more.split('#'); expect(path).toBe('/guide'); expect(anchors.has(hash)).toBe(true); });
  });
  test('examples are clearly illustrative and complete', () => {
    expect(EXAMPLES_DISCLAIMER.toLowerCase()).toContain('illustrative');
    expect(WORKED_EXAMPLES.length).toBeGreaterThanOrEqual(3);
    WORKED_EXAMPLES.forEach(e => ['requirement', 'selected', 'why', 'next'].forEach(k => expect(e[k].length).toBeGreaterThan(10)));
  });
  test('walkthrough is short and covers ML and SL', () => {
    expect(TOUR_STEPS.length).toBeLessThanOrEqual(7);
    const all = TOUR_STEPS.map(t => t.title + t.body).join(' ');
    expect(all).toMatch(/Maturity Level/); expect(all).toMatch(/Security Level/);
  });
});
