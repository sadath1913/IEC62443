/**
 * Tracker.jsx — /tracker : everything still to be fixed, across all audits the user can see.
 * A FINDING is a problem found in an audit; a REMEDIATION action is a task to correct it.
 * "Findings" lists the problems (worst first); "Remediation" lists the actions grouped by urgency.
 * (Layout redesigned for clarity — same API calls as before.)
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { FINDING_STATUSES, SEVERITIES, SeverityChip, StatusChip, fmtDate } from '../utils/govUi';

const HINT = 'text-xs text-gray-500 dark:text-gray-400';
const SEV_ORDER = Object.fromEntries(SEVERITIES.map((s, i) => [s.value, i]));

/** Whole days from today until an ISO date (negative = already past). */
function daysUntil(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const t = new Date(); const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.round((due - today) / 86400000);
}
function dueText(a) {
  if (a.status === 'closed') return `Done${a.closed_at ? ` on ${fmtDate(a.closed_at)}` : ''}`;
  const n = daysUntil(a.due_date);
  if (n === null) return 'No due date';
  if (n < 0) return `${-n} day${n === -1 ? '' : 's'} late (was due ${fmtDate(a.due_date)})`;
  if (n === 0) return 'Due today';
  if (n === 1) return 'Due tomorrow';
  return `Due in ${n} days (${fmtDate(a.due_date)})`;
}
function bucket(a) {
  if (a.status === 'closed') return 'done';
  const n = daysUntil(a.due_date);
  if (a.is_overdue || (n !== null && n < 0)) return 'overdue';
  if (n !== null && n <= 7) return 'week';
  return 'later';
}
const GROUPS = [
  { key: 'overdue', title: 'Overdue — act now', note: 'The due date has passed and the action is not closed.', cls: 'border-l-red-600' },
  { key: 'week',    title: 'Due in the next 7 days', note: 'Coming up soon.', cls: 'border-l-amber-500' },
  { key: 'later',   title: 'Due later', note: 'More than a week away.', cls: 'border-l-blue-500' },
  { key: 'done',    title: 'Done', note: 'Completed actions.', cls: 'border-l-emerald-500' },
];

const getStandardLabel = (checklist) => {
  if (!checklist) return '';

  // Prefer the specific IEC standard part
  if (checklist.subtype_label) return checklist.subtype_label;
  if (checklist.subtype) return checklist.subtype;

  // Fallback if subtype is unavailable
  return [
    checklist.standard_code ||
      checklist.type_label ||
      checklist.checklist_type ||
      'Standard',
    checklist.standard_part
  ]
    .filter(Boolean)
    .join(' - ')
    .trim();
};

