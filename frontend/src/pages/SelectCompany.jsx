/**
 * SelectCompany.jsx — Step 1 of the "Conduct Audit" flow
 *
 *   Conduct Audit → [Select/Create Company] → Select Checklists → Audit Details
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';

const COMPANY_KEY = 'audit_company_draft';
export function saveCompanyDraft(d) { sessionStorage.setItem(COMPANY_KEY, JSON.stringify(d)); }
export function getCompanyDraft()   { try { return JSON.parse(sessionStorage.getItem(COMPANY_KEY) || 'null'); } catch { return null; } }
export function clearCompanyDraft() { sessionStorage.removeItem(COMPANY_KEY); }

export default function SelectCompany() {
  const navigate = useNavigate();

  const [companies, setCompanies] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [loadErr,   setLoadErr]   = useState('');
  const [query,     setQuery]     = useState('');
  const [selected,  setSelected]  = useState(null);
  const [newName,   setNewName]   = useState('');
  const [sector,    setSector]    = useState('');
  const [site,      setSite]      = useState('');

  useEffect(() => {
    const draft = getCompanyDraft();
    if (draft?.company_id)                     setSelected(draft.company || null);
    if (draft?.company_name && !draft?.company_id) setNewName(draft.company_name);

    api.get('/companies/?ordering=name')
      .then(r => setCompanies(Array.isArray(r.data) ? r.data : (r.data?.results || [])))
      .catch(err => setLoadErr(apiErrMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Do not reveal saved companies until the user starts typing — an empty
    // search field must hide the list. Matching stays partial + case-insensitive.
    if (!q) return [];
    return companies.filter(c =>
      [c.name, c.sector, c.site, c.contact].some(v => (v || '').toLowerCase().includes(q))
    );
  }, [companies, query]);
  const hasQuery = query.trim().length > 0;

  const exactExists = companies.some(
    c => c.name.trim().toLowerCase() === newName.trim().toLowerCase()
  );

  const canContinue = Boolean(selected) || newName.trim().length >= 2;

  const handleContinue = () => {
    if (!canContinue) return;
    if (selected) {
      saveCompanyDraft({ company_id: selected.id, company_name: selected.name, company: selected });
    } else {
      saveCompanyDraft({ company_id: null, company_name: newName.trim(), sector: sector.trim(), site: site.trim() });
    }
    navigate('/audit/checklists');
  };

  return (
    <div className="page">
      <Navbar title="Conduct Audit" />
      <div className="content animate-fade-up">
        <div className="mb-5">
          <p className="page-label">Step 1 of 3</p>
          <h1 className="page-title !text-3xl">Select Company</h1>
        </div>

        {/* Step indicator */}
        <div className="steps">
          {[['Company', true], ['Checklists', false], ['Audit Details', false]].map(([label, active], i) => (
            <div key={label} className="contents">
              {i > 0 && <div className="step-line" />}
              <div className={`step ${active ? 'active' : ''}`}>
                <span>{i + 1}</span>
                {label}
              </div>
            </div>
          ))}
        </div>

        {loadErr && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg mb-4 bg-red-500/10 border border-red-500/20 text-sm text-red-700 dark:text-red-400">
            {loadErr}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {/* Search existing */}
        <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-6 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:bg-slate-800/80 dark:shadow-none">
          <label className="field-label mb-2 block text-slate-700 dark:text-slate-200" htmlFor="company-search">
            Search saved companies
          </label>
          <input
            id="company-search" type="search"
            placeholder="Type to search by name, sector or site…"
            value={query}
            onChange={e => { setQuery(e.target.value); setSelected(null); }}
            autoComplete="off" autoFocus
            className="mb-3"
          />

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-gray-500 dark:text-gray-400 text-sm">
              <span className="spinner" /> Loading companies…
            </div>
          ) : selected ? (
            // A company has been picked: close the dropdown and show the choice.
            // Typing in the search box clears the selection and reopens the list.
            <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm
                            bg-blue-50 border border-blue-300 text-blue-800
                            dark:bg-blue-500/10 dark:border-blue-500/30 dark:text-blue-300">
              <div>
                <span className="text-xs font-semibold mr-2">✓ Selected:</span>
                <span className="font-medium">{selected.name}</span>
                <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
                  {[selected.sector, selected.site].filter(Boolean).join(' · ') || '—'}
                </span>
              </div>
              <button type="button" className="text-xs font-semibold underline hover:no-underline"
                onClick={() => { setSelected(null); setQuery(''); }}>
                Change
              </button>
            </div>
          ) : !hasQuery ? (
            <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">
              Start typing above to search saved companies.
            </p>
          ) : (
            <div className="flex flex-col gap-1 max-h-72 overflow-y-auto" role="listbox" aria-label="Saved companies">
              {filtered.length === 0 ? (
                <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">
                  No saved company matches "{query}". Enter it as a new company below.
                </p>
              ) : filtered.map(c => (
                <button
                  key={c.id} type="button" role="option"
                  aria-selected={selected?.id === c.id}
                  className={`flex items-center justify-between w-full text-left px-3 py-2.5
                              rounded-lg text-sm transition-colors ${
                    selected?.id === c.id
                      ? 'bg-blue-50 border border-blue-300 text-blue-800 dark:bg-blue-500/10 dark:border-blue-500/30 dark:text-blue-300'
                      : 'border border-transparent text-slate-700 hover:bg-slate-50 hover:border-slate-200 dark:text-slate-300 dark:hover:bg-slate-700/40 dark:hover:border-slate-600'
                  }`}
                  onClick={() => { setSelected(c); setQuery(c.name); setNewName(''); }}
                >
                  <div>
                    <span className="font-medium">{c.name}</span>
                    <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
                      {[c.sector, c.site].filter(Boolean).join(' · ') || '—'}
                    </span>
                  </div>
                  {selected?.id === c.id && (
                    <span className="text-blue-700 dark:text-blue-400 text-xs font-semibold">✓</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* New company */}
        <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-6 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:bg-slate-800/80 dark:shadow-none">
          <label className="field-label mb-2 block" htmlFor="new-company">
            Or enter a new company
          </label>
          <input
            id="new-company" type="text"
            placeholder="New company name"
            value={newName}
            onChange={e => {
              setNewName(e.target.value);
              if (selected) { setSelected(null); setQuery(''); }
            }}
          />
          {newName.trim() && exactExists && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
              ⚠ A company with this name already exists — select it from the list above.
            </p>
          )}
          {newName.trim() && !exactExists && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="field">
                <label className="field-label" htmlFor="new-sector">Sector</label>
                <input id="new-sector" type="text" placeholder="e.g. Oil & Gas"
                  value={sector} onChange={e => setSector(e.target.value)} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="new-site">Site / Plant</label>
                <input id="new-site" type="text" placeholder="e.g. Refinery North"
                  value={site} onChange={e => setSite(e.target.value)} />
              </div>
              <p className="col-span-2 text-xs text-gray-500 dark:text-gray-400">
                This company will be saved for future audits.
              </p>
            </div>
          )}
        </div>

        </div>

        <button
          className="btn btn-primary btn-full !py-3 !text-base mt-6"
          disabled={!canContinue || (exactExists && !selected)}
          onClick={handleContinue}
        >
          Continue to Checklists →
        </button>
      </div>
    </div>
  );
}
