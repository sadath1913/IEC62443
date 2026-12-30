/**
 * Findings.jsx — /audits/:id/findings
 * A FINDING is a problem the audit found. A FIX (remediation action) is a task to correct it.
 * Flow: 1) record the finding  →  2) add fixes (who + by when)  →  3) close the fixes, then close the finding.
 * Severity is mandatory; "Not applicable" needs a justification; archived audits are read-only.
 * (Styling lives in ../styles/Findings.css — behaviour and API calls are unchanged.)
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { ACTION_STATUSES, SEVERITIES, SeverityChip, StatusChip, fmtDate } from '../utils/govUi';
import '../styles/Findings.css';

const EMPTY = { title: '', severity: '', requirement: '', observation: '', comment: '', recommendation: '' };
const ERR_BOX = 'fd-error';
const HINT = 'fd-hint';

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
  gray: 'fd-next-gray',
  green: 'fd-next-green',
  amber: 'fd-next-amber',
  blue: 'fd-next-blue',
};

/* Card tint for the chosen severity (no severity = default card look). */
const SEVERITY_TINT = {
  critical: 'fd-tint-critical',
  high: 'fd-tint-high',
  medium: 'fd-tint-medium',
  low: 'fd-tint-low',
  info: 'fd-tint-info',
};

/* Severity picker labels (colours come from .fd-sev-<value> in the stylesheet). */
const SEVERITY_BTN = {
  critical: { label: 'Critical' },
  high: { label: 'High' },
  medium: { label: 'Medium' },
  low: { label: 'Low' },
  info: { label: 'Info' },
};

