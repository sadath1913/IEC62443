/**
 * Create.jsx — Step 3 of "Conduct Audit" flow (or standalone from TypeBuilder)
 */
import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import SlVectorEditor from '../components/SlVectorEditor';
import HelpTip from '../components/HelpTip';
import { HELP } from '../content/guidance';
import api, { apiErrMsg } from '../api/axios';
import { getTypeDraft, clearTypeDraft } from './SelectType';
import { getCompanyDraft, clearCompanyDraft } from './SelectCompany';

const today = () => new Date().toISOString().split('T')[0];

export default function Create() {
  const { user, isAdmin } = useAuth();
  const navigate  = useNavigate();
  const [params]  = useSearchParams();

  const preSubtypeId    = params.get('subtype_id');
  const preSubtypeLabel = params.get('subtype_label') || '';
  const preTypeLabel    = params.get('type_label')    || '';
  const hasShortcut     = Boolean(preSubtypeId);

  const [typeDraft, setTypeDraft] = useState(null);
  const company = getCompanyDraft();

  // Site records belong to the selected Company. Existing companies can select
  // one of their saved Sites; new companies (or companies adding a Site) can
  // provide a Site name for the existing backend audit-start workflow.
  const companySites = Array.isArray(company?.company?.sites)
    ? company.company.sites
    : (Array.isArray(company?.sites) ? company.sites : []);
  const [selectedSiteId, setSelectedSiteId] = useState(
    company?.company_id && companySites.length ? String(companySites[0].id) : ''
  );
  const [newSiteName, setNewSiteName] = useState(
    !company?.company_id ? (company?.site_name || company?.site || '') : ''
  );

  useEffect(() => {
    if (hasShortcut) return;
    const draft = getTypeDraft();
    if (!draft) { navigate('/audit/checklists', { replace: true }); return; }
    setTypeDraft(draft);
  }, [hasShortcut, navigate]);

  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');
  const [form,   setForm]   = useState({ title: '', client: '', date: today(), remarks: '',
    system_name: '', business_unit: '', audit_cycle: '', domain: '', site: '' });
  const set = (f, v) => setForm(p => ({ ...p, [f]: v }));

  const [auditors, setAuditors]           = useState([]);
  const [selectedAuditors, setSelectedAuditors] = useState([]);
  useEffect(() => {
    if (!isAdmin) return;
    api.get('/users/', { params: { role: 'auditor', status: 'active' } })
      .then(r => setAuditors(r.data))
      .catch(() => {});
  }, [isAdmin]);
  const toggleAuditor = (id) => setSelectedAuditors(p =>
    p.includes(id) ? p.filter(x => x !== id) : [...p, id]);

  // ── Phase 2 (SL): zones for SL-enabled subtypes ──────────────────────────
  const needsZones = !hasShortcut && (typeDraft?.selections || []).some(s => s.sl);
  const [zones, setZones]               = useState([]);
  const [zonesLoading, setZonesLoading] = useState(false);
  const [zonesErr, setZonesErr]         = useState('');
  const [pickedZones, setPickedZones]   = useState([]);
  const [newZones, setNewZones]         = useState([]);
  const [zoneDraft, setZoneDraft]       = useState({ name: '', kind: 'zone', description: '', sl_t: {}, sl_c: {}, sl_t_rationale: '' });
  useEffect(() => {
    if (!needsZones || !company?.company_id) return;
    setZonesLoading(true); setZonesErr('');
    api.get(`/companies/${company.company_id}/zones/`)
      .then(r => setZones(Array.isArray(r.data) ? r.data : []))
      .catch(err => setZonesErr(apiErrMsg(err)))
      .finally(() => setZonesLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsZones, company?.company_id]);
  const toggleZone = (id) => setPickedZones(p =>
    p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
  const addNewZone = () => {
    if (!zoneDraft.name.trim()) { setZonesErr('New zone needs a name.'); return; }
    setZonesErr('');
    setNewZones(p => [...p, { ...zoneDraft, name: zoneDraft.name.trim() }]);
    setZoneDraft({ name: '', kind: 'zone', description: '', sl_t: {}, sl_c: {}, sl_t_rationale: '' });
  };

  const typeLabel    = hasShortcut ? preTypeLabel    : (typeDraft?.checklist_type || '');
  const subtypeLabel = hasShortcut ? preSubtypeLabel : (typeDraft?.subtype        || '');
  const subtypeObj   = hasShortcut ? (parseInt(preSubtypeId, 10) || null) : (typeDraft?.subtype_obj || null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.title.trim())  { setError('Title is required.'); return; }
    if (!hasShortcut && !company) { navigate('/audit/new'); return; }
    if (hasShortcut && !form.client.trim()) { setError('Client name is required.'); return; }
    if (!form.date) { setError('Date is required.'); return; }
    if (needsZones && pickedZones.length + newZones.length === 0) {
      setError('SL-enabled checklists need at least one zone/conduit — pick one or create one below.');
      return;
    }

    setSaving(true);
    try {
      const selections = typeDraft?.selections?.length
        ? typeDraft.selections
        : (subtypeObj ? [{ id: subtypeObj, label: subtypeLabel, typeLabel }] : []);

      if (!hasShortcut && company) {
        const res = await api.post('/audits/start/', {
          company_id:   company.company_id || null,
          company_name: company.company_name,
          sector:       company.sector || '',
          site_id:      selectedSiteId || null,
          site_name:    selectedSiteId ? '' : newSiteName.trim(),
          title:        form.title.trim(),
          date:         form.date,
          remarks:      form.remarks.trim(),
          audit_site:   form.site.trim(),   // legacy dashboard/report tag; Site record is sent separately above
          system_name:  form.system_name.trim(),
          business_unit: form.business_unit.trim(),
          audit_cycle:  form.audit_cycle.trim(),
          domain:       form.domain.trim(),
          subtypes:     selections.map(x => x.id),
          auditor_ids:  selectedAuditors,
          ...(needsZones ? {
            zone_ids: pickedZones,
            new_zones: newZones.map(z => ({
              name: z.name, kind: z.kind, description: z.description || '',
              sl_t: z.sl_t || {}, sl_c: z.sl_c || {},
              sl_t_rationale: z.sl_t_rationale || '',
            })),
          } : {}),
        });
        clearTypeDraft(); clearCompanyDraft();
        const lists = (res.data.checklists || []);
        navigate(lists.length === 1
          ? `/questions/${lists[0].id}?mode=edit`
          : '/audits');
      } else {
        const res = await api.post('/checklists/', {
          title: form.title.trim(), client: form.client.trim(),
          date: form.date, remarks: form.remarks.trim(),
          site: form.site.trim(), system_name: form.system_name.trim(),
          business_unit: form.business_unit.trim(), audit_cycle: form.audit_cycle.trim(),
          domain: form.domain.trim(),
          checklist_type: typeLabel, subtype: subtypeLabel,
          subtype_obj: subtypeObj, responses: {}, is_complete: false,
          auditor_ids: selectedAuditors,
        });
        clearTypeDraft();
        navigate(`/questions/${res.data.id}?mode=edit`);
      }
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setSaving(false);
    }
  };

  if (!hasShortcut && !typeDraft) return null;

  const selections = typeDraft?.selections?.length
    ? typeDraft.selections
    : [{ id: 0, label: subtypeLabel, typeLabel }];

  return (
    <div className="page">
      <Navbar title="New Audit" />
      <div className="content animate-fade-up">
        <div className="mb-5">
          <p className="page-label">{hasShortcut ? 'New Audit' : 'Step 3 of 3'}</p>
          <h1 className="page-title !text-3xl">Enter Audit Details</h1>
        </div>

        {!hasShortcut && (
          <div className="steps">
            {[['Company', 'done'], ['Checklists', 'done'], ['Audit Details', 'active']].map(([label, state], i) => (
              <div key={label} className="contents">
                {i > 0 && <div className="step-line" />}
                <div className={`step ${state}`}>
                  <span>{state === 'done' ? '✓' : 3}</span>
                  {label}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Selected checklists banner */}
        <div className="flex items-start gap-3 px-4 py-3 mb-4 rounded-xl
                        bg-white/90 border border-slate-200/80 text-sm shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)] dark:bg-slate-800/80 dark:border-slate-700/70 dark:shadow-none">
          <svg className="text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" width="15" height="15" viewBox="0 0 15 15" fill="none">
            <rect x="1.5" y="1.5" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.4"/>
            <path d="M5 7.5l2 2 3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          <div className="flex-1 min-w-0">
            <strong className="text-gray-700 dark:text-gray-300">Checklists: </strong>
            {selections.map(sel => (
              <span key={sel.id} className="text-blue-700 dark:text-blue-400 mr-2">
                {sel.typeLabel ? `${sel.typeLabel} › ` : ''}{sel.label}
              </span>
            ))}
          </div>
          {!hasShortcut && (
            <button className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors flex-shrink-0"
              onClick={() => navigate('/audit/checklists')}>
              ← Change
            </button>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-6 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:bg-slate-800/80 dark:shadow-none">
          {error && (
            <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">{error}</div>
          )}
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="field">
                <label className="field-label" htmlFor="title">
                  Audit Title <span className="text-red-700 dark:text-red-400">*</span>
                </label>
                <input id="title" type="text" placeholder="e.g. IEC 62443 Assessment Q1 2026"
                  value={form.title} onChange={e => set('title', e.target.value)}
                  disabled={saving} autoFocus />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="client">
                  Company {hasShortcut && <span className="text-red-700 dark:text-red-400">*</span>}
                </label>
                <input id="client" type="text" placeholder="Client or project name"
                  value={hasShortcut ? form.client : (company?.company_name || '')}
                  onChange={e => set('client', e.target.value)}
                  readOnly={!hasShortcut} disabled={saving} />
              </div>
            </div>

            {!hasShortcut && (
              <div className="field">
                <label className="field-label" htmlFor="audit-site-record">Site / Plant</label>
                {companySites.length > 0 && (
                  <select
                    id="audit-site-record"
                    value={selectedSiteId}
                    onChange={e => {
                      setSelectedSiteId(e.target.value);
                      if (e.target.value) setNewSiteName('');
                    }}
                    disabled={saving}
                  >
                    <option value="">Add a new Site for this company</option>
                    {companySites.map(site => (
                      <option key={site.id} value={String(site.id)}>
                        {site.name}{site.location ? ` — ${site.location}` : ''}
                      </option>
                    ))}
                  </select>
                )}
                {!selectedSiteId && (
                  <input
                    id={companySites.length ? 'new-audit-site-name' : 'audit-site-record'}
                    type="text"
                    placeholder="Site / Plant name"
                    value={newSiteName}
                    onChange={e => setNewSiteName(e.target.value)}
                    disabled={saving}
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="field">
                <label className="field-label">Author</label>
                <input type="text" value={user?.username || ''} readOnly />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="date">
                  Date <span className="text-red-700 dark:text-red-400">*</span>
                </label>
                <input id="date" type="date" value={form.date}
                  onChange={e => set('date', e.target.value)} disabled={saving} />
              </div>
            </div>

            {isAdmin && (
              <div className="field">
                <label className="field-label">Assign Auditor(s)</label>
                {auditors.length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400">No active auditors found.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {auditors.map(a => (
                      <label key={a.id}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-sm cursor-pointer
                          ${selectedAuditors.includes(a.id)
                            ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
                            : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700/40'}`}>
                        <input type="checkbox" className="accent-blue-500"
                          checked={selectedAuditors.includes(a.id)}
                          onChange={() => toggleAuditor(a.id)} disabled={saving} />
                        {a.username}
                      </label>
                    ))}
                  </div>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Selected auditors get immediate edit access and will see this audit on their dashboard.
                </p>
              </div>
            )}

            {needsZones && (
              <div className="field">
                <label className="field-label">
                  Zones / conduits <span className="text-red-700 dark:text-red-400">*</span>
                  <span className="ml-1 font-normal text-gray-500 dark:text-gray-400">— one SL checklist is created per zone</span>
                </label>
                {zonesErr && (
                  <div className="mb-2 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-700 dark:text-red-400">{zonesErr}</div>
                )}
                {company?.company_id ? (
                  zonesLoading ? (
                    <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-2">
                      <span className="spinner" /> Loading zones…
                    </p>
                  ) : zones.length === 0 && newZones.length === 0 ? (
                    <p className="text-xs text-gray-500 dark:text-gray-400">No zones yet for this company — create one below.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {zones.map(z => (
                        <label key={z.id}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-sm cursor-pointer
                            ${pickedZones.includes(z.id)
                              ? 'border-teal-500 bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700/40'}`}>
                          <input type="checkbox" className="accent-teal-500"
                            checked={pickedZones.includes(z.id)}
                            onChange={() => toggleZone(z.id)} disabled={saving} />
                          {z.name}
                          <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">({z.kind})</span>
                        </label>
                      ))}
                    </div>
                  )
                ) : (
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    New company — zones will be created with it. Add at least one below.
                  </p>
                )}
                {newZones.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {newZones.map((z, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-teal-500 bg-teal-500/10 text-teal-700 dark:text-teal-300 text-sm">
                        {z.name} <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">({z.kind}, new)</span>
                        <button type="button" className="text-gray-500 dark:text-gray-400 hover:text-red-400 ml-1"
                          onClick={() => setNewZones(p => p.filter((_, j) => j !== i))} aria-label={`Remove ${z.name}`}>×</button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white/70 dark:bg-gray-800/60 p-3 flex flex-col gap-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <input type="text" placeholder="New zone name *"
                      value={zoneDraft.name} onChange={e => setZoneDraft(p => ({ ...p, name: e.target.value }))}
                      disabled={saving} />
                    <select value={zoneDraft.kind}
                      onChange={e => setZoneDraft(p => ({ ...p, kind: e.target.value }))}
                      disabled={saving}>
                      <option value="zone">Zone</option>
                      <option value="conduit">Conduit</option>
                    </select>
                  </div>
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">SL-T targets (from the 3-2 risk assessment)</div>
                  <SlVectorEditor value={zoneDraft.sl_t}
                    onChange={v => setZoneDraft(p => ({ ...p, sl_t: v }))} idPrefix="newzone-slt" />
                  <input type="text" placeholder="SL-T rationale (e.g. RA-2026-04 §3.2)"
                    value={zoneDraft.sl_t_rationale}
                    onChange={e => setZoneDraft(p => ({ ...p, sl_t_rationale: e.target.value }))}
                    disabled={saving} />
                  <div>
                    <button type="button" className="btn btn-secondary px-3 py-1.5 text-xs"
                      onClick={addNewZone} disabled={saving}>
                      + Add zone to this audit
                    </button>
                  </div>
                </div>
              </div>
            )}

            <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
              Tags are optional. They make it easier to filter dashboards, search and reports later.
              <HelpTip title={HELP.tags.title} body={HELP.tags.body} more={HELP.tags.more} />
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4" data-testid="audit-tag-fields">
              {[['site', 'Site / facility', 'e.g. Plant 1'],
                ['system_name', 'System', 'e.g. SCADA, DCS, SIS'],
                ['business_unit', 'Business unit', 'e.g. Refining'],
                ['audit_cycle', 'Audit cycle', 'e.g. 2026-H2'],
                ['domain', 'Domain', 'e.g. Network, Access control']].map(([k, label, ph]) => (
                <div className="field" key={k}>
                  <label className="field-label" htmlFor={`tag-${k}`}>{label}</label>
                  <input id={`tag-${k}`} type="text" placeholder={ph} value={form[k]}
                    onChange={e => set(k, e.target.value)} disabled={saving} />
                </div>))}
            </div>

            <div className="field">
              <label className="field-label" htmlFor="remarks">Remarks</label>
              <textarea id="remarks" rows={3}
                placeholder="Optional: scope, context, or additional notes…"
                value={form.remarks} onChange={e => set('remarks', e.target.value)}
                disabled={saving}
                className="resize-none" />
            </div>

            <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
              <button type="submit" className="btn btn-primary btn-full" disabled={saving}>
                {saving ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Creating…
                  </span>
                ) : 'Start Audit →'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
