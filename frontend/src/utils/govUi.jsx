/** Shared bits for the findings / remediation / search screens. */
export const SEVERITIES = [
  { value: 'critical', label: 'Critical',      cls: 'bg-red-600/15 text-red-700 dark:text-red-400 border-red-500/30' },
  { value: 'high',     label: 'High',          cls: 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30' },
  { value: 'medium',   label: 'Medium',        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30' },
  { value: 'low',      label: 'Low',           cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30' },
  { value: 'info',     label: 'Informational', cls: 'bg-gray-500/15 text-gray-500 dark:text-gray-400 border-gray-500/30' },
];
export const FINDING_STATUSES = [
  { value: 'open',           label: 'Open' },
  { value: 'in_remediation', label: 'In remediation' },
  { value: 'closed',         label: 'Closed' },
  { value: 'not_applicable', label: 'Not applicable' },
];
export const ACTION_STATUSES = [
  { value: 'open',        label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'closed',      label: 'Closed' },
];

export function SeverityChip({ value }) {
  const s = SEVERITIES.find(x => x.value === value) || SEVERITIES[4];
  return <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold border ${s.cls}`}>{s.label}</span>;
}

export function StatusChip({ value, overdue }) {
  const label = [...FINDING_STATUSES, ...ACTION_STATUSES].find(x => x.value === value)?.label || value;
  const tone = value === 'closed' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
    : value === 'not_applicable' ? 'bg-gray-500/15 text-gray-500 dark:text-gray-400 border-gray-500/30'
    : 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30';
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold border ${tone}`}>{label}</span>
      {overdue && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-600 text-white">OVERDUE</span>}
    </span>
  );
}

export const fmtDate = iso => {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return iso; }
};
