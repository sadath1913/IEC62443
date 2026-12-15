/**
 * LevelGuide.jsx — Maturity / Security level reference.
 *  <LevelGuideModal open onClose tab="ml" highlight={2} />   popup, opened from the ⓘ buttons
 *  <LevelReference tab="sl" />                               inline version used by the Audit Guide page
 * Level numbers AND names are always printed — colour is decoration only.
 */
import { useEffect, useRef, useState } from 'react';
import {
  EVIDENCE_KINDS, FRS, ML_INTRO, ML_LEVELS, ML_SELECTION_STEPS, ML_VS_SL, SL_INTRO, SL_LEVELS,
} from '../content/guidance';

const TABS = [['ml', 'Maturity Level'], ['sl', 'Security Level'], ['compare', 'ML vs SL']];

function Row({ label, children }) {
  return <div className="text-sm"><dt className="font-semibold text-gray-900 dark:text-gray-100">{label}</dt><dd className="text-gray-700 dark:text-gray-300 mb-2">{children}</dd></div>;
}

export function MlLevelCard({ lv, highlight, defaultOpen }) {
  const [open, setOpen] = useState(Boolean(defaultOpen) || highlight === lv.level);
  const kind = lv.evidenceKind && EVIDENCE_KINDS[lv.evidenceKind];
  return (
    <div className={`rounded-lg border ${highlight === lv.level ? 'border-violet-500 ring-2 ring-violet-400/40' : 'border-gray-200 dark:border-gray-700'} bg-white dark:bg-gray-800`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className="w-full flex items-start gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg">
        <span className="shrink-0 rounded-md bg-violet-600 text-white text-xs font-bold px-2 py-1">ML{lv.level}</span>
        <span className="flex-1"><strong className="text-gray-900 dark:text-gray-100">{lv.name}</strong>
          <span className="block text-sm text-gray-600 dark:text-gray-300">{lv.meaning}</span></span>
        <span aria-hidden="true" className="text-gray-500 dark:text-gray-400">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <dl className="px-3 pb-3 pl-[4.2rem]">
          <Row label="What the organisation should show">{lv.demonstrate}</Row>
          <Row label="Evidence to look for">
            <ul className="list-disc pl-5">{lv.evidence.map(e => <li key={e}>{e}</li>)}</ul>
            {kind && <span className="block mt-1 text-xs">In ICAT, attach evidence of type <strong>{kind.label}</strong> to claim this level.</span>}
          </Row>
          <Row label="Example (illustrative)">{lv.example}</Row>
          <Row label="Choose this level when">{lv.selectWhen}</Row>
          <Row label="What stops a higher level">{lv.blockers}</Row>
        </dl>
      )}
    </div>
  );
}

export function SlLevelCard({ lv }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className="w-full flex items-start gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg">
        <span className="shrink-0 rounded-md bg-teal-600 text-white text-xs font-bold px-2 py-1">SL{lv.level}</span>
        <span className="flex-1"><strong className="text-gray-900 dark:text-gray-100">{lv.name}</strong>
          <span className="block text-sm text-gray-600 dark:text-gray-300">{lv.meaning}</span></span>
        <span aria-hidden="true" className="text-gray-500 dark:text-gray-400">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <dl className="px-3 pb-3 pl-[4.2rem]">
          <Row label="Threat considered">{lv.threat}</Row>
          <Row label="Choose this level when">{lv.selectWhen}</Row>
          <Row label="Evidence to look for"><ul className="list-disc pl-5">{lv.evidence.map(e => <li key={e}>{e}</li>)}</ul></Row>
          <Row label="Things to keep in mind">{lv.consider}</Row>
        </dl>
      )}
    </div>
  );
}

function MlTab({ highlight }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-gray-700 dark:text-gray-300">{ML_INTRO.short}</p>
      <ul className="list-disc pl-5 text-sm text-gray-700 dark:text-gray-300">{ML_INTRO.long.map(t => <li key={t}>{t}</li>)}</ul>
      <div className="flex flex-col gap-2">{ML_LEVELS.map(lv => <MlLevelCard key={lv.level} lv={lv} highlight={highlight} />)}</div>
      <div className="rounded-lg bg-violet-50 dark:bg-violet-500/10 p-3 text-sm">
        <strong>How to choose a level</strong>
        <ol className="list-decimal pl-5 mt-1">{ML_SELECTION_STEPS.map(s => <li key={s}>{s}</li>)}</ol>
      </div>
    </div>
  );
}

