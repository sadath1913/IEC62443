/** CompanyAssets.jsx — /companies/:id/assets : OT asset inventory (BR-11 ingestion API UI). */
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import { useAuth } from '../context/AuthContext';

export default function CompanyAssets() {
  const { id } = useParams();
  const { canCreate } = useAuth();
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('import');
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    api.get(`/companies/${id}/assets/`, { params: { search: search || undefined } })
      .then(r => { setRows(r.data.results); setCount(r.data.count); setErr(''); })
      .catch(e => setErr(apiErrMsg(e)));
  }, [id, search]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const upload = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(''); setMsg('');
    const fd = new FormData(); fd.append('file', file); fd.append('source', source);
    try {
      const r = await api.post(`/companies/${id}/assets/`, fd);
      setMsg(`Imported: ${r.data.created} created, ${r.data.updated} updated, ${r.data.rejected.length} rejected.`);
      load();
    } catch (ex) { setErr(apiErrMsg(ex)); }
    e.target.value = '';
  };

  return (
    <div className="page">
      <Navbar title="Asset inventory" />
      <div className="content animate-fade-up">
        <div className="page-header"><div><p className="page-label">Company</p><h1 className="page-title">OT asset inventory</h1></div></div>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 leading-relaxed">
          Assets are ingested from an external asset-inventory / CMDB export (CSV or JSON), or pushed to
          <code className="mx-1">POST /api/companies/{id}/assets/</code>. Records are matched by source + external id, so re-importing updates them.
        </p>
        {err && <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400 mb-3">{err}</div>}
        {msg && <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400 mb-3">{msg}</div>}
        <div className="flex flex-wrap gap-2 items-center mb-4">
          <input className="w-64" placeholder="Search assets…" value={search} onChange={e => setSearch(e.target.value)} />
          {canCreate && (<>
            <input className="w-40" placeholder="Source system" value={source} onChange={e => setSource(e.target.value)} />
            <label className="btn btn-primary cursor-pointer">Import CSV / JSON
              <input type="file" accept=".csv,.json" className="hidden" onChange={upload} /></label>
          </>)}
          <span className="text-sm text-gray-500 dark:text-gray-400 ml-auto">{count} asset(s)</span>
        </div>
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
              {['Name', 'Type', 'Vendor / model', 'Firmware', 'IP', 'Location', 'Criticality', 'Source'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-gray-500 dark:text-gray-400">No assets yet.</td></tr>}
              {rows.map(a => (
                <tr key={a.id} className="border-t border-gray-200/10">
                  <td className="px-3 py-2 font-medium text-gray-900 dark:text-gray-100">{a.name}</td><td className="px-3 py-2">{a.asset_type || '—'}</td>
                  <td className="px-3 py-2">{[a.vendor, a.model].filter(Boolean).join(' ') || '—'}</td><td className="px-3 py-2">{a.firmware || '—'}</td>
                  <td className="px-3 py-2 font-mono text-xs">{a.ip_address || '—'}</td><td className="px-3 py-2">{a.location || '—'}</td>
                  <td className="px-3 py-2">{a.criticality || '—'}</td><td className="px-3 py-2 text-gray-500 dark:text-gray-400">{a.source}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
