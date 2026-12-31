/**
 * SelectCompany.jsx — Step 1 of the "Conduct Audit" flow
 *
 * Conduct Audit → [Select/Create Company] → Select Checklists → Audit Details
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import CompanySetupModal from '../components/CompanySetupModal';

const COMPANY_KEY = 'audit_company_draft';
export function saveCompanyDraft(d) { sessionStorage.setItem(COMPANY_KEY, JSON.stringify(d)); }
export function getCompanyDraft() { try { return JSON.parse(sessionStorage.getItem(COMPANY_KEY) || 'null'); } catch { return null; } }
export function clearCompanyDraft() { sessionStorage.removeItem(COMPANY_KEY); }

// Site records are returned through the existing Company API as nested `sites`.
const getCompanySites = company => Array.isArray(company?.sites) ? company.sites : [];
const getSiteSummary = company => getCompanySites(company)
  .map(site => [site?.name, site?.location].filter(Boolean).join(' — '))
  .filter(Boolean)
  .join(', ');

export default function SelectCompany() {
  const navigate = useNavigate();

  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [newName, setNewName] = useState('');
  const [sector, setSector] = useState('');
  const [site, setSite] = useState('');
  const [companyDropdownOpen, setCompanyDropdownOpen] = useState(false);
  const [showAddCompanyModal, setShowAddCompanyModal] = useState(false);

  useEffect(() => {
    const draft = getCompanyDraft();
    if (draft?.company_id) setSelected(draft.company || null);
    if (draft?.company_name && !draft?.company_id) setNewName(draft.company_name);
    if (draft?.sector) setSector(draft.sector);
    if (draft?.site_name || draft?.site) setSite(draft.site_name || draft.site);

    api.get('/companies/?ordering=name')
      .then(r => setCompanies(Array.isArray(r.data) ? r.data : (r.data?.results || [])))
      .catch(err => setLoadErr(apiErrMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Keep saved companies hidden until the user types.
    if (!q) return companyDropdownOpen ? companies : [];
    return companies.filter(company => {
      const siteValues = getCompanySites(company).flatMap(site => [site?.name, site?.location]);
      return [company.name, company.sector, company.contact, ...siteValues]
        .some(value => (value || '').toLowerCase().includes(q));
    });
  }, [companies, query, companyDropdownOpen]);
  const hasQuery = query.trim().length > 0;

  const exactExists = companies.some(
    company => company.name.trim().toLowerCase() === newName.trim().toLowerCase()
  );

  const canContinue = Boolean(selected) || newName.trim().length >= 2;

  const handleContinue = () => {
    if (!canContinue) return;
    if (selected) {
      // Preserve associated Site records in the draft for later audit steps.
      saveCompanyDraft({
        company_id: selected.id,
        company_name: selected.name,
        company: selected,
        sites: getCompanySites(selected),
      });
    } else {
      const siteName = site.trim();
      // Retain `site` for existing downstream draft consumers and also provide
      // the explicit `site_name` key accepted by the updated backend.
      saveCompanyDraft({
        company_id: null,
        company_name: newName.trim(),
        sector: sector.trim(),
        site: siteName,
        site_name: siteName,
      });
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

        <div className="grid grid-cols-1 gap-5 items-start">
          <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-6 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:bg-slate-800/80 dark:shadow-none">
            <div className="flex items-end justify-between gap-3 flex-wrap mb-2">
              <label className="field-label block text-slate-700 dark:text-slate-200" htmlFor="company-search">
                Select company
              </label>
              <button type="button" className="btn btn-primary btn-sm"
                onClick={() => setShowAddCompanyModal(true)}>
                + Add Company
              </button>
            </div>

            <div className="relative">
              <input
                id="company-search" type="search"
                placeholder="Search by company name, sector or site…"
                value={query}
                onChange={e => {
                  setQuery(e.target.value);
                  setSelected(null);
                  setCompanyDropdownOpen(true);
                }}
                autoComplete="off" autoFocus
                className="mb-3 pr-12"
                aria-expanded={companyDropdownOpen}
                aria-controls="company-options"
              />
              <button type="button"
                className="absolute right-2 top-1/2 -translate-y-[calc(50%+6px)] h-8 w-8 rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200"
                aria-label={companyDropdownOpen ? 'Hide companies list' : 'Show companies list'}
                onClick={() => setCompanyDropdownOpen(open => !open)}>
                {companyDropdownOpen ? '▴' : '▾'}
              </button>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-gray-500 dark:text-gray-400 text-sm">
                <span className="spinner" /> Loading companies…
              </div>
            ) : selected ? (
              <div className="flex items-start justify-between gap-3 px-3 py-3 rounded-lg text-sm bg-blue-50 border border-blue-300 text-blue-800 dark:bg-blue-500/10 dark:border-blue-500/30 dark:text-blue-300">
                <div className="min-w-0">
                  <span className="text-xs font-semibold mr-2">✓ Selected:</span>
                  <span className="font-medium">{selected.name}</span>
                  <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {selected.sector || 'Sector not specified'}
                  </div>
                  {getCompanySites(selected).length > 0 && (
                    <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Sites: {getSiteSummary(selected)}
                    </div>
                  )}
                </div>
                <button type="button" className="text-xs font-semibold underline hover:no-underline"
                  onClick={() => { setSelected(null); setQuery(''); setCompanyDropdownOpen(true); }}>
                  Change
                </button>
              </div>
            ) : (
              <div
                id="company-options"
                className="flex flex-col gap-1 max-h-48 overflow-y-auto w-full"
                role="listbox"
                aria-label="Saved companies"
              >
                {filtered.length === 0 ? (
                  <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">
                    {hasQuery ? `No saved company matches “${query}”. Use Add Company to create it.` : 'No companies available.'}
                  </p>
                ) : filtered.map(company => (
                  <button
                    key={company.id} type="button" role="option"
                    aria-selected={selected?.id === company.id}
                    className="flex items-start justify-between w-full text-left px-3 py-2 rounded-lg border border-transparent text-sm text-slate-700 hover:bg-slate-50 hover:border-slate-200 dark:text-slate-300 dark:hover:bg-slate-700/40 dark:hover:border-slate-600 transition-colors"
                    onClick={() => {
                      setSelected(company);
                      setQuery(company.name);
                      setNewName('');
                      setCompanyDropdownOpen(false);
                    }}
                  >
                    <div className="min-w-0">
                      <span className="font-medium">{company.name}</span>
                      <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        Sector: {company.sector || '—'}
                      </div>
                      {getCompanySites(company).length > 0 && (
                        <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          Site(s): {getSiteSummary(company)}
                        </div>
                      )}
                    </div>
                    {selected?.id === company.id && <span className="text-blue-700 dark:text-blue-400 text-xs font-semibold">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <CompanySetupModal
          open={showAddCompanyModal}
          onClose={() => setShowAddCompanyModal(false)}
          onCompanySelected={company => {
            setCompanies(current => {
              const exists = current.some(item => String(item.id) === String(company.id));
              return exists ? current.map(item => String(item.id) === String(company.id) ? company : item) : [...current, company];
            });
            setSelected(company);
            setQuery(company.name || '');
            setNewName('');
            setSector(company.sector || '');
            setSite('');
            setCompanyDropdownOpen(false);
            setShowAddCompanyModal(false);
          }}
        />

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