export default function Tracker() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [tab, setTab] = useState('findings');
  const [actions, setActions] = useState([]);
  const [findings, setFindings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  const [view, setView] = useState('todo');        // fixes: todo | overdue | week | done | all
  const [fStatus, setFStatus] = useState('');      // findings
  const [fSev, setFSev] = useState('');
  const [fCompany, setFCompany] = useState('');
  const [fStandard, setFStandard] = useState('');
  const [fAudit, setFAudit] = useState('');
  const [checklists, setChecklists] = useState([]);

  useEffect(() => {
    let alive = true;
    Promise.all([api.get('/remediation/', { params: { ordering: 'due_date' } }), api.get('/findings/')])
      .then(([a, f]) => { if (!alive) return; setActions(a.data.results || []); setFindings(f.data.results || []); setError(''); })
      .catch(e => alive && setError(apiErrMsg(e)))
      .finally(() => alive && setLoading(false));
    api.get('/checklists/?ordering=-date')
      .then(c => { if (alive) setChecklists(Array.isArray(c.data) ? c.data : (c.data.results || [])); })
      .catch(() => { if (alive) setChecklists([]); });
    return () => { alive = false; };
  }, []);

  const q = search.trim().toLowerCase();
  const fixes = useMemo(() => actions.filter(a =>
    (!mine || (user?.id != null && a.owner === user.id)) &&
    (!q || `${a.title} ${a.finding_title} ${a.checklist_title} ${a.owner_display}`.toLowerCase().includes(q))), [actions, mine, q, user]);
  const counts = useMemo(() => {
    const c = { overdue: 0, week: 0, later: 0, done: 0 };
    fixes.forEach(a => { c[bucket(a)] += 1; });
    return c;
  }, [fixes]);
  const shownFixes = fixes.filter(a => { const b = bucket(a); return view === 'all' || (view === 'todo' ? b !== 'done' : b === view); });

  const companyOptions = useMemo(() => [...new Set(findings.map(f => f.client).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [findings]);
  // Audit dropdown cascades from Company and Standard selections.
  // With no company selected, show audits across all companies.
  const auditOptions = useMemo(() => {
    const byId = new Map();
    findings
      .filter(f => !fCompany || f.client === fCompany)
      .filter(f => {
        if (!fStandard) return true;
        const c = checklists.find(c => String(c.id) === String(f.checklist));
        return getStandardLabel(c) === fStandard;
      })
      .forEach(f => { if (f.checklist != null) byId.set(String(f.checklist), f.checklist_title || `Audit ${f.checklist}`); });
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [findings, fCompany, fStandard, checklists]);
  const standardOptions = useMemo(() => {
    const checklistMap = new Map(
      checklists.map(c => [
        String(c.id),
        getStandardLabel(c)
      ])
    );

    return [
      ...new Set(
        findings
          .map(f => checklistMap.get(String(f.checklist)))
          .filter(Boolean)
      )
    ].sort((a, b) => a.localeCompare(b));
  }, [findings, checklists]);
  const shownFindings = useMemo(() => findings
    .filter(f => (!fStatus || f.status === fStatus) && (!fSev || f.severity === fSev) &&
      (!fCompany || f.client === fCompany) &&
      (!fAudit || String(f.checklist) === fAudit) &&
      (!fStandard ||
        getStandardLabel(
          checklists.find(c => String(c.id) === String(f.checklist))
        ) === fStandard
      ) &&
      (!q || `${f.title} ${f.checklist_title} ${f.requirement_label} ${f.client || ''}`.toLowerCase().includes(q)))
      .sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9)),
      [findings, fStatus, fSev, fCompany, fStandard, fAudit, q, checklists]);
  const fCounts = useMemo(() => ({
    open: findings.filter(f => f.status === 'open').length,
    in_remediation: findings.filter(f => f.status === 'in_remediation').length,
    closed: findings.filter(f => f.status === 'closed').length,
  }), [findings]);

  const go = id => navigate(`/audits/${id}/findings`);

  const fixTiles = [
    ['todo',    'Open actions',   counts.overdue + counts.week + counts.later, 'text-slate-800 dark:text-slate-100'],
    ['overdue', 'Overdue',       counts.overdue, 'text-red-700 dark:text-red-400'],
    ['week',    'Due this week', counts.week,    'text-amber-700 dark:text-amber-300'],
    ['done',    'Done',          counts.done,    'text-emerald-700 dark:text-emerald-300'],
  ];

  return (
    <div className="page">
      <Navbar title="Findings & Remediation Tracker" />
      <div className="content animate-fade-up">
        <div className="page-header">
          <div><p className="page-label">All audits</p><h1 className="page-title">{tab === 'findings' ? 'Findings' : 'Remediation'}</h1></div>
        </div>

        <div className="flex gap-2 mb-4" role="tablist" aria-label="Tracker view">
          {[['findings', `Findings (${findings.length})`], ['fixes', `Remediation (${counts.overdue + counts.week + counts.later})`]].map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`btn ${tab === k ? 'btn-primary' : ''}`} onClick={() => setTab(k)}>{label}</button>))}
        </div>

        {error && <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400 mb-4">{error}</div>}

        {tab === 'fixes' ? (<>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4" role="group" aria-label="Filter remediation actions">
            {fixTiles.map(([k, label, n, cls]) => (
              <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${view === k
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-500/10 dark:border-blue-400'
                  : 'border-slate-200/80 bg-white/90 hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-800/80 dark:hover:bg-slate-700/40'}`}>
                <div className={`text-2xl font-bold leading-none ${cls}`}>{n}</div>
                <div className="text-xs text-gray-600 dark:text-gray-300 mt-1">{label}</div>
              </button>))}
          </div>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <input className="w-64" placeholder="Search remediation actions, findings, audits, people…" aria-label="Search" value={search} onChange={e => setSearch(e.target.value)} />
            <label className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-300"><input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} /> Only actions assigned to me</label>
            {view !== 'todo' && <button className="text-xs text-blue-700 dark:text-blue-400 underline" onClick={() => setView('todo')}>Back to open actions</button>}
            <button className="text-xs text-blue-700 dark:text-blue-400 underline" onClick={() => setView('all')}>Show everything</button>
          </div>

          {loading ? <div className="py-16 text-center text-gray-500 dark:text-gray-400"><span className="spinner" /> Loading…</div>
            : shownFixes.length === 0 ? (
              <div className="card text-center py-10">
                <p className="font-medium text-gray-800 dark:text-gray-100">{fixes.length === 0 ? 'No remediation actions recorded yet.' : view === 'todo' ? 'No open remediation actions.' : 'Nothing in this group.'}</p>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Remediation actions are added to a finding, on the audit’s Findings &amp; Remediation page.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {GROUPS.map(g => {
                  const list = shownFixes.filter(a => bucket(a) === g.key);
                  if (!list.length) return null;
                  return (
                    <section key={g.key} aria-label={g.title}>
                      <div className="mb-2"><h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{g.title} <span className="font-normal text-gray-500 dark:text-gray-400">· {list.length}</span></h2>
                        <p className={HINT}>{g.note}</p></div>
                      <ul className="flex flex-col gap-2">
                        {list.map(a => (
                          <li key={a.id} className={`card !p-3 border-l-4 ${g.cls} flex flex-wrap items-center gap-3`} data-testid="tracker-fix">
                            <div className="flex-1 min-w-[220px]">
                              <div className={`font-medium ${a.status === 'closed' ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>{a.title}</div>
                              <div className={HINT}>Finding: {a.finding_title} · Audit: {a.checklist_title}</div>
                              <div className={HINT}>Owner: <strong>{a.owner_display || 'Not assigned'}</strong> · <span className={g.key === 'overdue' ? 'text-red-700 dark:text-red-400 font-semibold' : ''}>{dueText(a)}</span></div>
                            </div>
                            <StatusChip value={a.status} overdue={a.is_overdue} />
                            <button className="btn btn-sm" onClick={() => go(a.checklist)}>Open</button>
                          </li>))}
                      </ul>
                    </section>);
                })}
              </div>)}
          {actions.length >= 500 && <p className={`${HINT} mt-3`}>Showing the first 500 actions. Use search to narrow the list.</p>}
        </>) : (<>
          <div className="grid grid-cols-3 gap-3 mb-4" role="group" aria-label="Filter findings by progress">
            {[['', 'All findings', findings.length, 'text-slate-800 dark:text-slate-100'],
              ['open', 'Open', fCounts.open, 'text-blue-700 dark:text-blue-300'],
              ['in_remediation', 'In remediation', fCounts.in_remediation, 'text-amber-700 dark:text-amber-300']].map(([k, label, n, cls]) => (
              <button key={k || 'all'} type="button" aria-pressed={fStatus === k} onClick={() => setFStatus(k)}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${fStatus === k
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-500/10 dark:border-blue-400'
                  : 'border-slate-200/80 bg-white/90 hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-800/80 dark:hover:bg-slate-700/40'}`}>
                <div className={`text-2xl font-bold leading-none ${cls}`}>{n}</div>
                <div className="text-xs text-gray-600 dark:text-gray-300 mt-1">{label}</div>
              </button>))}
          </div>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <input className="w-64" placeholder="Search findings…" aria-label="Search findings" value={search} onChange={e => setSearch(e.target.value)} />
            <select className="w-48" aria-label="Filter by severity" value={fSev} onChange={e => setFSev(e.target.value)}>
              <option value="">Any severity</option>{SEVERITIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select className="w-48" aria-label="Filter by status" value={fStatus} onChange={e => setFStatus(e.target.value)}>
              <option value="">Any status</option>{FINDING_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select className="w-48" aria-label="Filter by company" value={fCompany} onChange={e => { setFCompany(e.target.value); setFAudit(''); }}>
              <option value="">Any company</option>{companyOptions.map(company => <option key={company} value={company}>{company}</option>)}
            </select>
            <select className="w-48" aria-label="Filter by standard" value={fStandard} onChange={e => { setFStandard(e.target.value); setFAudit(''); }}>
              <option value="">Any standard</option>{standardOptions.map(standard => <option key={standard} value={standard}>{standard}</option>)}
            </select>
            <select className="w-56" aria-label="Filter by audit" value={fAudit} onChange={e => setFAudit(e.target.value)}>
              <option value="">Any audit</option>{auditOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
            {(fCompany || fStandard || fAudit || fSev || fStatus) && <button type="button" className="text-xs text-blue-700 dark:text-blue-400 underline" onClick={() => { setFCompany(''); setFStandard(''); setFAudit(''); setFSev(''); setFStatus(''); }}>Clear filters</button>}
            <span className={`${HINT} ml-auto`}>Worst first · {shownFindings.length} shown · {fCounts.closed} closed</span>
          </div>
          {loading ? <div className="py-16 text-center text-gray-500 dark:text-gray-400"><span className="spinner" /> Loading…</div>
            : shownFindings.length === 0 ? <div className="card text-center text-gray-500 dark:text-gray-400 py-10">No findings match.</div>
            : <ul className="flex flex-col gap-2">{shownFindings.map(f => (
                <li key={f.id} className="card !p-3 flex flex-wrap items-center gap-3" data-testid="tracker-finding">
                  <SeverityChip value={f.severity} />
                  <div className="flex-1 min-w-[220px]">
                    <div className="font-medium text-gray-900 dark:text-gray-100">{f.title}</div>
                    <div className={HINT}>Audit: {f.checklist_title}{f.requirement_label ? ` · ${f.requirement_label}` : ''}</div>
                    <div className={HINT}>{f.status === 'closed' || f.status === 'not_applicable' ? 'Nothing more to do.'
                      : (f.actions || []).length === 0 ? 'No remediation action yet.'
                      : `${f.open_actions} open action${f.open_actions === 1 ? '' : 's'}${f.overdue_actions ? ` · ${f.overdue_actions} overdue` : ''}`}</div>
                  </div>
                  <StatusChip value={f.status} />
                  <button className="btn btn-sm" onClick={() => go(f.checklist)}>Open</button>
                </li>))}</ul>}
        </>)}
      </div>
    </div>
  );
}
