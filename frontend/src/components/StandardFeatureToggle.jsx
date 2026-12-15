/**
 * StandardFeatureToggle.jsx — Phase 1 per-standard ML/SL switches (admin only).
 *
 * PATCHes /types/:id/ with { features: { ml_enabled, sl_enabled } }.
 * Helper text explains ML1–ML4. SL toggle is present but Phase 2 work
 * (zones, 3-3/4-2 bank) is not active yet — enabling it only exposes the
 * flag; the audit flow stays unchanged until Phase 2.
 */
import { useState } from 'react';
import api, { apiErrMsg } from '../api/axios';

export default function StandardFeatureToggle({ type, onUpdated, compact = false }) {
  const [ml, setMl] = useState(!!type?.features?.ml_enabled);
  const [sl, setSl] = useState(!!type?.features?.sl_enabled);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  const save = async (nextMl, nextSl) => {
    setSaving(true); setErr(''); setOk('');
    try {
      const r = await api.patch(`/types/${type.id}/`, {
        features: { ...(type.features || {}), ml_enabled: nextMl, sl_enabled: nextSl },
      });
      setMl(!!r.data?.features?.ml_enabled);
      setSl(!!r.data?.features?.sl_enabled);
      setOk('Saved.');
      onUpdated && onUpdated(r.data);
    } catch (e) {
      setErr(apiErrMsg(e));
      setMl(!!type?.features?.ml_enabled);
      setSl(!!type?.features?.sl_enabled);
    } finally {
      setSaving(false);
    }
  };

  const row = (label, hint, value, setValue, other) => (
    <label className={`flex ${compact ? 'items-center gap-2' : 'items-start gap-2.5'} text-xs`}>
      <input type="checkbox" checked={value} disabled={saving}
        onChange={e => { setValue(e.target.checked); save(label === 'Maturity Level (ML)' ? e.target.checked : ml, label === 'Security Level (SL)' ? e.target.checked : sl); }}
        className="mt-0.5 accent-violet-600 w-3.5 h-3.5" />
      <span>
        <span className="font-semibold text-gray-800 dark:text-gray-100">{label}</span>
        {!compact && <span className="block font-normal text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">{hint}</span>}
      </span>
    </label>
  );

  return (
    <div className={`rounded-lg border border-gray-200 bg-gray-50/60 px-3 py-2.5 dark:bg-gray-800 dark:border-gray-700 ${compact ? '' : 'flex flex-col gap-2'}`}>
      <div className="text-[10px] font-bold tracking-[.1em] uppercase text-gray-400 dark:text-gray-500">Assessment features</div>
      {row('Maturity Level (ML)',
        'Per-requirement ML0–ML4 with evidence gating (ML1 Initial · ML2 Managed · ML3 Defined/Practiced · ML4 Improving). Applies to 2-4 / 2-1 banks.',
        ml, setMl, sl)}
      {row('Security Level (SL)',
        'Phase 2 — per zone/conduit FR1–FR7 vectors. Flag only; zone UI arrives in Phase 2.',
        sl, setSl, ml)}
      {err && <p className="text-[11px] text-red-600 dark:text-red-400">{err}</p>}
      {ok && <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{ok}</p>}
    </div>
  );
}
