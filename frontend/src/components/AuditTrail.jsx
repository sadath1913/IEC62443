import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { apiErrMsg, classifyError } from '../api/axios';

function fmtDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch { return '—'; }
}

const EVENT_CLS = {
  'audit.created':      'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400',
  'audit.updated':      'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  'audit.completed':    'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  'audit.reopened':     'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400',
  'audit.deleted':      'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  'response.changed':   'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400',
  'compliance.changed': 'bg-violet-50 text-violet-700 dark:bg-violet-400/10 dark:text-violet-400',
  'note.changed':       'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  'evidence.uploaded':  'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  'evidence.versioned': 'bg-teal-50 text-teal-700 dark:bg-teal-400/10 dark:text-teal-400',
  'evidence.deleted':   'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  'evidence.restored':  'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  'evidence.mapped':    'bg-teal-50 text-teal-700 dark:bg-teal-400/10 dark:text-teal-400',
  'evidence.unmapped':  'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  'evidence.note_changed': 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400',
  'permission.granted': 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400',
  'permission.revoked': 'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  'report.generated':   'bg-indigo-50 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-400',
};

/**
 * AuditTrail — append-only audit activity feed (newest first).
 * Pass checklistId for one audit, or omit it for the cross-audit feed.
 */
export default function AuditTrail({ checklistId = null, compact = false, initialEventFilter = '', initialQuery = '', scope = 'audit' }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState(initialQuery);
  const [days, setDays] = useState('30');
  const [eventFilter, setEventFilter] = useState(initialEventFilter);

  const load = useCallback(() => {
    setLoading(true); setError('');
    const params = { limit: 300 };
    if (days) params.days = days;
    if (query) params.search = query;
    if (eventFilter) params.event = eventFilter;
    if (!checklistId) params.scope = scope;
    const url = checklistId ? `/checklists/${checklistId}/activities/` : '/activities/';
    api.get(url, { params })
      .then(r => { setRows(r.data.results || []); setEvents(r.data.events || []); })
      .catch(err => { if (classifyError(err) !== 'session') setError(apiErrMsg(err)); })
      .finally(() => setLoading(false));
  }, [checklistId, days, query, eventFilter, scope]);

  useEffect(() => { load(); }, [load]);

  const val = (v) => {
    if (v === null || v === undefined || v === '') return '—';
    const s = String(v);
    return s.length > 80 ? s.slice(0, 80) + '…' : s;
  };

  return (
    <div className={compact ? '' : 'animate-fade-up'}>
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="relative flex-1 min-w-[180px] flex items-center">
          <svg className="absolute left-3 text-gray-400 pointer-events-none dark:text-gray-500" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4"/>
            <path d="M9.5 9.5l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
          </svg>
          <input type="text" placeholder="Search description, user, question…" className="pl-9"
            value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <select className="w-auto min-w-[150px]" value={eventFilter} onChange={e => setEventFilter(e.target.value)}>
          <option value="">All events</option>
          {events.map(ev => <option key={ev.value} value={ev.value}>{ev.label}</option>)}
        </select>
        <select className="w-auto min-w-[130px]" value={days} onChange={e => setDays(e.target.value)}>
          <option value="1">Last 24 hours</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="">All time</option>
        </select>
      </div>

      {error ? (
        <div className="flex items-start gap-3.5 rounded-xl border border-red-200 bg-red-50 px-5 py-5 text-red-600 dark:border-red-500/30 dark:bg-red-500/5 dark:text-red-400">
          <span className="text-sm">{error}</span>
        </div>
      ) : loading ? (
        <div className="flex items-center gap-3 p-10 text-gray-400 text-sm dark:text-gray-500">
          <span className="spinner" /> Loading activity…
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-14 text-center">
          <div className="text-4xl opacity-25 leading-none">◷</div>
          <div className="text-sm text-gray-400 dark:text-gray-500">No activity in this range.</div>
        </div>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden overflow-x-auto dark:border-gray-700 dark:bg-gray-800 dark:shadow-none">
          <table className="table">
            <thead>
              <tr>
                <th>Time</th><th>Event</th>
                {!checklistId && <th>Audit</th>}
                <th>By</th><th>Description</th><th>Before → After</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}
                  className={r.checklist ? 'cursor-pointer' : ''}
                  onClick={() => r.checklist && navigate(`/checklists/${r.checklist}/detail`)}>
                  <td className="font-mono text-xs text-gray-500 whitespace-nowrap dark:text-gray-400">{fmtDateTime(r.created_at)}</td>
                  <td>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${EVENT_CLS[r.event] || 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'}`}>
                      {r.event_label || r.event}
                    </span>
                  </td>
                  {!checklistId && (
                    <td className="text-gray-700 max-w-[220px] truncate dark:text-gray-300" title={r.checklist_title || ''}>
                      {r.checklist_title || <span className="text-gray-500 dark:text-gray-400 italic">—</span>}
                    </td>
                  )}
                  <td className="text-gray-700 whitespace-nowrap dark:text-gray-300">{r.actor_name || '—'}</td>
                  <td className="text-xs text-gray-600 max-w-[320px] dark:text-gray-300">{r.description}</td>
                  <td className="font-mono text-xs text-gray-500 dark:text-gray-400">
                    {(r.prev_value || r.new_value)
                      ? <span>{val(r.prev_value)} <span className="text-gray-300 dark:text-gray-600">→</span> {val(r.new_value)}</span>
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
