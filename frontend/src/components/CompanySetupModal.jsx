import { useCallback, useEffect, useMemo, useState } from 'react';
import api, { apiErrMsg } from '../api/axios';
import '../styles/CompanySetupModal.css';

const blankCompany = { name: '', sector: '', contact: '', notes: '' };
const blankSite = { name: '', location: '', description: '' };

export default function CompanySetupModal({ open, onClose, onCompanySelected, editCompany = null, currentUserRole = '' }) {
  const isEditMode = Boolean(editCompany);
  const [companies, setCompanies] = useState([]);
  const [companyInput, setCompanyInput] = useState('');
  const [selectedCompany, setSelectedCompany] = useState(null);
  const [companyForm, setCompanyForm] = useState(blankCompany);
  const [sites, setSites] = useState([]);
  const [deletedSiteIds, setDeletedSiteIds] = useState([]);
  const [siteForms, setSiteForms] = useState([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [resolvedRole, setResolvedRole] = useState(currentUserRole);
  const [siteDeleteTarget, setSiteDeleteTarget] = useState(null);
  const [siteDeleteStep, setSiteDeleteStep] = useState(0);
  const roleKey = String(currentUserRole || resolvedRole || '').toLowerCase().replace(/[-_ ]/g, '');
  const canDeleteSites = roleKey === 'admin' || roleKey === 'superadmin';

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
    if (!open) return;
    setError('');
    setMessage('');
    setSiteForms([]);
    setDeletedSiteIds([]);
    if (editCompany) {
      setSelectedCompany(editCompany);
      setCompanyInput(editCompany.name || '');
      setCompanyForm({
        name: editCompany.name || '',
        sector: editCompany.sector || '',
        contact: editCompany.contact || '',
        notes: editCompany.notes || '',
      });
      setSites(Array.isArray(editCompany.sites) ? editCompany.sites : []);
    } else {
      setSelectedCompany(null);
      setCompanyInput('');
      setCompanyForm(blankCompany);
      setSites([]);
    }
    loadCompanies();
    if (!currentUserRole) {
      api.get('/me/').then(response => {
        const user = response.data || {};
        setResolvedRole(user.role || user.profile?.role || user.user?.role || user.user?.profile?.role || '');
      }).catch(() => {});
    } else {
      setResolvedRole(currentUserRole);
    }
  }, [open, editCompany, loadCompanies, currentUserRole]);

  const matchingCompanies = useMemo(() => {
    const q = companyInput.trim().toLowerCase();
    return companies.filter(c => !q || (c.name || '').toLowerCase().includes(q));
  }, [companies, companyInput]);

  const exactCompany = useMemo(() => {
    const q = companyInput.trim().toLowerCase();
    return companies.find(c => (c.name || '').trim().toLowerCase() === q) || null;
  }, [companies, companyInput]);

  const chooseCompany = company => {
    setSelectedCompany(company);
    setCompanyInput(company.name || '');
    setCompanyForm({ name: company.name || '', sector: company.sector || '', contact: company.contact || '', notes: company.notes || '' });
    setSites(Array.isArray(company.sites) ? company.sites : []);
    setDeletedSiteIds([]);
    setSiteForms([]);
    setDropdownOpen(false);
    setError('');
    setMessage('');
    onCompanySelected?.(company);
  };

  const startNewCompany = () => {
    setSelectedCompany(null);
    setCompanyForm({ ...blankCompany, name: companyInput.trim() });
    setSites([]);
    setDeletedSiteIds([]);
    setSiteForms([]);
    setDropdownOpen(false);
    setError('');
    setMessage('');
  };

  const addSiteForm = () => setSiteForms(current => [...current, { ...blankSite, key: `${Date.now()}-${current.length}` }]);
  const updateSiteForm = (key, field, value) =>
    setSiteForms(current => current.map(form => form.key === key ? { ...form, [field]: value } : form));
  const removeSiteForm = key => setSiteForms(current => current.filter(form => form.key !== key));
  const updateExistingSite = (siteId, field, value) =>
    setSites(current => current.map(site => site.id === siteId ? { ...site, [field]: value } : site));
  const requestExistingSiteDelete = site => {
    if (!canDeleteSites) return;
    setSiteDeleteTarget(site);
    setSiteDeleteStep(1);
  };
  const confirmExistingSiteDelete = () => {
    if (siteDeleteStep === 1) {
      setSiteDeleteStep(2);
      return;
    }
    if (siteDeleteTarget?.id) {
      setSites(current => current.filter(item => item.id !== siteDeleteTarget.id));
      setDeletedSiteIds(current => current.includes(siteDeleteTarget.id) ? current : [...current, siteDeleteTarget.id]);
    }
    setSiteDeleteTarget(null);
    setSiteDeleteStep(0);
  };

  const submit = async event => {
    event.preventDefault();
    setError('');
    setMessage('');
    const companyName = (companyForm.name || companyInput).trim();
    if (companyName.length < 2) {
      setError('Enter a company name with at least 2 characters.');
      return;
    }
    if (!isEditMode && !selectedCompany && exactCompany) {
      chooseCompany(exactCompany);
      setMessage('This company already exists. It has been selected; add sites if needed.');
      return;
    }

    const pendingSites = siteForms
      .filter(site => site.name.trim())
      .map(site => ({ name: site.name.trim(), location: site.location.trim(), description: site.description.trim() }));
    setSaving(true);
    try {
      let company;
      if (isEditMode) {
        const payload = {
          name: companyName,
          sector: companyForm.sector.trim(),
          contact: companyForm.contact.trim(),
          notes: companyForm.notes.trim(),
          sites: [
            ...sites.filter(site => site.id && !deletedSiteIds.includes(site.id)).map(site => ({
              id: site.id,
              name: (site.name || '').trim(),
              location: (site.location || '').trim(),
              description: (site.description || '').trim(),
            })),
            ...pendingSites,
          ],
          delete_site_ids: deletedSiteIds,
        };
        const response = await api.patch(`/companies/${editCompany.id}/`, payload);
        company = response.data;
        setMessage('Company and site changes saved.');
      } else if (!selectedCompany) {
        const response = await api.post('/companies/', {
          name: companyName,
          sector: companyForm.sector.trim(),
          contact: companyForm.contact.trim(),
          notes: companyForm.notes.trim(),
          sites: pendingSites,
        });
        company = response.data;
        setSelectedCompany(company);
        setMessage(`Company created${pendingSites.length ? ` with ${pendingSites.length} site(s)` : ''}.`);
      } else {
        const response = await api.patch(`/companies/${selectedCompany.id}/`, {
          sites: pendingSites,
        });
        company = response.data;
        setMessage(pendingSites.length ? `${pendingSites.length} site(s) added to the company.` : 'Company selected.');
      }

      setSiteForms([]);
      setCompanyInput(company.name || companyName);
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
            <h2 id="company-modal-title">{isEditMode ? 'Edit Company' : 'Add Company'}</h2>
            <p>{isEditMode ? 'Update company details and manage its sites.' : 'Select an existing company or enter a new company, then optionally add sites.'}</p>
          </div>
          <button type="button" className="company-modal-close" onClick={onClose} aria-label="Close">×</button>
        </header>

        <form onSubmit={submit} className="company-modal-body">
          {!isEditMode && <div className="company-picker">
            <label htmlFor="company-picker-input">Company name</label>
            <div className="company-picker-input-wrap">
              <input id="company-picker-input" value={companyInput}
                onChange={event => {
                  setCompanyInput(event.target.value);
                  setSelectedCompany(null);
                  setCompanyForm(current => ({ ...current, name: event.target.value }));
                  setDropdownOpen(true);
                  setSites([]);
                  setDeletedSiteIds([]);
                  setSiteForms([]);
                }}
                onFocus={() => setDropdownOpen(true)}
                placeholder="Type company name..." autoComplete="off" />
              <button type="button" className={`company-picker-arrow ${dropdownOpen ? 'is-open' : ''}`}
                onClick={() => setDropdownOpen(value => !value)} aria-label="Show companies">⌄</button>
            </div>
            {dropdownOpen && <div className="company-picker-menu">
              {loadingCompanies ? <div className="company-picker-empty">Loading companies…</div> :
                matchingCompanies.map(company => <button type="button" className="company-picker-option" key={company.id}
                  onClick={() => chooseCompany(company)}>
                  <span className="company-picker-option-name">{company.name}</span>
                  <span className="company-picker-option-meta">{company.sector || 'Sector not specified'}</span>
                </button>)}
              {!loadingCompanies && companyInput.trim().length >= 2 && !exactCompany &&
                <button type="button" className="company-picker-create" onClick={startNewCompany}>+ Create new company “{companyInput.trim()}”</button>}
              {!loadingCompanies && !matchingCompanies.length && companyInput.trim().length < 2 &&
                <div className="company-picker-empty">Start typing to search companies.</div>}
            </div>}
          </div>}

          {(companyInput.trim().length >= 0 || selectedCompany || isEditMode) && <>
            <section className="company-details-panel">
              <div className="company-section-heading">
                <div><h3>Company details</h3><p>{selectedCompany && !isEditMode ? 'Existing company selected' : 'Company details'}</p></div>
                <span className={`company-state-pill ${selectedCompany && !isEditMode ? 'existing' : 'new'}`}>{selectedCompany && !isEditMode ? 'Existing' : isEditMode ? 'Edit' : 'New'}</span>
              </div>
              {isEditMode && <div className="company-modal-field"><label>Company name *</label>
                <input required value={companyForm.name} onChange={event => setCompanyForm(current => ({ ...current, name: event.target.value }))} /></div>}
              <div className="company-form-grid">
                <div className="company-modal-field"><label>Sector</label>
                  <input value={companyForm.sector} onChange={event => setCompanyForm(current => ({ ...current, sector: event.target.value }))}
                    placeholder="e.g. Manufacturing" disabled={!!selectedCompany && !isEditMode} /></div>
                <div className="company-modal-field"><label>Contact</label>
                  <input value={companyForm.contact} onChange={event => setCompanyForm(current => ({ ...current, contact: event.target.value }))}
                    placeholder="Email / phone / contact person" disabled={!!selectedCompany && !isEditMode} /></div>
              </div>
              <div className="company-modal-field"><label>Notes <span>(optional)</span></label>
                <textarea rows={2} value={companyForm.notes} onChange={event => setCompanyForm(current => ({ ...current, notes: event.target.value }))}
                  placeholder="Additional company information" disabled={!!selectedCompany && !isEditMode} /></div>
            </section>

            <section className="company-sites-panel">
              <div className="company-section-heading">
                <div><h3>Sites <span className="company-count">{sites.length}</span></h3>
                  <p>{selectedCompany ? `Sites registered under ${selectedCompany.name}` : 'Add one or more sites (optional)'}</p></div>
                <button type="button" className="company-add-site-icon" onClick={addSiteForm} title="Add site" aria-label="Add site">＋</button>
              </div>
              {sites.length ? <div className="company-site-list">{sites.map((site, index) => (
                <article className="company-site-existing" key={site.id ?? `${site.name}-${index}`}>
                  <div className="company-site-mark">⌖</div>
                  <div className="company-site-existing-details">
                    {isEditMode && site.id ? <>
                      <input aria-label="Site name" value={site.name || ''} onChange={event => updateExistingSite(site.id, 'name', event.target.value)} />
                      <input aria-label="Site location" value={site.location || ''} onChange={event => updateExistingSite(site.id, 'location', event.target.value)} placeholder="Location" />
                      <textarea aria-label="Site description" rows={2} value={site.description || ''} onChange={event => updateExistingSite(site.id, 'description', event.target.value)} placeholder="Description (optional)" />
                    </> : <>
                      <strong>{site.name}</strong>{site.location && <p>{site.location}</p>}{site.description && <small>{site.description}</small>}
                    </>}
                  </div>
                  {isEditMode && site.id && canDeleteSites && <button type="button" className="company-site-delete" onClick={() => requestExistingSiteDelete(site)}>Delete site</button>}
                </article>
              ))}</div> : <p className="company-sites-empty">No sites added yet. Use ＋ to add a site.</p>}

              {siteForms.map((site, index) => <div className="company-site-form-card" key={site.key}>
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
              </div>)}
            </section>
          </>}

          {(error || message) && <div className={`company-modal-alert ${error ? 'error' : 'success'}`}>{error || message}</div>}
          <footer className="company-modal-footer">
            <button type="button" className="company-btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="company-btn-primary" disabled={saving || companyInput.trim().length < 2}>
              {saving ? 'Saving…' : isEditMode ? 'Save changes' : selectedCompany ? 'Add site(s)' : 'Create company'}
            </button>
          </footer>
        </form>
      </div>
      {siteDeleteTarget && (
        <div className="company-delete-overlay" role="alertdialog" aria-modal="true" aria-labelledby="site-delete-title">
          <div className="company-delete-dialog">
            <div className="company-delete-icon">!</div>
            <h3 id="site-delete-title">{siteDeleteStep === 1 ? 'Delete this site?' : 'Confirm permanent deletion'}</h3>
            <p>{siteDeleteStep === 1
              ? `You are about to delete “${siteDeleteTarget.name}”. Associated systems, assets and audits linked to this site may also be removed.`
              : `Final confirmation: permanently delete “${siteDeleteTarget.name}” and its linked records? This action cannot be undone.`}</p>
            <div className="company-delete-actions">
              <button type="button" className="company-btn-secondary" onClick={() => { setSiteDeleteTarget(null); setSiteDeleteStep(0); }}>Cancel</button>
              <button type="button" className="company-btn-danger" onClick={confirmExistingSiteDelete}>
                {siteDeleteStep === 1 ? 'Continue' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