function SlTab() {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-gray-700 dark:text-gray-300">{SL_INTRO.short}</p>
      <ul className="list-disc pl-5 text-sm text-gray-700 dark:text-gray-300">{SL_INTRO.long.map(t => <li key={t}>{t}</li>)}</ul>
      <div className="rounded-lg bg-teal-50 dark:bg-teal-500/10 p-3 text-sm"><strong>How SL-A is calculated: </strong>{SL_INTRO.howCalculated}</div>
      <div className="flex flex-col gap-2">{SL_LEVELS.map(lv => <SlLevelCard key={lv.level} lv={lv} />)}</div>
      <h4 className="font-semibold text-gray-900 dark:text-gray-100 mt-2">The seven foundational requirements</h4>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Foundational requirements FR1 to FR7</caption>
          <thead><tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400"><th scope="col" className="py-1 pr-2">FR</th><th scope="col" className="pr-2">Name</th><th scope="col" className="pr-2">Asks</th><th scope="col">Example</th></tr></thead>
          <tbody>{FRS.map(f => (
            <tr key={f.code} className="border-t border-gray-200/60 dark:border-gray-700 align-top">
              <th scope="row" className="py-1 pr-2 font-semibold">{f.code} · {f.abbr}</th><td className="pr-2">{f.name}</td><td className="pr-2">{f.asks}</td><td>{f.example}</td>
            </tr>))}</tbody>
        </table>
      </div>
    </div>
  );
}

function CompareTab() {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Comparison of Maturity Level and Security Level</caption>
        <thead><tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400"><th scope="col" className="py-1 pr-2"> </th><th scope="col" className="pr-2">Maturity Level</th><th scope="col">Security Level</th></tr></thead>
        <tbody>{ML_VS_SL.map(r => (
          <tr key={r.aspect} className="border-t border-gray-200/60 dark:border-gray-700 align-top">
            <th scope="row" className="py-2 pr-3 font-semibold">{r.aspect}</th><td className="pr-3 py-2">{r.ml}</td><td className="py-2">{r.sl}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

export function LevelReference({ tab = 'ml', highlight }) {
  return tab === 'sl' ? <SlTab /> : tab === 'compare' ? <CompareTab /> : <MlTab highlight={highlight} />;
}

export default function LevelGuideModal({ open, onClose, tab: initialTab = 'ml', highlight }) {
  const [tab, setTab] = useState(initialTab);
  const panel = useRef(null);
  const opener = useRef(null);
  useEffect(() => { if (open) setTab(initialTab); }, [open, initialTab]);
  useEffect(() => {
    if (!open) return undefined;
    opener.current = document.activeElement;
    panel.current?.focus();
    const onKey = e => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panel.current) {                       // keep focus inside the dialog
        const f = panel.current.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; opener.current?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="levelguide-title" data-testid="levelguide"
        className="w-full sm:max-w-3xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-gray-50 dark:bg-gray-900 shadow-2xl focus:outline-none">
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-4 py-3">
          <h2 id="levelguide-title" className="flex-1 text-base font-semibold text-gray-900 dark:text-gray-100">Level guide</h2>
          <button type="button" onClick={onClose} aria-label="Close level guide"
            className="rounded-lg px-3 py-1 text-sm border border-gray-300 dark:border-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">Close</button>
        </div>
        <div role="tablist" aria-label="Level types" className="flex gap-1 px-4 pt-3">
          {TABS.map(([k, l]) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`rounded-full px-3 py-1 text-sm font-semibold border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${tab === k ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 text-gray-700 dark:text-gray-200 dark:border-gray-600'}`}>{l}</button>))}
        </div>
        <div role="tabpanel" className="p-4"><LevelReference tab={tab} highlight={highlight} /></div>
      </div>
    </div>
  );
}
