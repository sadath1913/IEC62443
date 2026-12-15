import { placeAssessorSets } from './assessorPlacement';

const q = (id) => ({ id, title: `Q${id}` });
const req = (id, qids) => ({ id, label: `REQ${id}`, questions: qids.map(q) });
const R1 = req(10, [1]);            // single-question requirement
const R2 = req(20, [2, 3, 4]);      // multi-question requirement
const map = { 1: R1, 2: R2, 3: R2, 4: R2 };
const shape = items => items.map(i => (i.type === 'question' ? `Q${i.question.id}` : `ML(${i.requirement.id})`));

describe('assessor set placement', () => {
  test('each assessor set sits immediately after its own question(s), before the next question', () => {
    expect(shape(placeAssessorSets([q(1), q(2), q(3), q(4)], map))).toEqual(['Q1', 'ML(10)', 'Q2', 'Q3', 'Q4', 'ML(20)']);
  });
  test('questions without a requirement render with no assessor block', () => {
    expect(shape(placeAssessorSets([q(1), q(99), q(2)], map))).toEqual(['Q1', 'ML(10)', 'Q99', 'Q2', 'ML(20)']);
  });
  test('uses ids, not position: a different question order keeps the correct association', () => {
    expect(shape(placeAssessorSets([q(4), q(1), q(2)], map))).toEqual(['Q4', 'Q1', 'ML(10)', 'Q2', 'ML(20)']);
  });
  test('filtering: the assessor follows the last VISIBLE question; hidden requirements produce nothing', () => {
    expect(shape(placeAssessorSets([q(2), q(3)], map))).toEqual(['Q2', 'Q3', 'ML(20)']);
    expect(shape(placeAssessorSets([q(1)], map))).toEqual(['Q1', 'ML(10)']);
  });
  test('maturity disabled: questions only', () => {
    expect(shape(placeAssessorSets([q(1), q(2)], map, false))).toEqual(['Q1', 'Q2']);
  });
  test('reports how many questions the assessor set covers (for the instruction text)', () => {
    const items = placeAssessorSets([q(2), q(3), q(4)], map);
    expect(items[items.length - 1].questionCount).toBe(3);
  });
  test('never shows the same requirement twice', () => {
    const ml = placeAssessorSets([q(1), q(2), q(3), q(4)], map).filter(i => i.type === 'assessor');
    expect(ml.map(i => i.requirement.id)).toEqual([10, 20]);
  });
});
