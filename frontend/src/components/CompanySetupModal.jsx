import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { apiErrMsg } from '../api/axios';
import '../styles/CompanySetupModal.css';

const blankCompany = { name: '', sector: '', contact: '', notes: '' };
const blankSite = { name: '', location: '', description: '' };

export default function CompanySetupModal({ open, onClose, onCompanySelected }) {
  const [companies, setCompanies] = useState([]);
  const [companyInput, setCompanyInput] = useState('');
  const [selectedCompany, setSelectedCompany] = useState(null);
  const [companyForm, setCompanyForm] = useState(blankCompany);
  const [sites, setSites] = useState([]);
  const [siteForms, setSiteForms] = useState([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [loadingSites, setLoadingSites] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadCompanies = useCallback(async () => {
    setLoadingCompanies(true);
    try {
      const response = await api.get('/companies/', { params: { ordering: 'name' } });
      const payload = response.data;
      setCompanies(Array.isArray(payload) ? payload : (payload?.results || []));
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setLoadingCompanies(false);
    }
  }, []);

  useEffect(() => {
    if (open) loadCompanies();
  }, [open, loadCompanies]);

  const matchingCompanies = useMemo(() => {
    const q = companyInput.trim().toLowerCase();
    return companies.filter(c => !q || (c.name || '').toLowerCase().includes(q));
  }, [companies, companyInput]);

  const exactCompany = useMemo(() => {
    const q = companyInput.trim().toLowerCase();
    return companies.find(c => (c.name || '').trim().toLowerCase() === q) || null;
  }, [companies, companyInput]);

  const chooseCompany = async company => {
    setSelectedCompany(company);
    setCompanyInput(company.name);
    setCompanyForm({ name: company.name || '', sector: company.sector || '', contact: company.contact || '', notes: company.notes || '' });
    setDropdownOpen(false);
    setError('');
    setMessage('');
    setLoadingSites(true);
    try {
      const response = await api.get(`/companies/${company.id}/sites/`);
      const payload = response.data;
      setSites(Array.isArray(payload) ? payload : (payload?.results || []));
    } catch (err) {
      setError(apiErrMsg(err));
      setSites(Array.isArray(company.sites) ? company.sites : []);
    } finally {
      setLoadingSites(false);
    }
    setSiteForms([]);
    onCompanySelected?.(company);
  };

  const startNewCompany = () => {
    setSelectedCompany(null);
    setCompanyForm({ ...blankCompany, name: companyInput.trim() });
    setSites([]);
    setSiteForms([]);
    setDropdownOpen(false);
    setError('');
    setMessage('');
  };

  const addSiteForm = () => setSiteForms(current => [...current, { ...blankSite, key: `${Date.now()}-${current.length}` }]);
  const updateSiteForm = (key, field, value) =>
    setSiteForms(current => current.map(form => form.key === key ? { ...form, [field]: value } : form));
  const removeSiteForm = key => setSiteForms(current => current.filter(form => form.key !== key));

  const submit = async event => {
    event.preventDefault();
    setError('');
    setMessage('');
    const companyName = companyForm.name.trim();
    if (companyName.length < 2) {
      setError('Enter a company name with at least 2 characters.');
      return;
    }
    if (!selectedCompany && exactCompany) {
      await chooseCompany(exactCompany);
      setError('This company already exists. It has been selected; add sites if needed.');
      return;
    }
    setSaving(true);
    try {
      let company = selectedCompany;
      if (!company) {
        const response = await api.post('/companies/', {
          name: companyName,
          sector: companyForm.sector.trim(),
          contact: companyForm.contact.trim(),
          notes: companyForm.notes.trim(),
        });
        company = response.data;
        setSelectedCompany(company);
        await loadCompanies();
      } else {
        // Company details are displayed for existing records; editing is intentionally not wired here.
      }

      const pendingSites = siteForms.filter(site => site.name.trim());
      const createdSites = [];
      for (const site of pendingSites) {
        const response = await api.post(`/companies/${company.id}/sites/`, {
          name: site.name.trim(),
          location: site.location.trim(),
          description: site.description.trim(),
        });
        createdSites.push(response.data);
      }
      if (createdSites.length) setSites(current => [...current, ...createdSites]);
      setSiteForms([]);
      setCompanyInput(company.name);
      setMessage(createdSites.length
        ? `Company saved and ${createdSites.length} site(s) added.`
        : selectedCompany ? 'Company selected.' : 'Company created.');
      onCompanySelected?.(company);
      await loadCompanies();
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="company-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="company-modal-title"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div className="company-modal">
        <header className="company-modal-header">
          <div>
            <h2 id="company-modal-title">Add Company</h2>
            <p>Select an existing company or enter a new company, then optionally add sites.</p>
          </div>
          <button type="button" className="company-modal-close" onClick={onClose} aria-label="Close">×</button>
        </header>

        <form onSubmit={submit} className="company-modal-body">
          <div className="company-picker">
            <label htmlFor="company-picker-input">Company name</label>
            <div className="company-picker-input-wrap">
              <input id="company-picker-input" value={companyInput}
                onChange={event => {
                  setCompanyInput(event.target.value);
                  setSelectedCompany(null);
                  setCompanyForm(current => ({ ...current, name: event.target.value }));
                  setDropdownOpen(true);
                  setSites([]);
                  setSiteForms([]);
                }}
                onFocus={() => setDropdownOpen(true)}
                placeholder="Type company name..." autoComplete="off" />
              <button type="button" className={`company-picker-arrow ${dropdownOpen ? 'is-open' : ''}`}
                onClick={() => setDropdownOpen(value => !value)} aria-label="Show companies">⌄</button>
            </div>

            {dropdownOpen && (
              <div className="company-picker-menu">
                {loadingCompanies ? <div className="company-picker-empty">Loading companies…</div> :
                  matchingCompanies.length ? matchingCompanies.map(company => (
                    <button type="button" className="company-picker-option" key={company.id}
                      onClick={() => chooseCompany(company)}>
                      <span className="company-picker-option-name">{company.name}</span>
                      <span className="company-picker-option-meta">{company.sector || 'Sector not specified'}</span>
                    </button>
                  )) : null}
                {!loadingCompanies && companyInput.trim().length >= 2 && !exactCompany && (
                  <button type="button" className="company-picker-create" onClick={startNewCompany}>
                    + Create new company “{companyInput.trim()}”
                  </button>
                )}
                {!loadingCompanies && !matchingCompanies.length && companyInput.trim().length < 2 &&
                  <div className="company-picker-empty">Start typing to search companies.</div>}
              </div>
            )}
          </div>

          {(companyInput.trim().length >= 2 || selectedCompany) && (
            <>
              <section className="company-details-panel">
                <div className="company-section-heading">
                  <div><h3>Company details</h3><p>{selectedCompany ? 'Existing company selected' : 'New company details'}</p></div>
                  <span className={`company-state-pill ${selectedCompany ? 'existing' : 'new'}`}>{selectedCompany ? 'Existing' : 'New'}</span>
                </div>
                <div className="company-form-grid">
                  <div className="company-modal-field">
                    <label htmlFor="company-sector">Sector</label>
                    <input id="company-sector" value={companyForm.sector}
                      onChange={event => setCompanyForm(current => ({ ...current, sector: event.target.value }))}
                      placeholder="e.g. Manufacturing" disabled={!!selectedCompany} />
                  </div>
                  <div className="company-modal-field">
                    <label htmlFor="company-contact">Contact</label>
                    <input id="company-contact" value={companyForm.contact}
                      onChange={event => setCompanyForm(current => ({ ...current, contact: event.target.value }))}
                      placeholder="Email / phone / contact person" disabled={!!selectedCompany} />
                  </div>
                </div>
                <div className="company-modal-field">
                  <label htmlFor="company-notes">Notes <span>(optional)</span></label>
                  <textarea id="company-notes" rows={2} value={companyForm.notes}
                    onChange={event => setCompanyForm(current => ({ ...current, notes: event.target.value }))}
                    placeholder="Additional company information" disabled={!!selectedCompany} />
                </div>
              </section>

              <section className="company-sites-panel">
                <div className="company-section-heading">
                  <div><h3>Sites <span className="company-count">{sites.length}</span></h3>
                    <p>{selectedCompany ? `Sites registered under ${selectedCompany.name}` : 'Add one or more sites (optional)'}</p></div>
                  <button type="button" className="company-add-site-icon" onClick={addSiteForm} title="Add site" aria-label="Add site">＋</button>
                </div>
                {loadingSites ? <p className="company-sites-empty">Loading sites…</p> :
                  sites.length ? <div className="company-site-list">{sites.map(site => (
                    <article className="company-site-existing" key={site.id}>
                      <div className="company-site-mark">⌖</div>
                      <div><strong>{site.name}</strong>{site.location && <p>{site.location}</p>}{site.description && <small>{site.description}</small>}</div>
                    </article>
                  ))}</div> : <p className="company-sites-empty">No sites added yet. Use ＋ to add a site.</p>}

                {siteForms.map((site, index) => (
                  <div className="company-site-form-card" key={site.key}>
                    <div className="company-site-form-title"><strong>New site {index + 1}</strong>
                      <button type="button" onClick={() => removeSiteForm(site.key)} aria-label="Remove site">×</button></div>
                    <div className="company-form-grid">
                      <div className="company-modal-field"><label>Site name *</label>
                        <input required value={site.name} onChange={event => updateSiteForm(site.key, 'name', event.target.value)} placeholder="Site / plant name" /></div>
                      <div className="company-modal-field"><label>Location</label>
                        <input value={site.location} onChange={event => updateSiteForm(site.key, 'location', event.target.value)} placeholder="City or address" /></div>
                    </div>
                    <div className="company-modal-field"><label>Description <span>(optional)</span></label>
                      <textarea rows={2} value={site.description} onChange={event => updateSiteForm(site.key, 'description', event.target.value)} placeholder="Site description" /></div>
                  </div>
                ))}
              </section>
            </>
          )}

          {(error || message) && <div className={`company-modal-alert ${error ? 'error' : 'success'}`}>{error || message}</div>}
          <footer className="company-modal-footer">
            <button type="button" className="company-btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="company-btn-primary" disabled={saving || companyInput.trim().length < 2}>
              {saving ? 'Saving…' : selectedCompany ? 'Save site changes' : 'Create company'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
