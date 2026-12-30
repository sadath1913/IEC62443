/**
 * ViewAudits.jsx — renamed from ViewChecklists
 *
 * Displays all audit records. Clicking a row opens it READ-ONLY by default.
 * An explicit "Edit" button switches to editable mode.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import api, { apiErrMsg, classifyError } from '../api/axios';
import { ConfirmDeleteModal } from './TypeBuilder';

const roleBadgeCls = {
  admin:   'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  auditor: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  viewer:  'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400',
};

export default function ViewAudits() {
  const navigate = useNavigate();
  const { canCreate, canDelete, canEdit, isAdmin, isSuperAdmin, isAuditor } = useAuth();
  // Export is role-based: superadmin, admin and auditor may export; viewers never.
  const canExportReport = isAdmin || isSuperAdmin || isAuditor;

  const [audits,   setAudits]   = useState([]);
  const [standards, setStandards] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [company, setCompany] = useState('');
  const [standard, setStandard] = useState('');
  const [query,    setQuery]    = useState('');
  const [loading,  setLoading]  = useState(true);
  const [fetchErr, setFetchErr] = useState('');
  const [deleting, setDeleting] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // checklist obj | null

  // Server-side filters: status (incl. archived), site, system, audit cycle, sort
  const [status,  setStatus]  = useState('');
  useEffect(() => {
    api.get('/companies/').then(r => setCompanies(Array.isArray(r.data) ? r.data : (r.data?.results || []))).catch(() => setCompanies([]));
    api.get('/types/').then(r => {
      const groups = Array.isArray(r.data) ? r.data : (r.data?.results || []);
      setStandards(groups.flatMap(group => (group.subtypes || []).map(st => ({
        value: st.label, label: st.label || group.label
      }))));
    }).catch(() => setStandards([]));
  }, []);
  const [site,    setSite]    = useState('');
  const [system,  setSystem]  = useState('');
  const [cycle,   setCycle]   = useState('');
  const [ordering, setOrdering] = useState('-created_at');

  const PAGE_SIZE = 50;                       // NFR-16: server-side pagination (1000+ audits)
  const [page, setPage]   = useState(1);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = (pageNum = 1) => {
    if (pageNum === 1) setLoading(true); else setLoadingMore(true);
    setFetchErr('');
    api.get('/checklists/', { params: {
      page: pageNum, page_size: PAGE_SIZE, search: query.trim() || undefined,
      status: status || undefined, company: company || undefined, subtype: standard || undefined, site: site || undefined, system: system || undefined,
      audit_cycle: cycle || undefined, ordering } })
      .then(r => {
        const rows = Array.isArray(r.data) ? r.data : (r.data.results || []);
        setTotal(Array.isArray(r.data) ? rows.length : r.data.count);
        setPage(pageNum);
        setAudits(prev => pageNum === 1 ? rows : [...prev, ...rows]);
      })
      .catch(err => { if (classifyError(err) !== 'session') setFetchErr(apiErrMsg(err)); })
      .finally(() => { setLoading(false); setLoadingMore(false); });
  };

  // Refetch (debounced) whenever a filter / search / sort changes.
  useEffect(() => {
    const t = setTimeout(() => load(1), 250);
    return () => clearTimeout(t);
  }, [query, status, company, standard, site, system, cycle, ordering]); // eslint-disable-line

  const filtered = audits.filter(c => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return [c.title, c.client, c.subtype, c.system_name, c.audit_cycle, c.author_name]
      .some(value => (value || '').toLowerCase().includes(q));
  });

  const requestDelete = (e, checklist) => {
    e.stopPropagation();
    setDeleteTarget(checklist);
  };

  const performDelete = async checklist => {
    setDeleting(checklist.id);
    try {
      await api.delete(`/checklists/${checklist.id}/`);
      setAudits(cs => cs.filter(c => c.id !== checklist.id));
    } catch (err) {
      if (classifyError(err) !== 'session') setFetchErr(apiErrMsg(err));
    } finally { setDeleting(null); }
  };

  const archive = async (e, c) => {
    e.stopPropagation();
    if (!window.confirm(`Archive "${c.title}"?\n\nIt becomes a read-only historical record and can NEVER be edited or deleted again.`)) return;
    try {
      const r = await api.post(`/checklists/${c.id}/archive/`);
      setAudits(cs => cs.map(x => x.id === c.id ? { ...x, ...r.data } : x));
    } catch (err) { if (classifyError(err) !== 'session') setFetchErr(apiErrMsg(err)); }
  };

  const fmtDate = iso => {
    try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch { return '—'; }
  };

  return (
    <div className="page">
      <Navbar title="Audits" />
      <div className="content animate-fade-up">
        <div className="page-header">
          <div>
            <p className="page-label">{isAdmin ? 'All Audits' : 'My Audits'}</p>
            <h1 className="page-title">View Audits</h1>
          </div>
        </div>

        {/* Info banner */}
        <div className="flex items-center gap-2 px-4 py-3 mb-4 rounded-lg bg-blue-500/5 border border-blue-500/10 text-sm text-gray-500 dark:text-gray-400">
          <svg className="text-blue-700 dark:text-blue-400 flex-shrink-0" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.3"/>
            <path d="M7 6v4M7 4.5v.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
          </svg>
          Audits open in read-only view by default. Click <strong className="text-gray-900 dark:text-gray-200 mx-1">Edit</strong> on any audit to make changes.
        </div>

        {/* Error */}
        {fetchErr && (
          <div className="flex items-start gap-3 px-4 py-4 mb-4 rounded-xl bg-red-500/10 border border-red-500/20 text-sm text-red-700 dark:text-red-400">
            <svg className="flex-shrink-0 mt-0.5" width="20" height="20" viewBox="0 0 20 20" fill="none">
              <circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M10 6v5M10 13.5v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
            <div className="flex-1">
              <strong className="text-red-700 dark:text-red-300">Could not load audits</strong>
              <p className="mt-0.5 text-red-400/80">{fetchErr}</p>
            </div>
            <button className="btn btn-secondary flex-shrink-0" onClick={load}>Retry</button>
          </div>
        )}

        {!fetchErr && (
          <>
            {/* Search toolbar */}
            <div className="flex items-center gap-3 mb-4">
              <div className="relative flex-1">
                <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 pointer-events-none"
                  width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4"/>
                  <path d="M9.5 9.5l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                </svg>
                <input type="text" placeholder="Search title, client, type, author…"
                  className="pl-9 pr-8"
                  value={query} onChange={e => setQuery(e.target.value)} />
                {query && (
                  <button
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300"
                    onClick={() => setQuery('')}>×</button>
                )}
              </div>
              {query && (
                <span className="text-sm text-gray-500 dark:text-gray-400 flex-shrink-0">
                  {filtered.length} result{filtered.length !== 1 ? 's' : ''}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 mb-4" data-testid="audit-filters">
              <select className="w-48" value={company} onChange={e => setCompany(e.target.value)} aria-label="Company">
                <option value="">All companies</option>
                {companies.map(co => <option key={co.id} value={String(co.id)}>{co.name}</option>)}
              </select>
              <select className="w-48" value={standard} onChange={e => setStandard(e.target.value)} aria-label="Standard">
                <option value="">All standards</option>
                {standards.map((std, idx) => <option key={`${std.value}-${idx}`} value={std.value}>{std.label}</option>)}
              </select>
              <select className="w-40" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
                <option value="">All statuses</option><option value="in_progress">In progress</option>
                <option value="complete">Complete</option><option value="archived">Archived</option>
              </select>
              <input className="w-32" placeholder="Site" value={site} onChange={e => setSite(e.target.value)} />
              <input className="w-32" placeholder="System" value={system} onChange={e => setSystem(e.target.value)} />
              <input className="w-32" placeholder="Audit cycle" value={cycle} onChange={e => setCycle(e.target.value)} />
              <select className="w-44" value={ordering} onChange={e => setOrdering(e.target.value)} aria-label="Sort">
                <option value="-created_at">Newest first</option><option value="created_at">Oldest first</option>
                <option value="title">Title A–Z</option><option value="client">Client A–Z</option>
                <option value="-updated_at">Recently updated</option><option value="system_name">System</option>
                <option value="audit_cycle">Audit cycle</option>
              </select>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400 text-sm">
                <span className="spinner" />Loading audits…
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <span className="text-5xl opacity-20">◫</span>
                <p className="text-gray-500 dark:text-gray-400">{query ? 'No audits match your search.' : 'No audits yet.'}</p>
                {!query && canCreate && (
                  <button className="btn btn-primary" onClick={() => navigate('/audit/new')}>
                    Conduct your first audit →
                  </button>
                )}
              </div>
            ) : (
              <div className="card overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <table className="table min-w-full">
                    <thead>
                      <tr>
                        <th>#</th><th>Title</th><th>Client</th><th>Type</th>
                        {isAdmin && <th>Author</th>}
                        <th>Date</th><th>Score</th><th>Compliance</th><th>Status</th><th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((c, i) => (
                        <tr key={c.id} className="cursor-pointer"
                          onClick={() => navigate(`/questions/${c.id}?mode=view`)}
                          title="Click to view (read-only)">
                          <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{i + 1}</td>
                          <td className="font-medium text-gray-900 dark:text-gray-100">
                            {c.title}
                            {(c.effective_site || c.system_name || c.audit_cycle) && (
                              <div className="text-[11px] font-normal text-gray-500 dark:text-gray-400">
                                {[c.effective_site, c.system_name, c.business_unit, c.audit_cycle].filter(Boolean).join(' · ')}
                              </div>)}
                          </td>
                          <td>{c.client}</td>
                          <td className="font-mono text-xs text-blue-700 dark:text-blue-400">{c.subtype || '—'}</td>
                          {isAdmin && (
                            <td>
                              <span className="flex items-center gap-1.5 text-xs">
                                {c.author_name}
                                {c.author_role && (
                                  <span className={`px-1.5 py-0.5 rounded-full text-xs font-medium ${roleBadgeCls[c.author_role] || 'bg-gray-700 text-gray-400'}`}>
                                    {c.author_role}
                                  </span>
                                )}
                              </span>
                            </td>
                          )}
                          <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{fmtDate(c.date)}</td>
                          <td>
                            {(() => {
                              const snap = c.responses?._score_snapshot;
                              if (!snap || snap.maxScore === 0) return <span className="text-gray-600 dark:text-gray-300">—</span>;
                              return (
                                <span className="text-xs">
                                  <strong className="text-gray-900 dark:text-gray-200">{snap.score}/{snap.maxScore}</strong>
                                  <span className="text-gray-500 dark:text-gray-400 ml-1">({snap.pct}%)</span>
                                </span>
                              );
                            })()}
                          </td>
                          <td title="Partial credit ÷ applicable weight — Yes=1, Partial=0.5, No/Unanswered=0, N/A excluded">
                            {(() => {
                              const snap = c.responses?._compliance_snapshot;
                              if (!snap || snap.compliance_pct == null) return <span className="text-gray-600 dark:text-gray-300">—</span>;
                              return (
                                <span className="text-xs">
                                  <strong className="text-emerald-700 dark:text-emerald-400">{snap.compliance_pct}%</strong>
                                  <span className="text-gray-500 dark:text-gray-400 ml-1">({snap.fulfilled}/{snap.applicable})</span>
                                </span>
                              );
                            })()}
                          </td>
                          <td>
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                              c.is_archived
                                ? 'bg-gray-500/15 text-gray-300'
                                : c.is_complete
                                  ? 'bg-emerald-400/10 text-emerald-400'
                                  : 'bg-amber-400/10 text-amber-400'
                            }`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${c.is_archived ? 'bg-gray-400' : c.is_complete ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                              {c.is_archived ? 'Archived (read-only)' : c.is_complete ? 'Complete' : 'In Progress'}
                            </span>
                          </td>
                          <td onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <button className="btn btn-ghost px-2 py-1 text-xs"
                                onClick={() => navigate(`/questions/${c.id}?mode=view`)}>
                                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                                  <ellipse cx="6.5" cy="6.5" rx="5.5" ry="3.5" stroke="currentColor" strokeWidth="1.3"/>
                                  <circle cx="6.5" cy="6.5" r="1.5" fill="currentColor"/>
                                </svg>
                                View
                              </button>
                              {canEdit(c) && !c.is_archived && (
                                <button className="btn btn-primary px-2 py-1 text-xs"
                                  onClick={() => navigate(`/questions/${c.id}?mode=edit`)}>
                                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                                    <path d="M8.5 1.5l2 2-6 6H2.5v-2l6-6z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                                  </svg>
                                  Edit
                                </button>
                              )}
                              {canDelete && !c.is_archived && (
                                <button
                                  className="flex items-center justify-center bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 p-2 rounded-lg transition-colors hover:bg-red-600 hover:text-white dark:hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed"
                                  onClick={e => requestDelete(e, c)}
                                  disabled={deleting === c.id}
                                  title="Delete audit"
                                  aria-label={`Delete audit ${c.title}`}>
                                  {deleting === c.id ? (
                                    <span className="spinner w-3.5 h-3.5 border-2" />
                                  ) : (
                                    <svg width="15" height="15" viewBox="0 0 13 13" fill="none">
                                      <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                                        stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                                    </svg>
                                  )}
                                </button>
                              )}
                              <button className="btn btn-ghost px-2 py-1 text-xs"
                                onClick={() => navigate(`/audits/${c.id}/findings`)}
                                title="Findings & remediation">
                                Findings
                              </button>
                              {canEdit(c) && c.is_complete && !c.is_archived && (
                                <button className="btn btn-ghost px-2 py-1 text-xs"
                                  onClick={e => archive(e, c)}
                                  title="Archive as a read-only historical record">
                                  Archive
                                </button>
                              )}
                              <button className="btn btn-ghost px-2 py-1 text-xs"
                                onClick={() => navigate(`/audits/${c.id}/summary`)}
                                title="View audit summary & analytics">
                                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                                  <path d="M2 11V7M6.5 11V3M11 11V5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                                </svg>
                                Summary
                              </button>
                              {canExportReport && (
                                <button className="btn btn-ghost px-2 py-1 text-xs"
                                  onClick={() => navigate(`/audits/${c.id}/summary?download=detailed`)}
                                  title="Download detailed audit PDF report">
                                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                                    <path d="M6.5 1.5v7M3.5 6l3 3 3-3M2 11h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                  </svg>
                                  PDF
                                </button>
                              )}
                              <button className="btn btn-ghost px-2 py-1 text-xs"
                                onClick={() => navigate(`/checklists/${c.id}/detail`)}>
                                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                                  <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.3"/>
                                  <path d="M7 6.5v3M7 5v.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                                </svg>
                                Details
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
            {audits.length < total && (
              <div className="flex justify-center py-4" data-testid="load-more">
                <button className="btn" disabled={loadingMore} onClick={() => load(page + 1)}>
                  {loadingMore ? 'Loading…' : `Load more (${audits.length} of ${total})`}
                </button>
              </div>
            )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Type-to-confirm delete modal */}
      {deleteTarget && (
        <ConfirmDeleteModal
          kind="checklist"
          name={deleteTarget.title}
          warning={`This permanently deletes the audit "${deleteTarget.title}" (${deleteTarget.client}) and all its responses/evidence. This cannot be undone.`}
          onConfirm={async () => { await performDelete(deleteTarget); setDeleteTarget(null); }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
