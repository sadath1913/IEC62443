/** Search.jsx — /search : search, sort and filter across assessments, requirements, evidence and findings. */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import { SEVERITIES, SeverityChip, StatusChip, fmtDate } from '../utils/govUi';

const TYPES = [['assessments', 'Assessments'], ['requirements', 'Requirements'], ['evidence', 'Evidence'], ['findings', 'Findings']];

export default function Search() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [types, setTypes] = useState(TYPES.map(t => t[0]));
  const [sort, setSort] = useState('relevance');
  const [part, setPart] = useState('');
  const [severity, setSeverity] = useState('');
  const [site, setSite] = useState(''); const [system, setSystem] = useState(''); const [cycle, setCycle] = useState('');
  const [parts, setParts] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => { api.get('/standards/parts/').then(r => setParts(r.data)).catch(() => {}); }, []);
  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => {
      api.get('/search/', { params: { q, types: types.join(','), sort, part: part || undefined,
        severity: severity || undefined, site: site || undefined, system: system || undefined,
        audit_cycle: cycle || undefined, limit: 25 } })
        .then(r => { setData(r.data); setError(''); })
        .catch(e => setError(apiErrMsg(e)))
        .finally(() => setLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, types, sort, part, severity, site, system, cycle]);

  const toggle = t => setTypes(p => p.includes(t) ? p.filter(x => x !== t) : [...p, t]);
  const R = data?.results || {}; const C = data?.counts || {};

  const Section = ({ id, title, children }) => !types.includes(id) ? null : (
    <section className="card mb-4" data-testid={`results-${id}`}>
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-2">{title} <span className="text-gray-500 dark:text-gray-400 text-sm">({C[id] ?? 0})</span></h2>
      {(R[id] || []).length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">No matches.</p> : children}
    </section>);

  return (
    <div className="page">
      <Navbar title="Search" />
      <div className="content animate-fade-up">
        <div className="page-header"><div><p className="page-label">Everything</p><h1 className="page-title">Search</h1></div></div>
        <div className="flex flex-wrap gap-2 mb-3">
          <input autoFocus className="flex-1 min-w-[260px]" placeholder="Search assessments, requirements, evidence, findings…" value={q} onChange={e => setQ(e.target.value)} />
          <select className="w-44" value={sort} onChange={e => setSort(e.target.value)}>
            <option value="relevance">Sort: relevance / newest</option><option value="name">Sort: name A–Z</option>
            <option value="newest">Sort: newest</option><option value="oldest">Sort: oldest</option></select>
        </div>
        <div className="flex flex-wrap gap-2 items-center mb-4">
          {TYPES.map(([v, l]) => <label key={v} className="flex items-center gap-1 text-sm text-gray-700 dark:text-gray-300"><input type="checkbox" checked={types.includes(v)} onChange={() => toggle(v)} /> {l}</label>)}
          <select className="w-48" value={part} onChange={e => setPart(e.target.value)}>
            <option value="">All IEC 62443 parts</option>{parts.map(p => <option key={p.part} value={p.part}>{p.part === 'other' ? 'Other' : `Part ${p.part}`}</option>)}</select>
          <select className="w-40" value={severity} onChange={e => setSeverity(e.target.value)}>
            <option value="">Any severity</option>{SEVERITIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
          <input className="w-32" placeholder="Site" value={site} onChange={e => setSite(e.target.value)} />
          <input className="w-32" placeholder="System" value={system} onChange={e => setSystem(e.target.value)} />
          <input className="w-32" placeholder="Audit cycle" value={cycle} onChange={e => setCycle(e.target.value)} />
        </div>
        {error && <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400 mb-4">{error}</div>}
        {loading && !data && <div className="py-10 text-center text-gray-500 dark:text-gray-400"><span className="spinner" /> Searching…</div>}

        <Section id="assessments" title="Assessments">
          <ul className="divide-y divide-gray-200/10">{(R.assessments || []).map(a => (
            <li key={a.id} className="py-2 flex flex-wrap gap-2 items-center cursor-pointer" onClick={() => navigate(`/audits/${a.id}/summary`)}>
              <span className="font-medium text-gray-900 dark:text-gray-100">{a.title}</span>
              <span className="text-xs text-gray-500 dark:text-gray-400">{a.client} · {a.standard}{a.site ? ` · ${a.site}` : ''}{a.system ? ` · ${a.system}` : ''}{a.audit_cycle ? ` · ${a.audit_cycle}` : ''}</span>
              {a.is_archived ? <span className="text-xs text-amber-700 dark:text-amber-400">Archived</span> : <span className="text-xs text-gray-500 dark:text-gray-400">{a.is_complete ? 'Complete' : 'In progress'}</span>}
            </li>))}</ul>
        </Section>
        <Section id="requirements" title="Requirements">
          <ul className="divide-y divide-gray-200/10">{(R.requirements || []).map(r => (
            <li key={r.id} className="py-2"><span className="font-medium text-gray-900 dark:text-gray-100">{r.label}</span>{r.title ? ` — ${r.title}` : ''}
              <div className="text-xs text-gray-500 dark:text-gray-400">Part {r.part || '—'} · {r.standard} · clause {r.clause || '—'} · domain {r.domain || '—'}{(r.tags || []).length ? ` · tags: ${r.tags.join(', ')}` : ''}</div></li>))}</ul>
        </Section>
        <Section id="evidence" title="Evidence">
          <ul className="divide-y divide-gray-200/10">{(R.evidence || []).map(e => (
            <li key={e.id} className="py-2 cursor-pointer" onClick={() => navigate(`/checklists/${e.checklist}/detail`)}>
              <span className="font-medium text-gray-900 dark:text-gray-100">{e.name}</span> <span className="text-xs text-gray-500 dark:text-gray-400">v{e.version}</span>
              <div className="text-xs text-gray-500 dark:text-gray-400">{e.checklist_title} · {e.uploaded_by} · {fmtDate(e.uploaded_at)} · SHA-256 {e.sha256?.slice(0, 16)}…</div></li>))}</ul>
        </Section>
        <Section id="findings" title="Findings">
          <ul className="divide-y divide-gray-200/10">{(R.findings || []).map(f => (
            <li key={f.id} className="py-2 flex flex-wrap gap-2 items-center cursor-pointer" onClick={() => navigate(`/audits/${f.checklist}/findings`)}>
              <SeverityChip value={f.severity} /><span className="font-medium text-gray-900 dark:text-gray-100">{f.title}</span><StatusChip value={f.status} />
              <span className="text-xs text-gray-500 dark:text-gray-400">{f.checklist_title}{f.requirement ? ` · ${f.requirement}` : ''}</span></li>))}</ul>
        </Section>
      </div>
    </div>
  );
}
