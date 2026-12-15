/**
 * Companies.jsx — searchable / sortable register of audited companies.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';

export default function Companies() {
  const navigate = useNavigate();
  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');
  const [query,   setQuery]   = useState('');
  const [sort,    setSort]    = useState('name');

  useEffect(() => {
    setLoading(true);
    api.get(`/companies/?ordering=${encodeURIComponent(sort)}`)
      .then(r => setRows(Array.isArray(r.data) ? r.data : (r.data?.results || [])))
      .catch(err => setError(apiErrMsg(err)))
      .finally(() => setLoading(false));
  }, [sort]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(c =>
      [c.name, c.sector, c.site, c.contact].some(v => (v || '').toLowerCase().includes(q))
    );
  }, [rows, query]);

  return (
    <div className="page">
      <Navbar title="Companies" />
      <div className="content animate-fade-up">
        <div className="page-header">
          <h1 className="page-title">Companies</h1>
          <button className="btn btn-primary ml-auto" onClick={() => navigate('/audit/new')}>
            + New Audit
          </button>
        </div>

        {/* Filters */}
        <div className="card mb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="field">
              <label className="field-label" htmlFor="co-search">Search</label>
              <input id="co-search" type="search" placeholder="Name, sector, site or contact…"
                value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="co-sort">Sort by</label>
              <select id="co-sort" value={sort} onChange={e => setSort(e.target.value)}>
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
                  <th>Company</th><th>Sector</th><th>Site</th><th>Contact</th><th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-10 text-gray-500 dark:text-gray-400">
                      No companies found.
                    </td>
                  </tr>
                ) : filtered.map(c => (
                  <tr key={c.id}>
                    <td><strong className="text-gray-900 dark:text-gray-100">{c.name}</strong></td>
                    <td>{c.sector || '—'}</td>
                    <td>{c.site || '—'}</td>
                    <td>{c.contact || '—'}</td>
                    <td><button className="btn btn-sm" onClick={() => navigate(`/companies/${c.id}/assets`)}>Assets</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
