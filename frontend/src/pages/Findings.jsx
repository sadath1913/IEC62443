/**
 * Findings.jsx — /audits/:id/findings
 * A FINDING is a problem the audit found. A FIX (remediation action) is a task to correct it.
 * Flow: 1) record the finding  →  2) add fixes (who + by when)  →  3) close the fixes, then close the finding.
 * Severity is mandatory; "Not applicable" needs a justification; archived audits are read-only.
 * (Layout redesigned for clarity — behaviour and API calls are unchanged.)
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { ACTION_STATUSES, SEVERITIES, SeverityChip, StatusChip, fmtDate } from '../utils/govUi';

const EMPTY = { title: '', severity: '', requirement: '', observation: '', comment: '', recommendation: '' };
const ERR_BOX = 'rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-sm text-red-700 dark:text-red-400';
const HINT = 'text-xs text-gray-500 dark:text-gray-400';

/* ── Plain-language "what happens next" for one finding ── */
function nextStep(f) {
  const total = (f.actions || []).length;
  const done = (f.actions || []).filter(a => a.status === 'closed').length;
  if (f.status === 'not_applicable') return { tone: 'gray', text: 'Marked as not applicable. Nothing more to do.' };
  if (f.status === 'closed') return { tone: 'green', text: 'Finished. This finding is closed.' };
  if (total === 0) return { tone: 'amber', text: 'Next step: add a fix — decide who will correct this and by when.' };
  if (done === total) return { tone: 'green', text: 'All fixes are done. You can now close this finding.', canClose: true };
  return { tone: 'blue', text: `Next step: finish the remaining ${total - done} fix${total - done === 1 ? '' : 'es'}.` };
}
const TONE = {
  gray:  'bg-gray-500/10 text-gray-700 border-gray-500/25 dark:text-gray-300',
  green: 'bg-emerald-500/10 text-emerald-800 border-emerald-500/30 dark:text-emerald-300',
  amber: 'bg-amber-500/10 text-amber-800 border-amber-500/30 dark:text-amber-300',
  blue:  'bg-blue-500/10 text-blue-800 border-blue-500/30 dark:text-blue-300',
};

/* Card tint for the chosen severity (no severity = default card look). */
const SEVERITY_TINT = {
  critical: 'bg-red-50/90 border-red-300 dark:bg-red-500/10 dark:border-red-500/40',
  high:     'bg-orange-50/90 border-orange-300 dark:bg-orange-500/10 dark:border-orange-500/40',
  medium:   'bg-amber-50/90 border-amber-300 dark:bg-amber-500/10 dark:border-amber-500/40',
  low:      'bg-blue-50/90 border-blue-300 dark:bg-blue-500/10 dark:border-blue-500/40',
  info:     'bg-slate-100/90 border-slate-300 dark:bg-slate-500/10 dark:border-slate-500/40',
};

/* Severity picker buttons: coloured outline until picked; the picked one fills solid. */
const SEVERITY_BTN = {
  critical: { label: 'Critical', idle: 'border-red-400 text-red-700 hover:bg-red-50 dark:border-red-500/60 dark:text-red-400 dark:hover:bg-red-500/10',
              on: 'bg-red-600 border-red-600 text-white' },
  high:     { label: 'High', idle: 'border-orange-400 text-orange-700 hover:bg-orange-50 dark:border-orange-500/60 dark:text-orange-400 dark:hover:bg-orange-500/10',
              on: 'bg-orange-500 border-orange-500 text-white' },
  medium:   { label: 'Medium', idle: 'border-amber-400 text-amber-700 hover:bg-amber-50 dark:border-amber-500/60 dark:text-amber-400 dark:hover:bg-amber-500/10',
              on: 'bg-amber-500 border-amber-500 text-white' },
  low:      { label: 'Low', idle: 'border-blue-400 text-blue-700 hover:bg-blue-50 dark:border-blue-500/60 dark:text-blue-400 dark:hover:bg-blue-500/10',
              on: 'bg-blue-600 border-blue-600 text-white' },
  info:     { label: 'Info', idle: 'border-slate-400 text-slate-600 hover:bg-slate-100 dark:border-slate-500/60 dark:text-slate-300 dark:hover:bg-slate-500/10',
              on: 'bg-slate-500 border-slate-500 text-white' },
};

