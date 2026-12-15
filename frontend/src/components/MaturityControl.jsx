/**
 * MaturityControl.jsx — Phase 1 ML control for one requirement group.
 *
 * Segmented 0/1/2/3/4 + N/A, target chip (inherits audit default,
 * overridable), rationale box, live evidence-gate hint, suggested ML and
 * warnings. Read-only for `view` access. Theme-aware via Tailwind dark:.
 */
import { useEffect, useState } from 'react';
import api, { apiErrMsg } from '../api/axios';
import HelpTip from './HelpTip';
import LevelGuideModal from './LevelGuide';
import { EVIDENCE_KINDS, HELP, ML_LEVELS } from '../content/guidance';

export const ML_DEFS = {
  0: 'Not addressed',
  1: 'Initial — performed ad hoc, undocumented',
  2: 'Managed — written, approved, issued procedures + trained personnel',
  3: 'Defined/Practiced — documented process practiced, repeatable over time',
  4: 'Improving — metrics show effectiveness/improvement, process improved',
};

export const EVIDENCE_KIND_LABELS = {
  '': 'Unspecified',
  procedure: 'Procedure / policy / training',
  record: 'Operating record',
  metric: 'Metric / analysis / improvement',
};

export function gateHintFor(ml, missing) {
  if (ml == null || ml <= 1) return '';
  if (!missing || missing.length === 0) return `Gate satisfied for ML${ml}.`;
  if (ml >= 4) return 'ML4 needs Procedure + Operating record + Metric / analysis.';
  if (ml >= 3) return 'ML3 needs a Procedure and an Operating record attached.';
  return 'ML2 needs a Procedure / policy / training attached.';
}

