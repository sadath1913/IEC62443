import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import HelpTip from './HelpTip';
import LevelGuideModal from './LevelGuide';
import AuditProgress from './AuditProgress';
import TourHost, { TOUR_EVENT, tourKey } from './TourHost';
import Guide from '../pages/Guide';

global.IS_REACT_ACT_ENVIRONMENT = true;
let mockUser = { id: 7 };
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, role: 'auditor', isAdmin: false, logout: () => {} }) }));
jest.mock('../components/Navbar', () => () => null);
jest.mock('../context/ThemeContext', () => ({ useTheme: () => ({ dark: false, toggle: () => {} }) }));

let host, root;
const mount = (ui, path = '/') => { act(() => { root.render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>); }); };
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); localStorage.clear(); });
afterEach(() => { act(() => root.unmount()); host.remove(); jest.useRealTimers(); });
const click = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const key = (k) => act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });

describe('HelpTip', () => {
  test('toggles with click, exposes aria state, closes on Escape', () => {
    mount(<HelpTip title="Maturity Level (ML)" body="About maturity" more="/guide#maturity-levels" />);
    const btn = host.querySelector('button');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('[data-testid="helptip-panel"]')).toBeNull();
    click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const panel = host.querySelector('[data-testid="helptip-panel"]');
    expect(panel.textContent).toContain('About maturity');
    expect(btn.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.querySelector('a').getAttribute('href')).toBe('/guide#maturity-levels');
    key('Escape');
    expect(host.querySelector('[data-testid="helptip-panel"]')).toBeNull();
  });
  test('has an accessible name', () => {
    mount(<HelpTip title="Evidence type" body="x" />);
    expect(host.querySelector('button').getAttribute('aria-label')).toBe('Help: Evidence type');
  });
});

describe('LevelGuideModal', () => {
  test('shows every ML level with number AND name, switches to SL, closes with Escape', () => {
    const onClose = jest.fn();
    mount(<LevelGuideModal open onClose={onClose} tab="ml" highlight={3} />);
    const dlg = document.querySelector('[role="dialog"]') || host.querySelector('[role="dialog"]');
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    ['ML0', 'ML1', 'ML2', 'ML3', 'ML4', 'Not addressed', 'Initial', 'Managed', 'Defined/Practiced', 'Improving'].forEach(t => expect(dlg.textContent).toContain(t));
    expect(dlg.textContent).toContain('What stops a higher level');            // highlighted ML3 is expanded
    const slTab = [...dlg.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'Security Level');
    click(slTab);
    expect(dlg.textContent).toContain('SL4');
    expect(dlg.querySelectorAll('tbody tr').length).toBe(7);                      // FR1-FR7
    key('Escape');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Guide page', () => {
  test('renders all 10 steps, 3 labelled examples and the ML/SL comparison', () => {
    mount(<Guide />, '/guide');
    expect(host.querySelectorAll('[data-testid="guide-step"]').length).toBe(10);
    expect(host.querySelectorAll('[data-testid="worked-example"]').length).toBe(3);
    expect(host.textContent).toContain('Illustrative only');
    expect(host.textContent).toContain('Do they influence each other?');
    expect(host.querySelector('#step-5')).not.toBeNull();
    expect(host.querySelector('#maturity-levels')).not.toBeNull();
  });
});

describe('TourHost', () => {
  test('opens once for a new user on the dashboard, can be skipped, never reopens automatically, and can be replayed', () => {
    jest.useFakeTimers();
    mount(<TourHost />, '/');
    act(() => { jest.advanceTimersByTime(700); });
    expect(host.querySelector('[data-testid="tour"]')).not.toBeNull();
    const skip = [...host.querySelectorAll('button')].find(b => b.textContent === 'Skip tour');
    click(skip);
    expect(host.querySelector('[data-testid="tour"]')).toBeNull();
    expect(localStorage.getItem(tourKey(7))).toBe('1');
    act(() => { root.unmount(); root = createRoot(host); });
    mount(<TourHost />, '/');
    act(() => { jest.advanceTimersByTime(700); });
    expect(host.querySelector('[data-testid="tour"]')).toBeNull();               // experienced users are not interrupted
    act(() => { window.dispatchEvent(new Event(TOUR_EVENT)); });
    expect(host.querySelector('[data-testid="tour"]')).not.toBeNull();            // replay on demand
    key('Escape');
    expect(host.querySelector('[data-testid="tour"]')).toBeNull();
  });
  test('does not open on other pages', () => {
    jest.useFakeTimers();
    mount(<TourHost />, '/audits');
    act(() => { jest.advanceTimersByTime(1000); });
    expect(host.querySelector('[data-testid="tour"]')).toBeNull();
  });
});

describe('AuditProgress', () => {
  test('derives stages from the real audit data', () => {
    mount(<AuditProgress checklistId={5} findingsCount={2}
      checklist={{ is_complete: false, is_archived: false }}
      assessment={{ totals: { progress_pct: 100 }, maturity: { total: { assessed: 4, applicable: 4 } }, security_level: { meets_target: false } }} />);
    const t = host.querySelector('[data-testid="audit-progress"]').textContent;
    expect(t).toContain('3 of 6 stages done');           // answers, ML, findings done
    expect(t).toContain('Review the Security Level');
    expect(t).toContain('SL-T not yet met');
  });
});
