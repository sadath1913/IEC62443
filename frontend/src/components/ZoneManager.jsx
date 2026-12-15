/**
 * ZoneManager.jsx — Phase 2 zone/conduit management under a company.
 *
 * List, create, edit (SL-T vector with 7 selectors, optional SL-C,
 * rationale) and delete zones. Delete is blocked while checklists
 * reference the zone (backend 400). Viewer = read-only.
 */
import { useCallback, useEffect, useState } from 'react';
import api, { apiErrMsg } from '../api/axios';
import SlVectorEditor from './SlVectorEditor';

const emptyForm = () => ({
  name: '', kind: 'zone', description: '',
  sl_t: {}, sl_c: {}, sl_t_rationale: '',
});

function ZoneForm({ initial, saving, error, onSubmit, onCancel, submitLabel }) {
  const [form, setForm] = useState(initial || emptyForm());
  useEffect(() => { setForm(initial || emptyForm()); }, [initial]);
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));
  return (
    <form
      onSubmit={e => { e.preventDefault(); onSubmit(form); }}
      className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-gray-50/60 px-4 py-3.5
                 dark:bg-gray-800 dark:border-gray-700">
      {error && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-700 dark:text-red-400">{error}</div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs font-semibold text-gray-600 dark:text-gray-300">
          Name <span className="text-red-700 dark:text-red-400">*</span>
          <input
            value={form.name} onChange={e => set('name', e.target.value)}
            placeholder="e.g. Control network"
            className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm
                       dark:bg-gray-900 dark:border-gray-700 dark:text-gray-100" />
        </label>
        <label className="text-xs font-semibold text-gray-600 dark:text-gray-300">
          Kind
          <select
            value={form.kind} onChange={e => set('kind', e.target.value)}
            className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm
                       dark:bg-gray-900 dark:border-gray-700 dark:text-gray-100">
            <option value="zone">Zone</option>
            <option value="conduit">Conduit</option>
          </select>
        </label>
      </div>
      <label className="text-xs font-semibold text-gray-600 dark:text-gray-300">
        Description
        <input
          value={form.description} onChange={e => set('description', e.target.value)}
          placeholder="Optional scope note"
          className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm
                     dark:bg-gray-900 dark:border-gray-700 dark:text-gray-100" />
      </label>
      <div>
        <div className="text-xs font-semibold text-gray-600 mb-1.5 dark:text-gray-300">
          SL-T targets <span className="font-normal text-gray-500 dark:text-gray-400">(from the 3-2 risk assessment)</span>
        </div>
        <SlVectorEditor value={form.sl_t} onChange={v => set('sl_t', v)} idPrefix="zone-slt" />
      </div>
      <div>
        <div className="text-xs font-semibold text-gray-600 mb-1.5 dark:text-gray-300">
          SL-C capability <span className="font-normal text-gray-500 dark:text-gray-400">(optional, vendor/system declared)</span>
        </div>
        <SlVectorEditor value={form.sl_c} onChange={v => set('sl_c', v)} idPrefix="zone-slc" />
      </div>
      <label className="text-xs font-semibold text-gray-600 dark:text-gray-300">
        SL-T rationale <span className="font-normal text-gray-500 dark:text-gray-400">(link to the 3-2 risk assessment outcome)</span>
        <textarea
          value={form.sl_t_rationale} onChange={e => set('sl_t_rationale', e.target.value)}
          rows={2} placeholder="e.g. Risk assessment RA-2026-04, §3.2"
          className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm
                     dark:bg-gray-900 dark:border-gray-700 dark:text-gray-100" />
      </label>
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" className="btn btn-ghost px-3 py-1.5 text-sm" onClick={onCancel}>Cancel</button>
        )}
        <button type="submit" className="btn btn-primary px-3 py-1.5 text-sm" disabled={saving}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

function vectorSummary(vec) {
  const parts = [];
  for (let fr = 1; fr <= 7; fr++) {
    const v = vec?.[`FR${fr}`];
    if (v != null) parts.push(`FR${fr}:${v}`);
  }
  return parts.length ? parts.join(' ') : 'no targets';
}