export default function MaturityControl({
  checklistId, requirement, record, defaultTarget, readOnly, onSaved,
}) {
  const reqId = requirement?.id;
  const [ml, setMl] = useState(record?.ml_achieved ?? null);
  const [na, setNa] = useState(!!record?.not_applicable);
  const [target, setTarget] = useState(record?.ml_target ?? null);
  const [rationale, setRationale] = useState(record?.rationale ?? '');
  const [overrideReason, setOverrideReason] = useState(record?.override_reason ?? '');
  // Decision basis — ML / Target-SL decisions are made from client input
  const [source, setSource]   = useState(record?.decision_source ?? '');
  const [contact, setContact] = useState(record?.client_contact ?? '');
  const [inputNote, setInputNote] = useState(record?.client_input_note ?? '');
  const [slTarget, setSlTarget]   = useState(record?.sl_target ?? null);
  const [saving, setSaving] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  // The saved record can arrive (or change) after first render — e.g. maturity data loads asynchronously, or the
  // control moves under another question. Re-sync the form from the SAVED values only when those values change,
  // so unsaved edits are never overwritten while the user is typing.
  const savedSig = JSON.stringify([record?.ml_achieved ?? null, record?.ml_target ?? null, !!record?.not_applicable,
    record?.rationale ?? '', record?.override_reason ?? '', record?.decision_source ?? '', record?.client_contact ?? '',
    record?.client_input_note ?? '', record?.sl_target ?? null]);
  useEffect(() => {
    setMl(record?.ml_achieved ?? null); setNa(!!record?.not_applicable); setTarget(record?.ml_target ?? null);
    setRationale(record?.rationale ?? ''); setOverrideReason(record?.override_reason ?? '');
    setSource(record?.decision_source ?? ''); setContact(record?.client_contact ?? '');
    setInputNote(record?.client_input_note ?? ''); setSlTarget(record?.sl_target ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedSig]);

  const effTarget = target ?? defaultTarget ?? null;
  const gateMissing = record?.gate_missing || [];
  const suggested = record?.suggested_ml;

  const save = async () => {
    if (readOnly || saving) return;
    setSaving(true); setErr(''); setOk('');
    try {
      await api.put(`/checklists/${checklistId}/maturity/${reqId}/`, {
        ml_achieved: na ? null : ml,
        ml_target: target,
        not_applicable: na,
        rationale,
        override_reason: overrideReason,
        decision_source: source,
        client_contact: contact,
        client_input_note: inputNote,
        sl_target: slTarget,
      });
      setOk('Saved.');
      onSaved && onSaved();
    } catch (e) {
      setErr(apiErrMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const levels = [0, 1, 2, 3, 4];

  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-3 dark:bg-violet-500/5 dark:border-violet-500/20">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[11px] font-bold tracking-[.08em] uppercase text-violet-700 dark:text-violet-300">
          Maturity {requirement?.label || requirement?.code || `#${reqId}`}
        </span>
        <HelpTip title={HELP.ml.title} body={HELP.ml.body} more={HELP.ml.more} onMore={() => setGuideOpen(true)} />
        <button type="button" onClick={() => setGuideOpen(true)}
          className="text-[11px] text-blue-600 underline underline-offset-2 dark:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded">
          Level guide
        </button>
        {effTarget != null && (
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white border border-violet-200 text-violet-700 dark:bg-gray-800 dark:border-violet-500/25 dark:text-violet-300" title={target != null ? 'Per-requirement target override' : 'Inherits audit default target'}>
            Target ML{effTarget}{target == null ? ' (audit default)' : ''}
          </span>
        )}
        {suggested != null && (
          <span className="text-[11px] text-gray-500 dark:text-gray-400" title="Suggested ML from answers + evidence (display only, never auto-saved)">
            Suggested: ML{suggested}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 mt-2 flex-wrap" role="group" aria-label={`Maturity level for ${requirement?.label || reqId}`}>
        {levels.map(l => (
          <button key={l} type="button" disabled={readOnly || na}
            onClick={() => { setMl(l); setOk(''); setErr(''); }}
            title={`ML${l}: ${ML_DEFS[l]}`} aria-pressed={ml === l && !na}
            aria-label={`ML${l}, ${ML_LEVELS[l].name}`}
            className={`min-w-[42px] px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
              ml === l && !na
                ? 'bg-violet-600 text-white border-violet-600 dark:bg-violet-500 dark:border-violet-500'
                : 'bg-white text-gray-700 border-gray-200 hover:border-violet-400 hover:text-violet-700 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700 dark:hover:border-violet-500'
            } ${readOnly || na ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
            {l}
          </button>
        ))}
        <button type="button" disabled={readOnly}
          onClick={() => { setNa(v => !v); setOk(''); setErr(''); }}
          title="Not applicable — excluded from ML scores and aggregates"
          className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
            na ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-200 hover:border-blue-400 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700'
          } ${readOnly ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
          N/A
        </button>
        {!readOnly && (ml != null || na) && (
          <button type="button" onClick={() => { setMl(null); setNa(false); setOk(''); setErr(''); }}
            className="text-[11px] text-gray-500 dark:text-gray-400 hover:text-gray-600 underline underline-offset-2 bg-transparent border-none cursor-pointer dark:hover:text-gray-200">
            Clear
          </button>
        )}
      </div>
      <p className="text-[11px] text-gray-500 mt-1.5 dark:text-gray-400">
        {na ? 'Excluded from ML scoring (N/A).' : ml != null ? `ML${ml}: ${ML_DEFS[ml]}` : 'Not yet assessed.'}
        {!na && ml != null && ml >= 2 && (
          <> <span className="font-semibold">{gateHintFor(ml, gateMissing)}</span>
            {gateMissing.length > 0 && <> Missing: <span className="font-semibold text-amber-700 dark:text-amber-400">{gateMissing.join(', ')}</span>. Attach it or give an override reason.</>}</>
        )}
      </p>

      {!na && ml != null && (
        <div className="mt-1.5">
          <button type="button" aria-expanded={whyOpen} onClick={() => setWhyOpen(v => !v)}
            className="text-[11px] font-semibold text-violet-700 underline underline-offset-2 dark:text-violet-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded">
            {whyOpen ? 'Hide' : 'Why'} ML{ml} — {ML_LEVELS[ml].name}?
          </button>
          {whyOpen && (
            <div className="mt-1 rounded-lg bg-white/70 dark:bg-gray-800/60 border border-violet-200 dark:border-violet-500/20 p-2.5 text-[12px] leading-relaxed text-gray-700 dark:text-gray-200" data-testid="why-level">
              <p><strong>Choose it when:</strong> {ML_LEVELS[ml].selectWhen}</p>
              <p className="mt-1"><strong>Look for:</strong> {ML_LEVELS[ml].evidence.join('; ')}.</p>
              {ML_LEVELS[ml].evidenceKind && <p className="mt-1"><strong>Needs in ICAT:</strong> attached evidence of type {EVIDENCE_KINDS[ML_LEVELS[ml].evidenceKind].label}{ml >= 3 ? ' (and the lower types)' : ''}.</p>}
              <p className="mt-1"><strong>Stops a higher level:</strong> {ML_LEVELS[ml].blockers}</p>
              <p className="mt-1 text-gray-500 dark:text-gray-400">Example (illustrative): {ML_LEVELS[ml].example}</p>
            </div>
          )}
        </div>
      )}
      <LevelGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} tab="ml" highlight={ml} />

      {!readOnly && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
            <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
              Target override (1–4, blank = audit default)
              <select value={target ?? ''} onChange={e => setTarget(e.target.value === '' ? null : Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100">
                <option value="">Audit default{defaultTarget != null ? ` (ML${defaultTarget})` : ''}</option>
                {[1, 2, 3, 4].map(t => <option key={t} value={t}>ML{t}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
              Override reason (required to bypass the evidence gate)
              <input value={overrideReason} onChange={e => setOverrideReason(e.target.value)}
                placeholder="Why is the gate bypassed?"
                className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100" />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2" data-testid="decision-basis">
            <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
              <span className="flex items-center gap-1">Target Security Level (SL-T) <HelpTip title={HELP.slTarget.title} body={HELP.slTarget.body} more={HELP.slTarget.more} /></span>
              <select value={slTarget ?? ''} onChange={e => setSlTarget(e.target.value === '' ? null : Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100">
                <option value="">Not set</option>
                {[0, 1, 2, 3, 4].map(t => <option key={t} value={t}>SL {t}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
              <span className="flex items-center gap-1">Decision based on <HelpTip title={HELP.decisionSource.title} body={HELP.decisionSource.body} more={HELP.decisionSource.more} /></span>
              <select value={source} onChange={e => setSource(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100">
                <option value="">Not recorded</option>
                <option value="client_input">Client input</option>
                <option value="document_review">Document review</option>
                <option value="interview">Interview</option>
                <option value="observation">Site observation</option>
                <option value="assessor_judgement">Assessor judgement</option>
              </select>
            </label>
            <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
              Client contact
              <input value={contact} onChange={e => setContact(e.target.value)} placeholder="Name / role"
                className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100" />
            </label>
          </div>
          <label className="block text-[11px] font-semibold text-gray-600 mt-2 dark:text-gray-300">
            Client input (what the client said / provided)
            <textarea value={inputNote} onChange={e => setInputNote(e.target.value)} rows={2}
              className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100" />
          </label>
          <label className="block text-[11px] font-semibold text-gray-600 mt-2 dark:text-gray-300">
            <span className="flex items-center gap-1">Rationale (required when ML is set) <HelpTip title={HELP.rationale.title} body={HELP.rationale.body} more={HELP.rationale.more} /></span>
            <textarea value={rationale} onChange={e => setRationale(e.target.value)} rows={2}
              placeholder="What evidence justifies this ML? (procedure / record / metric)"
              className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100" />
          </label>
          {err && <p role="alert" className="text-xs text-red-600 mt-1.5 dark:text-red-400">{err}</p>}
          {ok && <p role="status" className="text-xs text-emerald-600 mt-1.5 dark:text-emerald-400">✓ {ok} Result updates on the audit summary.</p>}
          <div className="mt-2">
            <button type="button" onClick={save} disabled={saving}
              className="btn-primary text-xs py-1.5 px-3.5">
              {saving ? 'Saving…' : 'Save ML'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
