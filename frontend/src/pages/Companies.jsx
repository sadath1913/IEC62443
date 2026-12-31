/**
 * Companies.jsx — searchable / sortable register of companies.
 * Company creation and site setup use the reusable CompanySetupModal.
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import CompanySetupModal from '../components/CompanySetupModal';
import api, { apiErrMsg } from '../api/axios';

const getCompanySites = company =>
  Array.isArray(company?.sites) ? company.sites : [];

export default function Companies() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('name');
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [editingCompany, setEditingCompany] = useState(null);
  const [expandedCompanyId, setExpandedCompanyId] = useState(null);
  const [canDelete, setCanDelete] = useState(false);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await api.get(`/companies/?ordering=${encodeURIComponent(sort)}`);
      setRows(Array.isArray(response.data) ? response.data : (response.data?.results || []));
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [sort]);

  useEffect(() => {
    loadCompanies();
  }, [loadCompanies]);

  // Delete controls are shown only to Admin and Super Admin users.
  // If role retrieval fails, keep them hidden by default.
  useEffect(() => {
    let active = true;
    api.get('/me/')
      .then(response => {
        const user = response.data || {};
        const role = String(user.role || user.profile?.role || user.user?.role || user.user?.profile?.role || '').toLowerCase();
        const isSuperAdmin = Boolean(user.is_superuser || user.user?.is_superuser);
        if (active) setCanDelete(isSuperAdmin || role === 'admin' || role === 'super_admin' || role === 'superadmin');
      })
      .catch(() => { if (active) setCanDelete(false); });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(company => {
      const siteValues = getCompanySites(company).flatMap(site => [
        site?.name,
        site?.location,
        site?.description,
      ]);
      return [company.name, company.sector, company.contact, ...siteValues]
        .some(value => (value || '').toLowerCase().includes(q));
    });
  }, [rows, query]);

  const toggleCompanySites = companyId => {
    setExpandedCompanyId(current => current === companyId ? null : companyId);
  };

  const openAddCompanyModal = () => {
    setEditingCompany(null);
    setShowCompanyModal(true);
  };

  const openEditCompanyModal = company => {
    setEditingCompany(company);
    setShowCompanyModal(true);
  };

  const deleteCompany = async company => {
    const confirmed = window.confirm(
      `Delete company "${company.name}" and all related records? This action cannot be undone.`
    );
    if (!confirmed) return;

    setError('');
    try {
      await api.delete(`/companies/${company.id}/`);
      setRows(current => current.filter(row => row.id !== company.id));
      setExpandedCompanyId(current => current === company.id ? null : current);
    } catch (err) {
      setError(apiErrMsg(err));
    }
  };

  return (
    <div className="page">
      <Navbar title="Companies" />
      <div className="content animate-fade-up">
        <div className="page-header">
          <h1 className="page-title">Companies</h1>
          <button
            className="btn btn-primary ml-auto"
            onClick={openAddCompanyModal}
          >
            + Add New Company
          </button>
        </div>

        {/* Filters */}
        <div className="card mb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="field">
              <label className="field-label" htmlFor="co-search">Search</label>
              <input
                id="co-search"
                type="search"
                placeholder="Name, sector, site or contact…"
                value={query}
                onChange={event => setQuery(event.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="co-sort">Sort by</label>
              <select id="co-sort" value={sort} onChange={event => setSort(event.target.value)}>
                <option value="name">Name (A–Z)</option>
                <option value="-name">Name (Z–A)</option>
                <option value="sector">Sector</option>
                <option value="-created_at">Newest first</option>
                <option value="created_at">Oldest first</option>
              </select>
            </div>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg mb-4 bg-red-500/10 border border-red-500/20 text-sm text-red-700 dark:text-red-400">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.3"/>
              <path d="M7 4v4M7 9.5v.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-3 py-16 text-gray-500 dark:text-gray-400 text-sm">
            <span className="spinner" />
            Loading companies…
          </div>
        ) : (
          <div className="card overflow-hidden p-0">
            <table className="table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Sector</th>
                  <th>Contact</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-10 text-gray-500 dark:text-gray-400">
                      No companies found.
                    </td>
                  </tr>
                ) : filtered.map(company => {
                  const sites = getCompanySites(company);
                  const expanded = expandedCompanyId === company.id;
                  return (
                    <Fragment key={company.id}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            className="inline-flex items-center gap-2 text-left"
                            onClick={() => toggleCompanySites(company.id)}
                            aria-expanded={expanded}
                            title="Show or hide company sites"
                          >
                            <span className="text-xs text-gray-500">{expanded ? '▼' : '▶'}</span>
                            <strong className="text-gray-900 dark:text-gray-100">{company.name}</strong>
                          </button>
                        </td>
                        <td>{company.sector || '—'}</td>
                        <td>{company.contact || '—'}</td>
                        <td>
                          <div className="flex flex-wrap items-center gap-2">
                            <button className="btn btn-sm" onClick={() => navigate(`/companies/${company.id}/assets`)}>
                              Assets
                            </button>
                            <button className="btn btn-sm" onClick={() => openEditCompanyModal(company)}>
                              Edit
                            </button>
                            {canDelete && (
                              <button className="btn btn-sm btn-danger" onClick={() => deleteCompany(company)}>
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {expanded && (
                        <tr key={`${company.id}-sites`}>
                          <td colSpan={4} className="bg-slate-50/70 px-4 py-3 dark:bg-white/[0.03]">
                            <div className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-2">
                              Available Sites ({sites.length})
                            </div>
                            {sites.length === 0 ? (
                              <p className="text-sm text-gray-500 dark:text-gray-400">
                                No sites are currently listed for this company.
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                {sites.map(site => (
                                  <div
                                    key={site.id ?? `${company.id}-${site.name}`}
                                    className="rounded-lg border border-gray-200/70 bg-white/70 p-3 dark:border-white/10 dark:bg-white/[0.04]"
                                  >
                                    <div className="font-medium text-gray-900 dark:text-gray-100">{site.name || 'Unnamed site'}</div>
                                    {site.location && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{site.location}</div>}
                                    {site.description && <div className="mt-2 text-sm text-gray-600 dark:text-gray-300">{site.description}</div>}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CompanySetupModal
        open={showCompanyModal}
        editCompany={editingCompany}
        onClose={() => {
          setShowCompanyModal(false);
          setEditingCompany(null);
          loadCompanies();
        }}
        onCompanySelected={() => {
          // Refresh the companies register as company/site data changes in the modal.
          loadCompanies();
        }}
      />
    </div>
  );
}