/* ── Create / edit a finding ── */
function FindingForm({ requirements, initial, onSave, onCancel, saving, error }) {
  const [f, setF] = useState({ ...EMPTY, ...initial });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  return (
    <div className={`card flex flex-col gap-4 transition-colors duration-300 ${SEVERITY_TINT[f.severity] || ''}`}
      data-testid="finding-form" data-severity={f.severity || undefined}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{initial?.id ? 'Edit finding' : 'New finding'}</h2>
          <p className={HINT}>A finding is one problem you found during the audit. Describe it so someone else can understand it.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span id="severity-label" className="text-xs font-semibold text-gray-600 dark:text-gray-300">How serious? *</span>
          <div role="radiogroup" aria-labelledby="severity-label" data-testid="severity-select" className="flex flex-wrap gap-1.5">
            {SEVERITIES.map(s => {
              const b = SEVERITY_BTN[s.value];
              const on = f.severity === s.value;
              const dim = f.severity && !on;
              return (
                <button key={s.value} type="button" role="radio" aria-checked={on} title={s.label}
                  onClick={() => setF(p => ({ ...p, severity: s.value }))}
                  className={`px-3 py-1 rounded-full border text-xs font-semibold transition-all ${
                    on ? `${b.on} shadow-sm` : b.idle} ${dim ? 'opacity-50 hover:opacity-100' : ''}`}>
                  {b?.label || s.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {error && <div className={ERR_BOX}>{error}</div>}
      <div className="field">
        <label className="field-label">1. Short title *</label>
        <input value={f.title} onChange={set('title')} placeholder="e.g. Shared admin account on engineering workstation" />
      </div>
      <div className="field">
        <label className="field-label">2. Which requirement is it about? (optional)</label>
        <select value={f.requirement || ''} onChange={set('requirement')}>
          <option value="">— The whole audit / not linked to one requirement —</option>
          {requirements.map(r => <option key={r.id} value={r.id}>{r.label}{r.title ? ` — ${r.title}` : ''}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="field"><label className="field-label">What did you see?</label>
          <textarea rows={4} value={f.observation} onChange={set('observation')} placeholder="The facts: what you observed or what evidence showed." /></div>
        <div className="field"><label className="field-label">Why does it matter? (comment)</label>
          <textarea rows={4} value={f.comment} onChange={set('comment')} placeholder="Risk or context, if useful." /></div>
        <div className="field"><label className="field-label">What should be done?</label>
          <textarea rows={4} value={f.recommendation} onChange={set('recommendation')} placeholder="Your recommendation to fix it." /></div>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={saving}
          onClick={() => onSave({ ...f, requirement: f.requirement ? Number(f.requirement) : null })}>
          {saving ? 'Saving…' : 'Save finding'}
        </button>
      </div>
    </div>
  );
}

/* ── One fix (remediation action) ── */
function ActionRow({ a, readOnly, onChange, onDelete }) {
  const [note, setNote] = useState(a.closure_note || '');
  const closed = a.status === 'closed';
  return (
    <li className={`rounded-lg border p-3 flex flex-col gap-2 ${a.is_overdue ? 'border-red-500/40 bg-red-500/5' : 'border-gray-200 dark:border-gray-700/70'}`} data-testid="action-row">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-[200px] flex-1">
          <div className={`font-medium ${closed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>{a.title}</div>
          <div className={HINT}>Who: <strong>{a.owner_display || '—'}</strong> · Due: <strong>{fmtDate(a.due_date)}</strong></div>
        </div>
        <StatusChip value={a.status} overdue={a.is_overdue} />
      </div>
      {closed && <div className="text-xs text-emerald-700 dark:text-emerald-400">Done on {fmtDate(a.closed_at)}{a.closed_by_name ? ` by ${a.closed_by_name}` : ''}{a.closure_note ? ` — “${a.closure_note}”` : ''}</div>}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5">Progress
            <select className="w-36" value={a.status} onChange={e => onChange(a, { status: e.target.value, closure_note: note })}>
              {ACTION_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <input className="flex-1 min-w-[180px]" placeholder="Note when done (what was changed?)" value={note} onChange={e => setNote(e.target.value)}
            aria-label="Closure note" onBlur={() => note !== (a.closure_note || '') && onChange(a, { closure_note: note })} />
          <button className="btn btn-sm text-red-700 dark:text-red-400" onClick={() => onDelete(a)}>Delete fix</button>
        </div>
      )}
    </li>
  );
}

/* ── One finding ── */
function FindingCard({ f, readOnly, userId, reload, requirements, base, defaultOpen }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [err, setErr] = useState('');
  const [just, setJust] = useState(f.justification || '');
  const [showNA, setShowNA] = useState(false);
  const [act, setAct] = useState({ title: '', owner_name: '', due_date: '', mine: false });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const total = (f.actions || []).length;
  const done = (f.actions || []).filter(a => a.status === 'closed').length;
  const step = nextStep(f);

  const patch = async (body) => {
    setErr(''); setBusy(true);
    try { await api.patch(`${base}/${f.id}/`, body); await reload(); return true; }
    catch (e) { setErr(apiErrMsg(e)); return false; }
    finally { setBusy(false); }
  };
  const addAction = async () => {
    setErr('');
    if (!act.title.trim() || !act.due_date || (!act.owner_name.trim() && !act.mine)) {
      setErr('Please fill in what to do, who will do it, and the due date.'); return;
    }
    try {
      await api.post(`${base}/${f.id}/actions/`, {
        title: act.title, due_date: act.due_date,
        ...(act.mine ? { owner: userId } : { owner_name: act.owner_name }) });
      setAct({ title: '', owner_name: '', due_date: '', mine: false });
      await reload();
    } catch (e) { setErr(apiErrMsg(e)); }
  };
  const changeAction = async (a, body) => {
    setErr('');
    try { await api.patch(`/checklists/${f.checklist}/remediation/${a.id}/`, body); await reload(); }
    catch (e) { setErr(apiErrMsg(e)); }
  };
  const delAction = async (a) => {
    if (!window.confirm(`Delete fix "${a.title}"?`)) return;
    try { await api.delete(`/checklists/${f.checklist}/remediation/${a.id}/`); await reload(); }
    catch (e) { setErr(apiErrMsg(e)); }
  };
  const del = async () => {
    if (!window.confirm(`Delete finding "${f.title}" and all its fixes?`)) return;
    try { await api.delete(`${base}/${f.id}/`); await reload(); } catch (e) { setErr(apiErrMsg(e)); }
  };

  if (editing) {
    return <FindingForm requirements={requirements} initial={{ ...f, requirement: f.requirement || '' }}
      saving={busy} error={err} onCancel={() => setEditing(false)}
      onSave={async body => { if (await patch(body)) setEditing(false); }} />;
  }

  const pct = total ? Math.round((done / total) * 100) : 0;

  return (
    <div className="card !p-0 overflow-hidden" data-testid="finding-card">
      {/* Summary row — always visible */}
      <button type="button" className="w-full text-left p-4 flex flex-col gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-700/20"
        aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <div className="flex flex-wrap items-center gap-2">
          <SeverityChip value={f.severity} />
          <StatusChip value={f.status} />
          <span className={`${HINT} ml-auto`}>{f.requirement_label || 'Whole audit'}</span>
          <span className="text-gray-500 dark:text-gray-400" aria-hidden="true">{open ? '▾' : '▸'}</span>
        </div>
        <div className="font-semibold text-gray-900 dark:text-gray-100">{f.title}</div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 min-w-[180px]">
            <div className="h-1.5 w-28 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden" role="img" aria-label={`${done} of ${total} fixes done`}>
              <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
            </div>
            <span className={HINT}>{total === 0 ? 'No fixes yet' : `${done} of ${total} fixes done`}</span>
          </div>
          {f.overdue_actions > 0 && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-600 text-white">{f.overdue_actions} OVERDUE</span>}
        </div>
        <div className={`text-xs rounded-md border px-2.5 py-1.5 ${TONE[step.tone]}`}>{step.text}</div>
      </button>

      {open && (
        <div className="flex flex-col gap-5 p-4 border-t border-gray-200/70 dark:border-gray-700/60">
          {err && <div className={ERR_BOX}>{err}</div>}

          {/* Part 1 — the problem */}
          <section aria-label="The problem" className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100"><span className="text-blue-600 dark:text-blue-400">Part 1 ·</span> The problem</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
              <div><div className="field-label">What was seen</div><p className="whitespace-pre-wrap text-gray-700 dark:text-gray-300">{f.observation || '—'}</p></div>
              <div><div className="field-label">Why it matters</div><p className="whitespace-pre-wrap text-gray-700 dark:text-gray-300">{f.comment || '—'}</p></div>
              <div><div className="field-label">What should be done</div><p className="whitespace-pre-wrap text-gray-700 dark:text-gray-300">{f.recommendation || '—'}</p></div>
            </div>
            {f.status === 'not_applicable' && <p className="text-sm text-gray-700 dark:text-gray-300"><strong>Why not applicable:</strong> {f.justification}</p>}
            {!readOnly && (
              <div className="flex gap-2">
                <button className="btn btn-sm" onClick={() => setEditing(true)}>Edit finding</button>
                <button className="btn btn-sm text-red-700 dark:text-red-400" onClick={del}>Delete finding</button>
              </div>
            )}
          </section>

          {/* Part 2 — the fixes */}
          <section aria-label="Fixes" className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100"><span className="text-blue-600 dark:text-blue-400">Part 2 ·</span> The fixes <span className="font-normal text-gray-500 dark:text-gray-400">(remediation actions)</span></h3>
            {total === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">No fixes yet. {readOnly ? '' : 'Add one below.'}</p>}
            {total > 0 && <ul className="flex flex-col gap-2">{(f.actions || []).map(a =>
              <ActionRow key={a.id} a={a} readOnly={readOnly} onChange={changeAction} onDelete={delAction} />)}</ul>}
            {!readOnly && (
              <div className="rounded-lg border border-dashed border-gray-300 dark:border-gray-600 p-3 flex flex-col gap-2" data-testid="add-action">
                <div className="text-xs font-semibold text-gray-700 dark:text-gray-300">+ Add a fix</div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="field flex-1 min-w-[200px]"><label className="field-label">What needs to be done?</label>
                    <input placeholder="e.g. Disable the shared account" value={act.title}
                      onChange={e => setAct(a => ({ ...a, title: e.target.value }))} /></div>
                  <div className="field"><label className="field-label">Who will do it?</label>
                    <div className="flex items-center gap-2">
                      <input className="w-44" placeholder="Person or team" disabled={act.mine} value={act.owner_name}
                        onChange={e => setAct(a => ({ ...a, owner_name: e.target.value }))} />
                      <label className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">
                        <input type="checkbox" checked={act.mine} onChange={e => setAct(a => ({ ...a, mine: e.target.checked }))} /> me
                      </label>
                    </div></div>
                  <div className="field"><label className="field-label">Due date</label>
                    <input type="date" className="w-40" value={act.due_date} onChange={e => setAct(a => ({ ...a, due_date: e.target.value }))} /></div>
                  <button className="btn btn-primary" onClick={addAction}>Add fix</button>
                </div>
              </div>
            )}
          </section>

          {/* Part 3 — close it */}
          {!readOnly && (
            <section aria-label="Finish" className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100"><span className="text-blue-600 dark:text-blue-400">Part 3 ·</span> Finish</h3>
              <div className="flex flex-wrap items-center gap-2">
                {f.status !== 'closed' && f.status !== 'not_applicable' && (
                  <button className="btn btn-primary" disabled={busy || !step.canClose} onClick={() => patch({ status: 'closed' })}
                    title={step.canClose ? '' : 'Close every fix first'}>Close this finding</button>
                )}
                {(f.status === 'closed' || f.status === 'not_applicable') && (
                  <button className="btn" disabled={busy} onClick={() => patch({ status: total ? 'in_remediation' : 'open' })}>Re-open this finding</button>
                )}
                {f.status !== 'not_applicable' && !showNA && (
                  <button className="btn" onClick={() => setShowNA(true)}>This does not apply…</button>
                )}
              </div>
              {f.status !== 'closed' && f.status !== 'not_applicable' && !step.canClose && total > 0 &&
                <p className={HINT}>“Close this finding” unlocks once every fix above is marked Closed.</p>}
              {showNA && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="field flex-1 min-w-[240px]"><label className="field-label">Why does this finding not apply? (required)</label>
                    <input value={just} onChange={e => setJust(e.target.value)} placeholder="e.g. There is no wireless network in this plant" /></div>
                  <button className="btn btn-primary" disabled={busy || !just.trim()}
                    onClick={async () => { if (await patch({ status: 'not_applicable', justification: just })) setShowNA(false); }}>Mark not applicable</button>
                  <button className="btn" onClick={() => setShowNA(false)}>Cancel</button>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Page ── */
export default function Findings() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, canEdit } = useAuth();
  const [audit, setAudit] = useState(null);
  const [items, setItems] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [view, setView] = useState('all');           // all | open | in_remediation | closed | overdue
  const [filters, setFilters] = useState({ search: '', severity: '' });
  const [showHelp, setShowHelp] = useState(() => { try { return localStorage.getItem('findingsHelpHidden') !== '1'; } catch { return true; } });
  const [genOpen, setGenOpen] = useState(false);
  const [genSev, setGenSev] = useState('medium');
  const [genMsg, setGenMsg] = useState('');
  const base = `/checklists/${id}/findings`;

  const load = useCallback(async () => {
    try {
      const [a, f] = await Promise.all([api.get(`/checklists/${id}/`), api.get(`${base}/`)]);
      setAudit(a.data); setItems(Array.isArray(f.data) ? f.data : (f.data?.results || [])); setError('');
      if (a.data.subtype_obj) {
        try {
          const st = await api.get(`/subtypes/${a.data.subtype_obj}/`);
          setRequirements((st.data.phases || []).flatMap(p => p.requirements || []));
        } catch { /* requirement picker is optional */ }
      }
    } catch (e) { setError(apiErrMsg(e)); }
    finally { setLoading(false); }
  }, [id, base]);
  useEffect(() => { load(); }, [load]);

  const readOnly = !audit || audit.is_archived || !canEdit(audit);

  const stats = useMemo(() => ({
    all: items.length,
    open: items.filter(i => i.status === 'open').length,
    in_remediation: items.filter(i => i.status === 'in_remediation').length,
    closed: items.filter(i => i.status === 'closed').length,
    overdue: items.filter(i => (i.overdue_actions || 0) > 0).length,
  }), [items]);

  const shown = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return items.filter(i =>
      (view === 'all' || (view === 'overdue' ? (i.overdue_actions || 0) > 0 : i.status === view)) &&
      (!filters.severity || i.severity === filters.severity) &&
      (!q || `${i.title} ${i.observation} ${i.comment} ${i.recommendation} ${i.requirement_label}`.toLowerCase().includes(q)));
  }, [items, view, filters]);

  const create = async body => {
    setSaving(true); setFormErr('');
    try { await api.post(`${base}/`, body); setShowForm(false); await load(); }
    catch (e) { setFormErr(apiErrMsg(e)); }
    finally { setSaving(false); }
  };
  const generate = async () => {
    setGenMsg('');
    try {
      const r = await api.post(`${base}/generate/`, { severity: genSev, include_partial: false });
      setGenMsg(r.data.created ? `${r.data.created} draft finding(s) created. Open each one to review it.` : 'Nothing to create — every “No” answer already has a finding.');
      await load();
    } catch (e) { setGenMsg(apiErrMsg(e)); }
  };
  const hideHelp = () => { setShowHelp(false); try { localStorage.setItem('findingsHelpHidden', '1'); } catch { /* ignore */ } };

  const tiles = [
    ['all',            'All findings',   stats.all,            'text-slate-800 dark:text-slate-100'],
    ['open',           'Open',           stats.open,           'text-blue-700 dark:text-blue-300'],
    ['in_remediation', 'Being fixed',    stats.in_remediation, 'text-amber-700 dark:text-amber-300'],
    ['closed',         'Closed',         stats.closed,         'text-emerald-700 dark:text-emerald-300'],
    ['overdue',        'Has overdue fix', stats.overdue,       'text-red-700 dark:text-red-400'],
  ];

  return (
    <div className="page">
      <Navbar title="Findings & Remediation" />
      <div className="content animate-fade-up">
        <div className="page-header">
          <div>
            <p className="page-label">{audit?.client || 'Audit'}</p>
            <h1 className="page-title">{audit?.title || 'Findings'}</h1>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button className="btn" onClick={() => navigate(`/audits/${id}/summary`)}>Summary</button>
            {!readOnly && <button className="btn" onClick={() => { setGenOpen(o => !o); setGenMsg(''); }}>Create from “No” answers</button>}
            {!readOnly && <button className="btn btn-primary" onClick={() => setShowForm(true)}>+ New finding</button>}
          </div>
        </div>

        {audit?.is_archived && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-sm text-amber-700 dark:text-amber-400 mb-4" data-testid="archived-banner">
            This audit is archived — a read-only historical record. Findings and fixes can no longer be changed.
          </div>
        )}
        {error && <div className={`${ERR_BOX} mb-4`}>{error}</div>}

        {/* How it works */}
        {showHelp ? (
          <div className="rounded-2xl border border-blue-500/25 bg-blue-500/5 p-4 mb-5" data-testid="findings-help">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">How this page works</h2>
                <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">A <strong>finding</strong> is a problem the audit found. A <strong>fix</strong> (also called a remediation action) is a task to correct it.</p>
              </div>
              <button className="btn btn-sm" onClick={hideHelp}>Hide</button>
            </div>
            <ol className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 text-sm">
              {[['1', 'Record the problem', 'Add a finding with a severity — or create drafts automatically from every “No” answer.'],
                ['2', 'Plan the fixes', 'Open a finding and add fixes: what to do, who will do it, and the due date.'],
                ['3', 'Close it', 'Mark each fix Closed when done. Then close the finding. Late fixes show as OVERDUE.']].map(([n, t, d]) => (
                <li key={n} className="flex gap-2.5">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center" aria-hidden="true">{n}</span>
                  <span><strong className="text-gray-900 dark:text-gray-100">{t}.</strong> <span className="text-gray-600 dark:text-gray-300">{d}</span></span>
                </li>))}
            </ol>
          </div>
        ) : (
          <button className="text-xs text-blue-700 dark:text-blue-400 underline mb-4" onClick={() => { setShowHelp(true); try { localStorage.removeItem('findingsHelpHidden'); } catch { /* ignore */ } }}>
            How does this page work?
          </button>
        )}

        {/* Create from "No" answers */}
        {genOpen && !readOnly && (
          <div className="card mb-4 flex flex-col gap-2">
            <p className="text-sm text-gray-700 dark:text-gray-300">This creates one draft finding for every requirement you answered <strong>No</strong> that does not have a finding yet. Choose the severity to give them; you can change each one afterwards.</p>
            <div className="flex flex-wrap items-center gap-2">
              <select className="w-44" value={genSev} onChange={e => setGenSev(e.target.value)} aria-label="Severity for new findings">
                {SEVERITIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <button className="btn btn-primary" onClick={generate}>Create drafts</button>
              <button className="btn" onClick={() => setGenOpen(false)}>Close</button>
            </div>
            {genMsg && <p className="text-sm text-gray-700 dark:text-gray-300" role="status">{genMsg}</p>}
          </div>
        )}

        {/* Status tiles (click to filter) */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4" role="group" aria-label="Filter by progress">
          {tiles.map(([k, label, n, cls]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${view === k
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-500/10 dark:border-blue-400'
                : 'border-slate-200/80 bg-white/90 hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-800/80 dark:hover:bg-slate-700/40'}`}>
              <div className={`text-2xl font-bold leading-none ${cls}`}>{n}</div>
              <div className="text-xs text-gray-600 dark:text-gray-300 mt-1">{label}</div>
            </button>))}
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          <input className="w-64" placeholder="Search findings…" aria-label="Search findings" value={filters.search}
            onChange={e => setFilters(f => ({ ...f, search: e.target.value }))} />
          <select className="w-48" aria-label="Filter by severity" value={filters.severity} onChange={e => setFilters(f => ({ ...f, severity: e.target.value }))}>
            <option value="">Any severity</option>{SEVERITIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {(view !== 'all' || filters.search || filters.severity) && (
            <button className="text-xs text-blue-700 dark:text-blue-400 underline" onClick={() => { setView('all'); setFilters({ search: '', severity: '' }); }}>Show all</button>)}
          <span className={`${HINT} self-center ml-auto`}>Showing {shown.length} of {items.length}</span>
        </div>

        {showForm && <div className="mb-4"><FindingForm requirements={requirements} saving={saving} error={formErr}
          onCancel={() => setShowForm(false)} onSave={create} /></div>}

        {loading ? <div className="py-16 text-center text-gray-500 dark:text-gray-400"><span className="spinner" /> Loading…</div>
          : items.length === 0 ? (
            <div className="card text-center py-10">
              <p className="font-medium text-gray-800 dark:text-gray-100">No findings yet.</p>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{readOnly ? 'Nothing has been recorded for this audit.' : 'Click “+ New finding”, or “Create from “No” answers” to start from your audit answers.'}</p>
            </div>)
          : shown.length === 0 ? <div className="card text-center text-gray-500 dark:text-gray-400 py-10">No findings match this filter.</div>
          : <div className="flex flex-col gap-3">{shown.map(f =>
              <FindingCard key={f.id} f={f} readOnly={readOnly} userId={user?.id} reload={load} requirements={requirements} base={base}
                defaultOpen={shown.length === 1} />)}</div>}
      </div>
    </div>
  );
}
