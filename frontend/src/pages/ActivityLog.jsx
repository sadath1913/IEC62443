import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import AuditTrail from '../components/AuditTrail';
import api, { apiErrMsg, classifyError } from '../api/axios';

const EVENT_CLS = {
  login_success:   'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  login_failed:    'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  logout:          'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  password_change: 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400',
  password_reset:  'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400',
  lockout:         'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  register:        'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400',
  approved:        'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  rejected:        'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  disabled:        'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  enabled:         'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
};
const NOTE_CLS = {
  Submitted: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  Created:   'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400',
  'Auto-save': 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
};

function fmtDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch { return '—'; }
}

export default function ActivityLog() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('trail'); // 'trail' | 'logins' | 'edits' | 'audits' | 'admin'

  const [query, setQuery] = useState('');
  const [days,  setDays]  = useState('30');

  // Login activity
  const [logins,       setLogins]       = useState([]);
  const [loginEvents,  setLoginEvents]  = useState([]);
  const [eventFilter,  setEventFilter]  = useState('');
  const [loadingLogins, setLoadingLogins] = useState(true);
  const [loginErr,     setLoginErr]     = useState('');

  // Document edits
  const [edits,        setEdits]        = useState([]);
  const [loadingEdits, setLoadingEdits] = useState(true);
  const [editErr,      setEditErr]      = useState('');

  // Audits by user
  const [audits,        setAudits]        = useState([]);
  const [loadingAudits, setLoadingAudits] = useState(true);
  const [auditErr,      setAuditErr]      = useState('');

  const loadLogins = useCallback(() => {
    setLoadingLogins(true); setLoginErr('');
    const params = { limit: 500 };
    if (days) params.days = days;
    if (query) params.search = query;
    if (eventFilter) params.event = eventFilter;
    api.get('/auth-logs/', { params })
      .then(r => { setLogins(r.data.results || []); setLoginEvents(r.data.events || []); })
      .catch(err => { if (classifyError(err) !== 'session') setLoginErr(apiErrMsg(err)); })
      .finally(() => setLoadingLogins(false));
  }, [days, query, eventFilter]);

  const loadEdits = useCallback(() => {
    setLoadingEdits(true); setEditErr('');
    const params = { limit: 500 };
    if (days) params.days = days;
    if (query) params.search = query;
    api.get('/checklist-revisions/', { params })
      .then(r => setEdits(r.data.results || []))
      .catch(err => { if (classifyError(err) !== 'session') setEditErr(apiErrMsg(err)); })
      .finally(() => setLoadingEdits(false));
  }, [days, query]);

  const loadAudits = useCallback(() => {
    setLoadingAudits(true); setAuditErr('');
    const params = { ordering: '-date' };
    if (query) params.search = query;
    api.get('/checklists/', { params })
      .then(r => setAudits(Array.isArray(r.data) ? r.data : []))
      .catch(err => { if (classifyError(err) !== 'session') setAuditErr(apiErrMsg(err)); })
      .finally(() => setLoadingAudits(false));
  }, [query]);

  useEffect(() => {
    if (tab === 'logins') loadLogins();
    else if (tab === 'edits') loadEdits();
    else if (tab === 'audits') loadAudits();
  }, [tab, loadLogins, loadEdits, loadAudits]);

  const tabBtn = (key, label, count) => (
    <button
      className={`flex items-center gap-1.5 px-4 py-2.5 bg-transparent border-0 border-b-2 cursor-pointer text-sm font-medium transition-colors ${
        tab === key
          ? 'text-blue-600 border-blue-600 dark:text-blue-400 dark:border-blue-400'
          : 'text-gray-400 border-transparent hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-300'
      }`}
      onClick={() => setTab(key)}
    >
      {label}
      {count != null && (
        <span className={`font-mono text-[10px] tracking-wider rounded-full px-1.5 py-0.5 border ${
          tab === key
            ? 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-500/10 dark:border-blue-500/30 dark:text-blue-400'
            : 'bg-gray-100 border-gray-200 text-gray-400 dark:bg-gray-700 dark:border-gray-700 dark:text-gray-500'
        }`}>{count}</span>
      )}
    </button>
  );

  return (
    <div className="page">
      <Navbar title="Activity Log" />
      <div className="content fade-up">
        <div className="page-header">
          <span className="page-label">Admin</span>
          <h1 className="page-title">Activity Log</h1>
        </div>

        {/* Tab bar */}
        <div className="flex gap-0.5 mb-5 border-b border-gray-200 dark:border-gray-700">
          {tabBtn('trail', 'Audit Trail')}
          {tabBtn('logins', 'Login Activity')}
          {tabBtn('edits', 'Document Edits')}
          {tabBtn('audits', 'Audits by User')}
          {tabBtn('admin', 'Administration')}
        </div>

        {tab === 'trail' && <AuditTrail scope="audit" />}
        {tab === 'admin' && (
          <>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">Changes to users, roles, companies, system settings and backups. Sign-ins and sign-outs are under Login Activity.</p>
            <AuditTrail scope="admin" />
          </>
        )}

        {tab !== 'trail' && tab !== 'admin' && (
        <>
        {/* Filters */}
        <div className="flex items-center gap-3 mb-4 flex-wrap">
          <div className="relative flex-1 min-w-[200px] flex items-center">
            <svg className="absolute left-3 text-gray-400 pointer-events-none dark:text-gray-500" width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M9.5 9.5l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
            <input type="text"
              placeholder={tab === 'logins' ? 'Search username, IP, detail…' : tab === 'edits' ? 'Search checklist, client, editor…' : 'Search title, client, author…'}
              className="pl-9"
              value={query} onChange={e => setQuery(e.target.value)} />
          </div>

          {tab === 'logins' && (
            <select className="w-auto min-w-[150px]" value={eventFilter} onChange={e => setEventFilter(e.target.value)}>
              <option value="">All events</option>
              {loginEvents.map(ev => <option key={ev.value} value={ev.value}>{ev.label}</option>)}
            </select>
          )}

          {tab !== 'audits' && (
            <select className="w-auto min-w-[130px]" value={days} onChange={e => setDays(e.target.value)}>
              <option value="1">Last 24 hours</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="">All time</option>
            </select>
          )}
        </div>

        {/* ── Login Activity ── */}
        {tab === 'logins' && (
          <div className="animate-fade-up">
            {loginErr ? (
              <div className="flex items-start gap-3.5 rounded-xl border border-red-200 bg-red-50 px-5 py-5 text-red-600 dark:border-red-500/30 dark:bg-red-500/5 dark:text-red-400">
                <span className="text-sm">{loginErr}</span>
              </div>
            ) : loadingLogins ? (
              <div className="flex items-center gap-3 p-10 text-gray-400 text-sm dark:text-gray-500">
                <span className="spinner" /> Loading login activity…
              </div>
            ) : logins.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-14 text-center">
                <div className="text-4xl opacity-25 leading-none">◷</div>
                <div className="text-sm text-gray-400 dark:text-gray-500">No login activity in this range.</div>
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden overflow-x-auto dark:border-gray-700 dark:bg-gray-800 dark:shadow-none">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th><th>User</th><th>Event</th><th>IP Address</th><th>Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logins.map(l => (
                      <tr key={l.id}>
                        <td className="font-mono text-xs text-gray-500 whitespace-nowrap dark:text-gray-400">{fmtDateTime(l.created_at)}</td>
                        <td className="font-semibold text-gray-900 dark:text-gray-100">{l.username || '—'}</td>
                        <td>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${EVENT_CLS[l.event] || 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'}`}>
                            {l.event_label || l.event}
                          </span>
                        </td>
                        <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{l.ip_address || '—'}</td>
                        <td className="text-xs text-gray-500 dark:text-gray-400">{l.detail || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── Document Edits ── */}
        {tab === 'edits' && (
          <div className="animate-fade-up">
            {editErr ? (
              <div className="flex items-start gap-3.5 rounded-xl border border-red-200 bg-red-50 px-5 py-5 text-red-600 dark:border-red-500/30 dark:bg-red-500/5 dark:text-red-400">
                <span className="text-sm">{editErr}</span>
              </div>
            ) : loadingEdits ? (
              <div className="flex items-center gap-3 p-10 text-gray-400 text-sm dark:text-gray-500">
                <span className="spinner" /> Loading edit history…
              </div>
            ) : edits.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-14 text-center">
                <div className="text-4xl opacity-25 leading-none">✎</div>
                <div className="text-sm text-gray-400 dark:text-gray-500">No document edits in this range.</div>
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden overflow-x-auto dark:border-gray-700 dark:bg-gray-800 dark:shadow-none">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th><th>Checklist</th><th>Client</th><th>Edited By</th><th>Action</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {edits.map(r => (
                      <tr key={r.id} className="cursor-pointer" onClick={() => navigate(`/checklists/${r.checklist}/detail`)}>
                        <td className="font-mono text-xs text-gray-500 whitespace-nowrap dark:text-gray-400">{fmtDateTime(r.edited_at)}</td>
                        <td className="font-semibold text-gray-900 dark:text-gray-100">{r.checklist_title || '—'}</td>
                        <td className="text-gray-500 dark:text-gray-400">{r.checklist_client || '—'}</td>
                        <td className="text-gray-700 dark:text-gray-300">{r.edited_by_name}</td>
                        <td>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${NOTE_CLS[r.note] || 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400'}`}>
                            {r.note || 'Updated'}
                          </span>
                        </td>
                        <td>
                          {r.is_complete ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Complete
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />In Progress
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ── Audits by User ── */}
        {tab === 'audits' && (
          <div className="animate-fade-up">
            {auditErr ? (
              <div className="flex items-start gap-3.5 rounded-xl border border-red-200 bg-red-50 px-5 py-5 text-red-600 dark:border-red-500/30 dark:bg-red-500/5 dark:text-red-400">
                <span className="text-sm">{auditErr}</span>
              </div>
            ) : loadingAudits ? (
              <div className="flex items-center gap-3 p-10 text-gray-400 text-sm dark:text-gray-500">
                <span className="spinner" /> Loading audits…
              </div>
            ) : audits.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-14 text-center">
                <div className="text-4xl opacity-25 leading-none">◫</div>
                <div className="text-sm text-gray-400 dark:text-gray-500">No audits match this search.</div>
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden overflow-x-auto dark:border-gray-700 dark:bg-gray-800 dark:shadow-none">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Title</th><th>Client</th><th>Conducted By</th><th>Role</th><th>Date</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audits.map(c => (
                      <tr key={c.id} className="cursor-pointer" onClick={() => navigate(`/checklists/${c.id}/detail`)}>
                        <td className="font-semibold text-gray-900 dark:text-gray-100">{c.title}</td>
                        <td className="text-gray-500 dark:text-gray-400">{c.client}</td>
                        <td className="text-gray-700 dark:text-gray-300">{c.author_name}</td>
                        <td>
                          {c.author_role && (
                            <span className={`font-mono text-[9px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded ${
                              c.author_role === 'admin' ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400'
                              : c.author_role === 'auditor' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400'
                              : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                            }`}>{c.author_role}</span>
                          )}
                        </td>
                        <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{c.date || '—'}</td>
                        <td>
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                            c.is_complete ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400' : 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${c.is_complete ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                            {c.is_complete ? 'Complete' : 'In Progress'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>
    </div>
  );
}
