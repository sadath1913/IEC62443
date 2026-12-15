import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';

global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('../api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() }, apiErrMsg: e => String(e) }));
jest.mock('../components/Navbar', () => () => null);
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 }, role: 'auditor', isAdmin: false, canEdit: () => true }) }));
jest.mock('../context/ThemeContext', () => ({ useTheme: () => ({ dark: false, toggle: () => {} }) }));

const { QuestionCard, SHOW_SCORES } = require('./Questions');
const MaturityControl = require('../components/MaturityControl').default;

const OPTIONS = [
  { label: 'Yes', value: 'yes', _for: 'compliance', score: 5, cls: 'cp-yes' },
  { label: 'Partially', value: 'partially', _for: 'compliance', score: 2.5, cls: 'cp-partial' },
  { label: 'No', value: 'no', _for: 'compliance', score: 0, cls: 'cp-no' },
];
const question = { id: 41, ref: 'SP.01.01', title: 'Staffing', text: 'Are roles defined?', field_types: ['compliance'], options: OPTIONS, max_score: 5 };

let host, root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const mount = ui => act(() => { root.render(<MemoryRouter>{ui}</MemoryRouter>); });

describe('audit page shows no points', () => {
  test('scores are switched off for the audit page', () => { expect(SHOW_SCORES).toBe(false); });

  test('a question card never shows points, even when the page passes score values', () => {
    mount(<QuestionCard q={question} phase={{ id: 1 }} subtype={{}} requirement={null} answers={{ '41_compliance': 'yes' }}
      setAns={() => {}} readOnly={false} checklistId={1} allFiles={[]} allQuestions={[question]}
      onFileAdded={() => {}} onFileUpdated={() => {}} onFileRemoved={() => {}} questionScore={5} questionMaxScore={5} />);
    const text = host.textContent;
    expect(text).not.toMatch(/pts/i);
    expect(text).not.toMatch(/\b5\s*\/\s*5\b/);
    expect(text).not.toMatch(/points?\b/i);
    // …but the question and its answer controls are still there and usable
    expect(text).toContain('Staffing');
    ['Yes', 'Partially', 'No'].forEach(l => expect(text).toContain(l));
    expect(host.querySelectorAll('input[type="radio"]').length).toBeGreaterThanOrEqual(3);
  });

  test('answering still calls setAns with the stored key', () => {
    const setAns = jest.fn();
    mount(<QuestionCard q={question} phase={{ id: 1 }} subtype={{}} requirement={null} answers={{}} setAns={setAns}
      readOnly={false} checklistId={1} allFiles={[]} allQuestions={[question]}
      onFileAdded={() => {}} onFileUpdated={() => {}} onFileRemoved={() => {}} questionScore={0} questionMaxScore={5} />);
    const no = [...host.querySelectorAll('input[type="radio"]')].find(i => i.value === 'no');
    act(() => { no.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(setAns).toHaveBeenCalledWith('41_compliance', 'no');
  });
});

describe('MaturityControl keeps saved data when it is moved / data loads late', () => {
  const req = { id: 7, label: 'BR 7', title: 'Patch process' };
  const rec = (ml, rationale) => ({ ml_achieved: ml, ml_target: 3, not_applicable: false, rationale, kinds_present: ['procedure'], gate_missing: [] });

  test('shows the saved level and updates when the record arrives after first render', () => {
    mount(<MaturityControl checklistId={1} requirement={req} record={{ ml_achieved: null, kinds_present: [], gate_missing: [] }} defaultTarget={null} readOnly={false} onSaved={() => {}} />);
    expect(host.querySelector('button[aria-pressed="true"]')).toBeNull();
    mount(<MaturityControl checklistId={1} requirement={req} record={rec(2, 'approved procedure v2')} defaultTarget={null} readOnly={false} onSaved={() => {}} />);
    expect(host.querySelector('button[aria-pressed="true"]').textContent.trim()).toBe('2');
    expect(host.querySelector('textarea[placeholder^="What evidence"]').value).toBe('approved procedure v2');
  });
  test('shows no points either', () => {
    mount(<MaturityControl checklistId={1} requirement={req} record={rec(3, 'x')} defaultTarget={3} readOnly={false} onSaved={() => {}} />);
    expect(host.textContent).not.toMatch(/\bpts\b|points/i);
  });
});
