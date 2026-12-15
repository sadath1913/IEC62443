/** Renders the REAL audit page with mocked API data: no points anywhere, and each maturity assessor set directly after its question. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import api from '../api/axios';

global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('../api/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() }, apiErrMsg: e => String(e) }));
jest.mock('../components/Navbar', () => () => null);
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, username: 'aud' }, role: 'auditor', isAdmin: false, isAuditor: true, isViewer: false, canEdit: () => true, canCreate: true }) }));
jest.mock('../context/ThemeContext', () => ({ useTheme: () => ({ dark: false, toggle: () => {} }) }));
jest.mock('jspdf', () => ({ __esModule: true, default: function JsPdf() {} }), { virtual: true });
const Questions = require('./Questions').default;

const OPTS = [
  { label: 'Yes', value: 'yes', _for: 'compliance', score: 5, cls: 'cp-yes' },
  { label: 'Partially', value: 'partially', _for: 'compliance', score: 2.5, cls: 'cp-partial' },
  { label: 'No', value: 'no', _for: 'compliance', score: 0, cls: 'cp-no' },
];
const mkq = (id, ref, requirement) => ({ id, ref, title: `Question ${ref}`, text: `Text ${ref}`, field_types: ['compliance'], options: OPTS, max_score: 5, requirement, is_active: true });
const R10 = { id: 10, label: 'BR 10', code: 'SP.01.01', title: 'Roles', kind: 'br', questions: [{ id: 41 }] };
const R20 = { id: 20, label: 'BR 20', code: 'SP.01.02', title: 'Training', kind: 'br', questions: [{ id: 42 }, { id: 43 }] };
const subtype = { id: 9, label: 'Bank', phases: [{ id: 1, label: 'Function A', order: 0,
  questions: [mkq(41, 'A.1', 10), mkq(42, 'A.2', 20), mkq(43, 'A.3', 20), mkq(44, 'A.4', null)],
  requirements: [R10, R20] }] };
const checklist = { id: 5, title: 'Audit five', client: 'Acme', subtype_obj: 9, author: 1, my_access: 'edit', is_complete: false, is_archived: false,
  features: { ml_enabled: true, evidence_upload: true }, responses: { '41_compliance': 'yes', '42_compliance': 'partially' } };
const maturity = { default_target: null, requirements: [{ requirement_id: 10, ml_achieved: 2, ml_target: 3, kinds_present: ['procedure'], gate_missing: [], rationale: 'approved procedure' }] };
const assessment = { totals: { compliance_pct: 62.5, achieved: 7.5, possible: 12, progress_pct: 50, counts: { yes: 1, partially: 1, no: 0, na: 0, unanswered: 2 } }, phases: [] };

let host, root;
beforeEach(() => {
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  api.get.mockImplementation(url => {
    if (url === '/checklists/5/') return Promise.resolve({ data: checklist });
    if (url === '/subtypes/9/') return Promise.resolve({ data: subtype });
    if (url.endsWith('/maturity/')) return Promise.resolve({ data: maturity });
    if (url.endsWith('/assessment/')) return Promise.resolve({ data: assessment });
    return Promise.resolve({ data: [] });
  });
});
afterEach(() => { act(() => root.unmount()); host.remove(); jest.clearAllMocks(); });

test('audit page: no points shown; assessor sets directly after their questions; controls still work', async () => {
  await act(async () => { root.render(<MemoryRouter initialEntries={['/questions/5']}><Routes><Route path="/questions/:id" element={<Questions />} /></Routes></MemoryRouter>); });
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });

  const text = host.textContent;
  expect(text).toContain('Question A.1');
  expect(text).not.toMatch(/\bpts\b/i);
  expect(text).not.toMatch(/\bScore\b/);
  expect(text).not.toMatch(/\d+\s*\/\s*\d+\s*pts/);
  expect(text).not.toMatch(/phase score/i);

  // document order of question cards and assessor sets
  const nodes = [...host.querySelectorAll('[id^="q-"], [data-testid="assessor-set"]')];
  const order = nodes.map(n => (n.id ? n.id : `ML${n.getAttribute('data-requirement-id')}`));
  expect(order).toEqual(['q-41', 'ML10', 'q-42', 'q-43', 'ML20', 'q-44']);

  // saved maturity selection is shown in the right place (requirement 10 → ML2 pressed), requirement 20 has none
  const ml10 = host.querySelector('[data-requirement-id="10"]');
  const ml20 = host.querySelector('[data-requirement-id="20"]');
  expect(ml10.querySelector('button[aria-pressed="true"]').textContent.trim()).toBe('2');
  expect(ml20.querySelector('button[aria-pressed="true"]')).toBeNull();
  expect(ml20.textContent).toContain('based on the 2 questions above');
  expect(ml10.textContent).toContain('based on the question above');

  // answer controls still present and the saved answer still selected
  expect(host.querySelectorAll('#q-41 input[type="radio"]').length).toBeGreaterThanOrEqual(3);
  expect(host.querySelector('#q-41 input[value="yes"]').checked).toBe(true);
});