export default function ZoneManager({ companyId, readOnly = false, onChanged }) {
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const load = useCallback(() => {
    if (!companyId) return;
    setLoading(true); setError('');
    api.get(`/companies/${companyId}/zones/`)
      .then(r => setZones(Array.isArray(r.data) ? r.data : []))
      .catch(err => setError(apiErrMsg(err)))
      .finally(() => setLoading(false));
  }, [companyId]);

  useEffect(() => { load(); }, [load]);

  // Live refresh when a zone changes elsewhere.
  useEffect(() => {
    const onChangedEvt = (e) => {
      if (e?.detail?.event !== 'zone.updated') return;
      load();
    };
    window.addEventListener('icat:audit-changed', onChangedEvt);
    return () => window.removeEventListener('icat:audit-changed', onChangedEvt);
  }, [load]);

  const notify = (rows) => { onChanged && onChanged(rows); };

  const handleCreate = async (form) => {
    setSaving(true); setFormErr('');
    try {
      const r = await api.post(`/companies/${companyId}/zones/`, {
        name: form.name.trim(), kind: form.kind, description: form.description.trim(),
        sl_t: form.sl_t, sl_c: form.sl_c, sl_t_rationale: form.sl_t_rationale.trim(),
      });
      const rows = [...zones, r.data];
      setZones(rows);
      setShowNew(false);
      notify(rows);
    } catch (err) {
      setFormErr(apiErrMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (form) => {
    if (!editing) return;
    setSaving(true); setFormErr('');
    try {
      const r = await api.patch(`/zones/${editing.id}/`, {
        name: form.name.trim(), kind: form.kind, description: form.description.trim(),
        sl_t: form.sl_t, sl_c: form.sl_c, sl_t_rationale: form.sl_t_rationale.trim(),
      });
      const rows = zones.map(z => (z.id === editing.id ? r.data : z));
      setZones(rows);
      setEditing(null);
      notify(rows);
    } catch (err) {
      setFormErr(apiErrMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (zone) => {
    const refs = zone.checklist_count || 0;
    if (!window.confirm(
      refs > 0
        ? `Zone "${zone.name}" is referenced by ${refs} checklist(s) and cannot be deleted.`
        : `Delete zone "${zone.name}"? This cannot be undone.`)) return;
    if (refs > 0) return;
    try {
      await api.delete(`/zones/${zone.id}/`);
      const rows = zones.filter(z => z.id !== zone.id);
      setZones(rows);
      notify(rows);
    } catch (err) {
      setError(apiErrMsg(err));
    }
  };

  if (!companyId) return null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
          Zones & conduits ({zones.length})
        </h3>
        <div className="flex-1" />
        {!readOnly && !showNew && (
          <button className="btn btn-secondary px-3 py-1.5 text-xs" onClick={() => { setShowNew(true); setFormErr(''); }}>
            + New zone / conduit
          </button>
        )}
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400 -mt-1">
        SL is assessed per zone/conduit as an FR1–FR7 vector. One SL checklist is created per zone in an audit group.
      </p>
      {error && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-700 dark:text-red-400">{error}</div>
      )}
      {showNew && !readOnly && (
        <ZoneForm saving={saving} error={formErr} onSubmit={handleCreate}
          onCancel={() => setShowNew(false)} submitLabel="Create zone" />
      )}
      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-gray-500 dark:text-gray-400">
          <span className="spinner" /> Loading zones…
        </div>
      ) : zones.length === 0 && !showNew ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 italic">No zones or conduits yet{readOnly ? '.' : ' — create one above.'}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {zones.map(z => (
            <div key={z.id}>
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3
                              dark:bg-gray-800 dark:border-gray-700">
                <span className={`font-mono text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded border flex-shrink-0 ${
                  z.kind === 'conduit'
                    ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-400/10 dark:text-teal-400 dark:border-teal-400/25'
                    : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/25'
                }`}>
                  {z.kind || 'zone'}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-gray-900 truncate dark:text-gray-100">{z.name}</div>
                  <div className="font-mono text-[11px] text-gray-500 dark:text-gray-400 truncate" title={vectorSummary(z.sl_t)}>
                    SL-T: {vectorSummary(z.sl_t)}
                  </div>
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button className="btn btn-ghost px-2 py-1 text-xs"
                      onClick={() => { setEditing(z); setShowNew(false); setFormErr(''); }}>
                      Edit
                    </button>
                    <button className="btn btn-ghost px-2 py-1 text-xs hover:text-red-600 dark:hover:text-red-400"
                      title={z.checklist_count > 0 ? `Referenced by ${z.checklist_count} checklist(s) — cannot delete` : 'Delete zone'}
                      onClick={() => handleDelete(z)}>
                      Delete
                    </button>
                  </div>
                )}
              </div>
              {editing?.id === z.id && !readOnly && (
                <div className="mt-2">
                  <ZoneForm
                    initial={{
                      name: z.name, kind: z.kind || 'zone', description: z.description || '',
                      sl_t: z.sl_t || {}, sl_c: z.sl_c || {},
                      sl_t_rationale: z.sl_t_rationale || '',
                    }}
                    saving={saving} error={formErr} onSubmit={handleUpdate}
                    onCancel={() => setEditing(null)} submitLabel="Save zone" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
