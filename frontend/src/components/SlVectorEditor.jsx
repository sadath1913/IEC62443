/**
 * SlVectorEditor.jsx — Phase 2 SL-T / SL-C vector editor (7 selectors, FR1–FR7).
 *
 * Value shape: { FR1: 0..4|null, ... FR7: 0..4|null }. Blank ("—") means no
 * target for that FR. Theme-aware via Tailwind dark:.
 */
import { useState } from 'react';
import LevelGuideModal from './LevelGuide';
import { FRS, HELP } from '../content/guidance';
import HelpTip from './HelpTip';

const FR_LABELS = [
  [1, 'FR1 · IAC'],
  [2, 'FR2 · UC'],
  [3, 'FR3 · SI'],
  [4, 'FR4 · DC'],
  [5, 'FR5 · RDF'],
  [6, 'FR6 · TRE'],
  [7, 'FR7 · RA'],
];

export default function SlVectorEditor({ value, onChange, disabled = false, idPrefix = 'sl' }) {
  const v = value || {};
  const set = (fr, raw) => {
    const next = { ...v };
    next[`FR${fr}`] = raw === '' ? null : Number(raw);
    onChange && onChange(next);
  };
  const [guide, setGuide] = useState(false);
  return (
    <div>
    <div className="flex items-center gap-2 mb-1.5 text-[11px] text-gray-500 dark:text-gray-400">
      <span>Each value is 0–4; leave “—” where no target applies.</span>
      <HelpTip title={HELP.sl.title} body={HELP.sl.body} more={HELP.sl.more} onMore={() => setGuide(true)} />
      <button type="button" onClick={() => setGuide(true)} className="text-blue-600 underline dark:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded">What do FR1–FR7 mean?</button>
    </div>
    <LevelGuideModal open={guide} onClose={() => setGuide(false)} tab="sl" />
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {FR_LABELS.map(([fr, label]) => (
        <label key={fr} title={`${FRS[fr - 1].name} — ${FRS[fr - 1].asks}`} className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
          {label}
          <select
            id={`${idPrefix}-fr${fr}`}
            value={v[`FR${fr}`] ?? ''}
            disabled={disabled}
            onChange={e => set(fr, e.target.value)}
            className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-1.5 py-1.5 text-xs
                       dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100">
            <option value="">—</option>
            {[0, 1, 2, 3, 4].map(n => (
              <option key={n} value={n}>SL{n}</option>
            ))}
          </select>
        </label>
      ))}
      <p className="col-span-full text-[11px] text-gray-400 dark:text-gray-500">
        SL-T comes from the 3-2 risk assessment. Blank = no target for that FR.
      </p>
    </div>
    </div>
  );
}