/* ── Create / edit a finding ── */
function FindingForm({ requirements, initial, onSave, onCancel, saving, error }) {
  const [f, setF] = useState({ ...EMPTY, ...initial });
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }));
  return (
    <div className={`fd-card fd-form ${SEVERITY_TINT[f.severity] || ''}`}
      data-testid="finding-form" data-severity={f.severity || undefined}>
      <div className="fd-form-head">
        <div className="fd-form-intro">
          <h2 className="fd-h2">{initial?.id ? 'Edit finding' : 'New finding'}</h2>
          <p className={HINT}>A finding is one problem you found during the audit. Describe it so someone else can understand it.</p>
        </div>
        <div className="fd-sev-wrap">
          <span id="severity-label" className="fd-sev-label">How serious? *</span>
          <div role="radiogroup" aria-labelledby="severity-label" data-testid="severity-select" className="fd-sev-group">
            {SEVERITIES.map(s => {
              const b = SEVERITY_BTN[s.value];
              const on = f.severity === s.value;
              const dim = f.severity && !on;
              return (
                <button key={s.value} type="button" role="radio" aria-checked={on} title={s.label}
                  onClick={() => setF(p => ({ ...p, severity: s.value }))}
                  className={`fd-sev fd-sev-${s.value} ${on ? 'is-on' : ''} ${dim ? 'is-dim' : ''}`}>
                  {b?.label || s.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {error && <div className={ERR_BOX}>{error}</div>}
      <div className="fd-field">
        <label className="fd-flabel">1. Short title *</label>
        <input value={f.title} onChange={set('title')} placeholder="e.g. Shared admin account on engineering workstation" />
      </div>
      <div className="fd-field">
        <label className="fd-flabel">2. Which requirement is it about? (optional)</label>
        <select value={f.requirement || ''} onChange={set('requirement')}>
          <option value="">— The whole audit / not linked to one requirement —</option>
          {requirements.map(r => <option key={r.id} value={r.id}>{r.label}{r.title ? ` — ${r.title}` : ''}</option>)}
        </select>
      </div>
      <div className="fd-grid-3">
        <div className="fd-field"><label className="fd-flabel">What did you see?</label>
          <textarea rows={4} value={f.observation} onChange={set('observation')} placeholder="The facts: what you observed or what evidence showed." /></div>
        <div className="fd-field"><label className="fd-flabel">Why does it matter? (comment)</label>
          <textarea rows={4} value={f.comment} onChange={set('comment')} placeholder="Risk or context, if useful." /></div>
        <div className="fd-field"><label className="fd-flabel">What should be done?</label>
          <textarea rows={4} value={f.recommendation} onChange={set('recommendation')} placeholder="Your recommendation to fix it." /></div>
      </div>
      <div className="fd-form-actions">
        <button className="fd-btn" onClick={onCancel}>Cancel</button>
        <button className="fd-btn fd-btn-primary" disabled={saving}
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
    <li className={`fd-action ${a.is_overdue ? 'is-overdue' : ''}`} data-testid="action-row">
      <div className="fd-action-top">
        <div className="fd-action-main">
          <div className={`fd-action-title ${closed ? 'is-closed' : ''}`}>{a.title}</div>
          <div className={HINT}>Who: <strong>{a.owner_display || '—'}</strong> · Due: <strong>{fmtDate(a.due_date)}</strong></div>
        </div>
        <StatusChip value={a.status} overdue={a.is_overdue} />
      </div>
      {closed && <div className="fd-action-done">Done on {fmtDate(a.closed_at)}{a.closed_by_name ? ` by ${a.closed_by_name}` : ''}{a.closure_note ? ` — “${a.closure_note}”` : ''}</div>}
      {!readOnly && (
        <div className="fd-action-controls">
          <label className="fd-inline-label">Progress
            <select className="fd-w-36" value={a.status} onChange={e => onChange(a, { status: e.target.value, closure_note: note })}>
              {ACTION_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <input className="fd-grow" placeholder="Note when done (what was changed?)" value={note} onChange={e => setNote(e.target.value)}
            aria-label="Closure note" onBlur={() => note !== (a.closure_note || '') && onChange(a, { closure_note: note })} />
          <button className="fd-btn fd-btn-sm fd-btn-danger" onClick={() => onDelete(a)}>Delete fix</button>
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
    <div className="fd-card fd-fcard" data-testid="finding-card" data-severity={f.severity || undefined}>
      {/* Summary row — always visible */}
      <button type="button" className="fd-fsummary" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <div className="fd-fsummary-top">
          <SeverityChip value={f.severity} />
          <StatusChip value={f.status} />
          <span className={`${HINT} fd-push`}>{f.requirement_label || 'Whole audit'}</span>
          <span className={`fd-caret ${open ? 'is-open' : ''}`} aria-hidden="true">›</span>
        </div>
        <div className="fd-ftitle">{f.title}</div>
        <div className="fd-fprogress">
          <div className="fd-bar" role="img" aria-label={`${done} of ${total} fixes done`}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <span className={HINT}>{total === 0 ? 'No fixes yet' : `${done} of ${total} fixes done`}</span>
          {f.overdue_actions > 0 && <span className="fd-overdue-pill">{f.overdue_actions} OVERDUE</span>}
        </div>
        <div className={`fd-next ${TONE[step.tone]}`}>{step.text}</div>
      </button>

      {open && (
        <div className="fd-fbody">
          {err && <div className={ERR_BOX}>{err}</div>}

          {/* Part 1 — the problem */}
          <section aria-label="The problem" className="fd-part">
            <h3 className="fd-part-title"><span>Part 1 ·</span> The problem</h3>
            <div className="fd-grid-3 fd-facts">
              <div><div className="fd-flabel">What was seen</div><p className="fd-text">{f.observation || '—'}</p></div>
              <div><div className="fd-flabel">Why it matters</div><p className="fd-text">{f.comment || '—'}</p></div>
              <div><div className="fd-flabel">What should be done</div><p className="fd-text">{f.recommendation || '—'}</p></div>
            </div>
            {f.status === 'not_applicable' && <p className="fd-text"><strong>Why not applicable:</strong> {f.justification}</p>}
            {!readOnly && (
              <div className="fd-row">
                <button className="fd-btn fd-btn-sm" onClick={() => setEditing(true)}>Edit finding</button>
                <button className="fd-btn fd-btn-sm fd-btn-danger" onClick={del}>Delete finding</button>
              </div>
            )}
          </section>

          {/* Part 2 — the fixes */}
          <section aria-label="Fixes" className="fd-part">
            <h3 className="fd-part-title"><span>Part 2 ·</span> The fixes <em>(remediation actions)</em></h3>
            {total === 0 && <p className={HINT}>No fixes yet. {readOnly ? '' : 'Add one below.'}</p>}
            {total > 0 && <ul className="fd-actions">{(f.actions || []).map(a =>
              <ActionRow key={a.id} a={a} readOnly={readOnly} onChange={changeAction} onDelete={delAction} />)}</ul>}
            {!readOnly && (
              <div className="fd-addfix" data-testid="add-action">
                <div className="fd-addfix-title">+ Add a fix</div>
                <div className="fd-addfix-row">
                  <div className="fd-field fd-grow"><label className="fd-flabel">What needs to be done?</label>
                    <input placeholder="e.g. Disable the shared account" value={act.title}
                      onChange={e => setAct(a => ({ ...a, title: e.target.value }))} /></div>
                  <div className="fd-field"><label className="fd-flabel">Who will do it?</label>
                    <div className="fd-who">
                      <input className="fd-w-44" placeholder="Person or team" disabled={act.mine} value={act.owner_name}
                        onChange={e => setAct(a => ({ ...a, owner_name: e.target.value }))} />
                      <label className="fd-check">
                        <input type="checkbox" checked={act.mine} onChange={e => setAct(a => ({ ...a, mine: e.target.checked }))} /> me
                      </label>
                    </div></div>
                  <div className="fd-field"><label className="fd-flabel">Due date</label>
                    <input type="date" className="fd-w-40" value={act.due_date} onChange={e => setAct(a => ({ ...a, due_date: e.target.value }))} /></div>
                  <button className="fd-btn fd-btn-primary" onClick={addAction}>Add fix</button>
                </div>
              </div>
            )}
          </section>

          {/* Part 3 — close it */}
          {!readOnly && (
            <section aria-label="Finish" className="fd-part">
              <h3 className="fd-part-title"><span>Part 3 ·</span> Finish</h3>
              <div className="fd-row">
                {f.status !== 'closed' && f.status !== 'not_applicable' && (
                  <button className="fd-btn fd-btn-primary" disabled={busy || !step.canClose} onClick={() => patch({ status: 'closed' })}
                    title={step.canClose ? '' : 'Close every fix first'}>Close this finding</button>
                )}
                {(f.status === 'closed' || f.status === 'not_applicable') && (
                  <button className="fd-btn" disabled={busy} onClick={() => patch({ status: total ? 'in_remediation' : 'open' })}>Re-open this finding</button>
                )}
                {f.status !== 'not_applicable' && !showNA && (
                  <button className="fd-btn" onClick={() => setShowNA(true)}>This does not apply…</button>
                )}
              </div>
              {f.status !== 'closed' && f.status !== 'not_applicable' && !step.canClose && total > 0 &&
                <p className={HINT}>“Close this finding” unlocks once every fix above is marked Closed.</p>}
              {showNA && (
                <div className="fd-addfix-row">
                  <div className="fd-field fd-grow"><label className="fd-flabel">Why does this finding not apply? (required)</label>
                    <input value={just} onChange={e => setJust(e.target.value)} placeholder="e.g. There is no wireless network in this plant" /></div>
                  <button className="fd-btn fd-btn-primary" disabled={busy || !just.trim()}
                    onClick={async () => { if (await patch({ status: 'not_applicable', justification: just })) setShowNA(false); }}>Mark not applicable</button>
                  <button className="fd-btn" onClick={() => setShowNA(false)}>Cancel</button>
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
  const location = useLocation();
  const questionContext = location.state?.source === 'checklist-question' ? location.state : null;
  const { user, canEdit } = useAuth();
  const [audit, setAudit] = useState(null);
  const [items, setItems] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(Boolean(questionContext));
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
    ['all', 'All findings', stats.all, 'slate'],
    ['open', 'Open', stats.open, 'blue'],
    ['in_remediation', 'Being fixed', stats.in_remediation, 'amber'],
    ['closed', 'Closed', stats.closed, 'green'],
    ['overdue', 'Has overdue fix', stats.overdue, 'red'],
  ];

  return (
    <div className="page fd-page">
      <Navbar title="Findings & Remediation" />
      <div className="content animate-fade-up fd-root">
        <div className="fd-header">
          <div className="fd-header-text">
            <p className="fd-label">{audit?.client || 'Audit'}</p>
            <h1 className="fd-title">{audit?.title || 'Findings'}</h1>
          </div>
          <div className="fd-header-actions">
            <button className="fd-btn" onClick={() => navigate(`/audits/${id}/summary`)}>Summary</button>
            {!readOnly && <button className="fd-btn" onClick={() => { setGenOpen(o => !o); setGenMsg(''); }}>Create from “No” answers</button>}
            {!readOnly && <button className="fd-btn fd-btn-primary" onClick={() => setShowForm(true)}>+ New finding</button>}
          </div>
        </div>

        {audit?.is_archived && (
          <div className="fd-banner fd-banner-warn" data-testid="archived-banner">
            This audit is archived — a read-only historical record. Findings and fixes can no longer be changed.
          </div>
        )}
        {error && <div className={`${ERR_BOX} fd-mb`}>{error}</div>}

        {/* How it works */}
        {showHelp ? (
          <div className="fd-help" data-testid="findings-help">
            <div className="fd-help-head">
              <div>
                <h2 className="fd-h2">How this page works</h2>
                <p className="fd-help-lead">A <strong>finding</strong> is a problem the audit found. A <strong>fix</strong> (also called a remediation action) is a task to correct it.</p>
              </div>
              <button className="fd-btn fd-btn-sm" onClick={hideHelp}>Hide</button>
            </div>
            <ol className="fd-steps">
              {[['1', 'Record the problem', 'Add a finding with a severity — or create drafts automatically from every “No” answer.'],
                ['2', 'Plan the fixes', 'Open a finding and add fixes: what to do, who will do it, and the due date.'],
                ['3', 'Close it', 'Mark each fix Closed when done. Then close the finding. Late fixes show as OVERDUE.']].map(([n, t, d]) => (
                <li key={n}>
                  <span className="fd-step-num" aria-hidden="true">{n}</span>
                  <span><strong>{t}.</strong> <span className="fd-step-desc">{d}</span></span>
                </li>))}
            </ol>
          </div>
        ) : (
          <button className="fd-link fd-mb" onClick={() => { setShowHelp(true); try { localStorage.removeItem('findingsHelpHidden'); } catch { /* ignore */ } }}>
            How does this page work?
          </button>
        )}

        {/* Create from "No" answers */}
        {genOpen && !readOnly && (
          <div className="fd-card fd-gen">
            <p className="fd-text">This creates one draft finding for every requirement you answered <strong>No</strong> that does not have a finding yet. Choose the severity to give them; you can change each one afterwards.</p>
            <div className="fd-row">
              <select className="fd-w-44" value={genSev} onChange={e => setGenSev(e.target.value)} aria-label="Severity for new findings">
                {SEVERITIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <button className="fd-btn fd-btn-primary" onClick={generate}>Create drafts</button>
              <button className="fd-btn" onClick={() => setGenOpen(false)}>Close</button>
            </div>
            {genMsg && <p className="fd-text" role="status">{genMsg}</p>}
          </div>
        )}

        {/* Status tiles (click to filter) */}
        <div className="fd-tiles" role="group" aria-label="Filter by progress">
          {tiles.map(([k, label, n, tone]) => (
            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
              className={`fd-tile ${view === k ? 'is-active' : ''}`}>
              <div className={`fd-tile-n fd-tone-${tone}`}>{n}</div>
              <div className="fd-tile-label">{label}</div>
            </button>))}
        </div>

        <div className="fd-filters">
          <input className="fd-w-64" placeholder="Search findings…" aria-label="Search findings" value={filters.search}
            onChange={e => setFilters(f => ({ ...f, search: e.target.value }))} />
          <select className="fd-w-48" aria-label="Filter by severity" value={filters.severity} onChange={e => setFilters(f => ({ ...f, severity: e.target.value }))}>
            <option value="">Any severity</option>{SEVERITIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {(view !== 'all' || filters.search || filters.severity) && (
            <button className="fd-link" onClick={() => { setView('all'); setFilters({ search: '', severity: '' }); }}>Show all</button>)}
          <span className={`${HINT} fd-push`}>Showing {shown.length} of {items.length}</span>
        </div>

        {showForm && <div className="fd-mb"><FindingForm requirements={requirements} saving={saving} error={formErr}
          initial={questionContext ? { title: questionContext.questionRef ? `${questionContext.questionRef} — ${questionContext.questionTitle}` : questionContext.questionTitle, observation: questionContext.questionText, requirement: questionContext.requirementId || '' } : undefined}
          onCancel={() => setShowForm(false)} onSave={create} /></div>}

        {loading ? <div className="fd-loading"><span className="spinner" /> Loading…</div>
          : items.length === 0 ? (
            <div className="fd-card fd-empty">
              <p className="fd-empty-title">No findings yet.</p>
              <p className={HINT}>{readOnly ? 'Nothing has been recorded for this audit.' : 'Click “+ New finding”, or “Create from “No” answers” to start from your audit answers.'}</p>
            </div>)
          : shown.length === 0 ? <div className="fd-card fd-empty"><p className={HINT}>No findings match this filter.</p></div>
          : <div className="fd-list">{shown.map(f =>
              <FindingCard key={f.id} f={f} readOnly={readOnly} userId={user?.id} reload={load} requirements={requirements} base={base}
                defaultOpen={shown.length === 1} />)}</div>}
      </div>
    </div>
  );
}