/**
 * CompanyAudits.jsx — "Company-wise Audit List"
 *
 * Step 1: list every company.
 * Step 2: click a company → its audits, with dates, in a table.
 * Single page, two view-states (no nested routes) — same pattern as
 * EditChecklistType.jsx.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import ZoneManager from '../components/ZoneManager';
import { useAuth } from '../context/AuthContext';
import api, { apiErrMsg, classifyError } from '../api/axios';

const statusCls = complete =>
  complete ? 'bg-emerald-400/10 text-emerald-700 dark:text-emerald-400' : 'bg-amber-400/10 text-amber-700 dark:text-amber-400';
const statusDot = complete => (complete ? 'bg-emerald-400' : 'bg-amber-400');

const getCompanySites = company =>
  Array.isArray(company?.sites) ? company.sites : [];

const getSiteSummary = company =>
  getCompanySites(company)
    .map(site => [site?.name, site?.location].filter(Boolean).join(' — '))
    .filter(Boolean)
    .join(', ');

export default function CompanyAudits() {
  const navigate = useNavigate();
  const { isSuperAdmin, isAdmin, isAuditor, isViewer } = useAuth();
  // Export is role-based: superadmin, admin and auditor may export; viewers never.
  const canExportReport = isAdmin || isSuperAdmin || isAuditor;
  const [companies,  setCompanies]  = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [fetchErr,   setFetchErr]   = useState('');
  const [query,      setQuery]      = useState('');
  const [delId,    setDelId]        = useState(null);
  const [deleting, setDeleting]    = useState(false);
  const [delErr,   setDelErr]      = useState('');

  const [selCompany,   setSelCompany]   = useState(null); // company obj, or null = list view
  const [audits,       setAudits]       = useState([]);
  const [loadingAud,   setLoadingAud]   = useState(false);
  const [auditsErr,    setAuditsErr]    = useState('');

  useEffect(() => {
    setLoading(true); setFetchErr('');
    api.get('/companies/?ordering=name')
      .then(r => setCompanies(Array.isArray(r.data) ? r.data : (r.data?.results || [])))
      .catch(err => { if (classifyError(err) !== 'session') setFetchErr(apiErrMsg(err)); })
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = useCallback(async () => {
    if (delId == null) return;
    setDeleting(true); setDelErr('');
    try {
      await api.delete(`/companies/${delId}/`);
      setCompanies(cs => cs.filter(c => c.id !== delId));
      setSelCompany(null);
      setDelId(null);
    } catch (err) {
      if (classifyError(err) !== 'session') setDelErr(apiErrMsg(err));
    } finally {
      setDeleting(false);
    }
  }, [delId]);

  const openDelete = company => { setDelId(company.id); setDelErr(''); };
  const closeDelete = () => { setDelId(null); setDelErr(''); };
  const delCompany = companies.find(c => c.id === delId) || null;

  const openCompany = company => {
    setSelCompany(company);
    setLoadingAud(true); setAuditsErr('');
    api.get(`/checklists/?company=${company.id}&ordering=-date`)
      .then(r => setAudits(Array.isArray(r.data) ? r.data : []))
      .catch(err => { if (classifyError(err) !== 'session') setAuditsErr(apiErrMsg(err)); })
      .finally(() => setLoadingAud(false));
  };

  const fmtDate = iso => {
    try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch { return '—'; }
  };

  const q = query.trim().toLowerCase();
  const filteredCompanies = companies.filter(c => {
    if (!q) return true;
    const siteValues = getCompanySites(c).flatMap(site => [site?.name, site?.location]);
    return [c.name, c.sector, ...siteValues]
      .some(value => (value || '').toLowerCase().includes(q));
  });

  return (
    <div className="page">
      <Navbar title="Company-wise Audits" />
      <div className="content animate-fade-up">

        {!selCompany ? (
          <>
            <div className="page-header">
              <div>
                <p className="page-label">Browse by company</p>
                <h1 className="page-title">Company-wise Audit List</h1>
              </div>
            </div>

            <div className="flex items-center gap-3 mb-4">
              <div className="relative flex-1">
                <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 pointer-events-none"
                  width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4"/>
                  <path d="M9.5 9.5l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                </svg>
                <input type="text" placeholder="Search companies…" className="pl-9"
                  value={query} onChange={e => setQuery(e.target.value)} />
              </div>
            </div>

            {fetchErr ? (
              <div className="flex items-start gap-3 px-4 py-4 mb-4 rounded-xl bg-red-500/10 border border-red-500/20 text-sm text-red-700 dark:text-red-400">
                <svg className="flex-shrink-0 mt-0.5" width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.5"/>
                  <path d="M10 6v5M10 13.5v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
                <div className="flex-1">{fetchErr}</div>
              </div>
            ) : loading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400 text-sm">
                <span className="spinner" />Loading companies…
              </div>
            ) : filteredCompanies.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3">
                <span className="text-5xl opacity-20">◫</span>
                <p className="text-gray-500 dark:text-gray-400">{query ? 'No companies match your search.' : 'No companies yet.'}</p>
              </div>
            ) : (
              <div className="card overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <table className="table min-w-full">
                   <thead>
                       <tr><th>Company</th><th>Sector</th><th>Site</th><th>Audits</th>
                         {isSuperAdmin && <th>Delete</th>}
                       </tr>
                     </thead>
                     <tbody>
                       {filteredCompanies.map(c => (
                         <tr key={c.id} className="cursor-pointer"
                           onClick={() => openCompany(c)} title="Click to view this company's audits">
                           <td className="font-medium text-gray-900 dark:text-gray-100">{c.name}</td>
                           <td>{c.sector || '—'}</td>
                           <td>{getSiteSummary(c) || '—'}</td>
                           <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{c.audit_count ?? 0}</td>
                           {isSuperAdmin && (
                              <td onClick={e => e.stopPropagation()}>
                                <button className="text-gray-500 dark:text-gray-400 hover:text-red-500 dark:hover:text-red-300 transition-colors p-1"
                                  onClick={() => openDelete(c)}
                                  title={`Delete ${c.name}`}
                                  aria-label={`Delete ${c.name}`}>
                                 <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                                   <path d="M2 4h12M5.333 4V2.667a1.333 1.333 0 011.334-1.334h2.666a1.333 1.333 0 011.334 1.334V4m1.334 0v8.667a1.333 1.333 0 01-1.334 1.333H3.667A1.333 1.333 0 012.333 12.667V4h10.668z"
                                     stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                                   <path d="M5.333 6.667v4M10.667 6.667v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
                                 </svg>
                               </button>
                             </td>
                           )}
                         </tr>
                       ))}
                     </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="page-header">
              <div>
                <button className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors mb-2"
                  onClick={() => setSelCompany(null)}>
                  ← Back to companies
                </button>
                <h1 className="page-title">{selCompany.name}</h1>
                <p className="page-label mt-1">
                  {selCompany.sector || 'No sector on file'}{getSiteSummary(selCompany) ? ` · ${getSiteSummary(selCompany)}` : ''}
                </p>
              </div>
            </div>

            {/* Phase 2 (SL): zones & conduits live under the company */}
            <div className="card mb-4">
              <ZoneManager companyId={selCompany.id} readOnly={isViewer} />
            </div>

            {auditsErr ? (
              <div className="flex items-start gap-3 px-4 py-4 mb-4 rounded-xl bg-red-500/10 border border-red-500/20 text-sm text-red-700 dark:text-red-400">
                <svg className="flex-shrink-0 mt-0.5" width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.5"/>
                  <path d="M10 6v5M10 13.5v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
                <div className="flex-1">{auditsErr}</div>
              </div>
            ) : loadingAud ? (
              <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400 text-sm">
                <span className="spinner" />Loading audits…
              </div>
            ) : audits.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3">
                <span className="text-5xl opacity-20">◫</span>
                <p className="text-gray-500 dark:text-gray-400">No audits recorded for this company yet.</p>
              </div>
            ) : (
              <div className="card overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <table className="table min-w-full">
                    <thead>
                      <tr><th>#</th><th>Title</th><th>Type</th><th>Date</th><th>Status</th><th>Actions</th></tr>
                    </thead>
                    <tbody>
                      {audits.map((a, i) => (
                        <tr key={a.id} className="cursor-pointer"
                          onClick={() => navigate(`/questions/${a.id}?mode=view`)}
                          title="Click to view (read-only)">
                          <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{i + 1}</td>
                          <td className="font-medium text-gray-900 dark:text-gray-100">{a.title}</td>
                          <td className="font-mono text-xs text-blue-700 dark:text-blue-400">{a.subtype || '—'}</td>
                          <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{fmtDate(a.date)}</td>
                          <td>
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${statusCls(a.is_complete)}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${statusDot(a.is_complete)}`} />
                              {a.is_complete ? 'Complete' : 'In Progress'}
                            </span>
                          </td>
                          <td onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <button className="btn btn-ghost px-2 py-1 text-xs"
                                onClick={() => navigate(`/questions/${a.id}?mode=view`)}>
                                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                                  <ellipse cx="6.5" cy="6.5" rx="5.5" ry="3.5" stroke="currentColor" strokeWidth="1.3"/>
                                  <circle cx="6.5" cy="6.5" r="1.5" fill="currentColor"/>
                                </svg>
                                View
                              </button>
                              {canExportReport && (
                                <button className="btn btn-ghost px-2 py-1 text-xs"
                                  onClick={() => navigate(`/audits/${a.id}/summary?download=detailed`)}
                                  title="Download detailed audit PDF report">
                                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                                    <path d="M6.5 1.5v7M3.5 6l3 3 3-3M2 11h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                  </svg>
                                  Report
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {delId != null && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div className="bg-white dark:bg-gray-900 rounded-xl shadow-xl p-6 max-w-sm w-full mx-4">
              <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-2">
                Delete company{delCompany ? ` “${delCompany.name}”` : ''}?
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                This permanently removes the company from the register. Existing audits are
                kept, but they will no longer be linked to this company. This cannot be undone.
              </p>
              {delErr && (
                <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">{delErr}</div>
              )}
              <div className="flex justify-end gap-2">
                 <button className="btn btn-ghost px-3 py-1.5 text-sm"
                   onClick={closeDelete}
                   disabled={deleting}>
                   Cancel
                 </button>
                 <button className="btn btn-danger px-3 py-1.5 text-sm"
                   onClick={handleDelete}
                   disabled={deleting}>
                   {deleting ? 'Deleting…' : 'Delete'}
                 </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
