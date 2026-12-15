/**
 * AuditProgress.jsx — optional checklist of the main audit stages, computed from the audit's REAL data.
 * Purely informative (nothing here blocks or changes the workflow). Collapsible.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';

export default function AuditProgress({ checklistId, assessment, checklist, findingsCount }) {
  const [open, setOpen] = useState(true);
  const totals = assessment?.totals || {};
  const answeredPct = totals.progress_pct ?? 0;
  const mat = assessment?.maturity;
  const matTotals = mat?.total || {};
  const matApplicable = matTotals.applicable ?? 0;
  const matAssessed = matTotals.assessed ?? 0;
  const sl = assessment?.security_level;

  const stages = [
    { id: 'answers', label: 'Answer the requirements', done: answeredPct >= 100, detail: `${Math.round(answeredPct)}% answered`, to: `/questions/${checklistId}` },
    mat && { id: 'ml', label: 'Set the Maturity Level', done: matApplicable > 0 && matAssessed >= matApplicable, detail: `${matAssessed} of ${matApplicable} requirements`, to: `/questions/${checklistId}` },
    sl && { id: 'sl', label: 'Review the Security Level', done: sl.meets_target === true, detail: sl.meets_target === true ? 'Meets SL-T' : 'SL-T not yet met / not assessed', to: '/guide#step-6' },
    { id: 'findings', label: 'Record findings & actions', done: (findingsCount ?? 0) > 0, detail: `${findingsCount ?? 0} finding(s)`, to: `/audits/${checklistId}/findings` },
    { id: 'complete', label: 'Finalise the audit', done: Boolean(checklist?.is_complete), detail: checklist?.is_complete ? 'Complete' : 'Not finalised', to: `/questions/${checklistId}` },
    { id: 'archive', label: 'Archive as a read-only record', done: Boolean(checklist?.is_archived), detail: checklist?.is_archived ? 'Archived' : 'Optional, after completion', to: '/audits' },
  ].filter(Boolean);
  const doneCount = stages.filter(s => s.done).length;

  return (
    <section aria-labelledby="audit-progress-title" className="card mb-4" data-testid="audit-progress">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded">
        <h2 id="audit-progress-title" className="flex-1 text-sm font-semibold text-gray-900 dark:text-gray-100">Audit progress — {doneCount} of {stages.length} stages done</h2>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <ol className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-sm">
            {stages.map(s => (
              <li key={s.id} className="flex items-center gap-2">
                <span aria-hidden="true" className={`w-5 h-5 rounded-full text-[11px] flex items-center justify-center ${s.done ? 'bg-emerald-600 text-white' : 'border border-gray-400 text-gray-400'}`}>{s.done ? '✓' : ''}</span>
                <Link to={s.to} className="text-blue-600 dark:text-blue-300 underline-offset-2 hover:underline">{s.label}</Link>
                <span className="text-xs text-gray-500 dark:text-gray-400">{s.done ? 'Done' : 'To do'} · {s.detail}</span>
              </li>))}
          </ol>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Just a guide — you can work in any order. See <Link to="/guide#steps" className="underline">the 10-step Audit Guide</Link>.</p>
        </>
      )}
    </section>
  );
}
