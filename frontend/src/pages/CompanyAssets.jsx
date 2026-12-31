
/** CompanyAssets.jsx — Global OT asset inventory */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import '../styles/Assetmain.css';
const getValue = (obj, ...keys) => {
  for (const key of keys) {
    const value = obj?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return '';
};

const getCompany = a => String(getValue(a, 'company_name', 'company'));
const getSite = a => String(getValue(a, 'site_name', 'site'));
const getSystem = a => String(getValue(a, 'system_name', 'system'));
const getZone = a => String(getValue(a, 'zone_name', 'zone'));

const uniqueValues = values =>
  [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));

export default function CompanyAssets() {
  const { isAdmin, isAuditor, isSuperAdmin } = useAuth();

  const canEditAsset = isAdmin || isSuperAdmin || isAuditor;
  const canDeleteAsset = isAdmin || isSuperAdmin;

  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [search, setSearch] = useState('');

  const [companies, setCompanies] = useState([]);
  const [sites, setSites] = useState([]);
  const [systems, setSystems] = useState([]);
  const [zones, setZones] = useState([]);

  const [selectedCompanies, setSelectedCompanies] = useState([]);
  const [selectedSites, setSelectedSites] = useState([]);
  const [selectedSystems, setSelectedSystems] = useState([]);
  const [selectedZones, setSelectedZones] = useState([]);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [editingAsset, setEditingAsset] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get('/assets/', {
        params: { search: search || undefined },
      });

      const data = response.data;
      const assetRows = Array.isArray(data)
        ? data
        : Array.isArray(data?.results)
          ? data.results
          : [];

      setRows(assetRows);
      setCount(data?.count ?? assetRows.length);
      setError('');
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(loadAssets, 250);
    return () => clearTimeout(timer);
  }, [loadAssets]);

  // Build Company options from the loaded global inventory.
  useEffect(() => {
    setCompanies(uniqueValues(rows.map(getCompany)));
  }, [rows]);

  // Company -> Site
  useEffect(() => {
    const availableSites = rows
      .filter(a =>
        selectedCompanies.length === 0 ||
        selectedCompanies.includes(getCompany(a))
      )
      .map(getSite);

    setSites(uniqueValues(availableSites));
    setSelectedSites(previous =>
      previous.filter(site => availableSites.includes(site))
    );
  }, [rows, selectedCompanies]);

  // Site -> System
  useEffect(() => {
    const availableSystems = rows
      .filter(a =>
        (selectedCompanies.length === 0 ||
          selectedCompanies.includes(getCompany(a))) &&
        (selectedSites.length === 0 ||
          selectedSites.includes(getSite(a)))
      )
      .map(getSystem);

    setSystems(uniqueValues(availableSystems));
    setSelectedSystems(previous =>
      previous.filter(system => availableSystems.includes(system))
    );
  }, [rows, selectedCompanies, selectedSites]);

  // System -> Zone
  useEffect(() => {
    const availableZones = rows
      .filter(a =>
        (selectedCompanies.length === 0 ||
          selectedCompanies.includes(getCompany(a))) &&
        (selectedSites.length === 0 ||
          selectedSites.includes(getSite(a))) &&
        (selectedSystems.length === 0 ||
          selectedSystems.includes(getSystem(a)))
      )
      .map(getZone);

    setZones(uniqueValues(availableZones));
    setSelectedZones(previous =>
      previous.filter(zone => availableZones.includes(zone))
    );
  }, [rows, selectedCompanies, selectedSites, selectedSystems]);

  const filteredRows = useMemo(() => {
    return rows.filter(asset =>
      (selectedCompanies.length === 0 ||
        selectedCompanies.includes(getCompany(asset))) &&
      (selectedSites.length === 0 ||
        selectedSites.includes(getSite(asset))) &&
      (selectedSystems.length === 0 ||
        selectedSystems.includes(getSystem(asset))) &&
      (selectedZones.length === 0 ||
        selectedZones.includes(getZone(asset)))
    );
  }, [
    rows,
    selectedCompanies,
    selectedSites,
    selectedSystems,
    selectedZones,
  ]);

  const handleMultiSelect = (event, setter) => {
    const values = Array.from(event.target.selectedOptions).map(
      option => option.value
    );
    setter(values);
  };

  const clearFilters = () => {
    setSelectedCompanies([]);
    setSelectedSites([]);
    setSelectedSystems([]);
    setSelectedZones([]);
    setSearch('');
  };

  const handleEdit = asset => {
    setEditingAsset({
      ...asset,
      name: asset.name || '',
      asset_type: asset.asset_type || '',
      vendor: asset.vendor || '',
      model: asset.model || '',
      firmware: asset.firmware || '',
      ip_address: asset.ip_address || '',
      location: asset.location || '',
      criticality: asset.criticality || '',
    });
  };

  const handleSave = async () => {
    if (!editingAsset) return;

    setSaving(true);
    setError('');

    try {
      await api.put(`/assets/${editingAsset.id}/`, {
        name: editingAsset.name,
        asset_type: editingAsset.asset_type,
        vendor: editingAsset.vendor,
        model: editingAsset.model,
        firmware: editingAsset.firmware,
        ip_address: editingAsset.ip_address,
        location: editingAsset.location,
        criticality: editingAsset.criticality,
      });

      setEditingAsset(null);
      await loadAssets();
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async asset => {
    const confirmed = window.confirm(
      `Are you sure you want to delete asset "${asset.name}"?`
    );

    if (!confirmed) return;

    setError('');

    try {
      await api.delete(`/assets/${asset.id}/`);
      await loadAssets();
    } catch (err) {
      setError(apiErrMsg(err));
    }
  };

  return (
    <div className="page">
      <Navbar title="Asset Inventory" />

      <div className="content animate-fade-up">
        <div className="page-header">
          <div>
            <p className="page-label">OT Security</p>
            <h1 className="page-title">OT Asset Inventory</h1>
          </div>

          <span className="text-sm text-gray-500 dark:text-gray-400">
            {filteredRows.length} asset(s)
          </span>
        </div>

        {error && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400 mb-4">
            {error}
          </div>
        )}

        {/* Search and cascading filters */}
        <div className="card mb-4">
          <div className="flex flex-wrap gap-3 items-end">
            <div className="field flex-1 min-w-[200px]">
              <label className="field-label" htmlFor="asset-search">
                Search
              </label>
              <input
                id="asset-search"
                type="search"
                placeholder="Search assets..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>

            <div className="field min-w-[170px]">
              <label className="field-label" htmlFor="asset-company-filter">
                Company
              </label>
              <select
                id="asset-company-filter"
                multiple
                value={selectedCompanies}
                onChange={e =>
                  handleMultiSelect(e, setSelectedCompanies)
                }
                size={3}
              >
                {companies.map(company => (
                  <option key={company} value={company}>
                    {company}
                  </option>
                ))}
              </select>
            </div>

            <div className="field min-w-[170px]">
              <label className="field-label" htmlFor="asset-site-filter">
                Site
              </label>
              <select
                id="asset-site-filter"
                multiple
                value={selectedSites}
                onChange={e => handleMultiSelect(e, setSelectedSites)}
                size={3}
                disabled={sites.length === 0}
              >
                {sites.map(site => (
                  <option key={site} value={site}>
                    {site}
                  </option>
                ))}
              </select>
            </div>

            <div className="field min-w-[170px]">
              <label className="field-label" htmlFor="asset-system-filter">
                System
              </label>
              <select
                id="asset-system-filter"
                multiple
                value={selectedSystems}
                onChange={e =>
                  handleMultiSelect(e, setSelectedSystems)
                }
                size={3}
                disabled={systems.length === 0}
              >
                {systems.map(system => (
                  <option key={system} value={system}>
                    {system}
                  </option>
                ))}
              </select>
            </div>

            <div className="field min-w-[170px]">
              <label className="field-label" htmlFor="asset-zone-filter">
                Zone
              </label>
              <select
                id="asset-zone-filter"
                multiple
                value={selectedZones}
                onChange={e => handleMultiSelect(e, setSelectedZones)}
                size={3}
                disabled={zones.length === 0}
              >
                {zones.map(zone => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          </div>

          <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
            Hold Ctrl (Windows) or Cmd (Mac) to select multiple values.
          </p>
        </div>

        {/* Asset table */}
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
                {[
                  'Asset',
                  'Company',
                  'Site',
                  'System',
                  'Zone',
                  'Type',
                  'Vendor / Model',
                  'Firmware',
                  'IP Address',
                  'Location',
                  'Criticality',
                  'Actions',
                ].map(header => (
                  <th key={header} className="px-3 py-3">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr>
                  <td
                    colSpan={12}
                    className="px-3 py-8 text-center text-gray-500 dark:text-gray-400"
                  >
                    <span className="spinner" /> Loading assets...
                  </td>
                </tr>
              )}

              {!loading && filteredRows.length === 0 && (
                <tr>
                  <td
                    colSpan={12}
                    className="px-3 py-8 text-center text-gray-500 dark:text-gray-400"
                  >
                    No assets found.
                  </td>
                </tr>
              )}

              {!loading &&
                filteredRows.map(asset => (
                  <tr
                    key={asset.id}
                    className="border-t border-gray-200/10"
                  >
                    <td className="px-3 py-3 font-medium text-gray-900 dark:text-gray-100">
                      {asset.name || '—'}
                    </td>

                    <td className="px-3 py-3">{getCompany(asset) || '—'}</td>
                    <td className="px-3 py-3">{getSite(asset) || '—'}</td>
                    <td className="px-3 py-3">{getSystem(asset) || '—'}</td>
                    <td className="px-3 py-3">{getZone(asset) || '—'}</td>
                    <td className="px-3 py-3">{asset.asset_type || '—'}</td>

                    <td className="px-3 py-3">
                      {[asset.vendor, asset.model]
                        .filter(Boolean)
                        .join(' ') || '—'}
                    </td>

                    <td className="px-3 py-3">{asset.firmware || '—'}</td>

                    <td className="px-3 py-3 font-mono text-xs">
                      {asset.ip_address || '—'}
                    </td>

                    <td className="px-3 py-3">{asset.location || '—'}</td>
                    <td className="px-3 py-3">{asset.criticality || '—'}</td>

                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        {canEditAsset && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handleEdit(asset)}
                          >
                            Edit
                          </button>
                        )}

                        {canDeleteAsset && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => handleDelete(asset)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {/* Edit Asset Modal */}
        {editingAsset && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="card w-full max-w-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Edit Asset
                </h2>

                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setEditingAsset(null)}
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  ['name', 'Asset Name'],
                  ['asset_type', 'Asset Type'],
                  ['vendor', 'Vendor'],
                  ['model', 'Model'],
                  ['firmware', 'Firmware'],
                  ['ip_address', 'IP Address'],
                  ['location', 'Location'],
                  ['criticality', 'Criticality'],
                ].map(([field, label]) => (
                  <div className="field" key={field}>
                    <label className="field-label">{label}</label>
                    <input
                      value={editingAsset[field] || ''}
                      onChange={e =>
                        setEditingAsset(previous => ({
                          ...previous,
                          [field]: e.target.value,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 mt-6">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditingAsset(null)}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSave}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
