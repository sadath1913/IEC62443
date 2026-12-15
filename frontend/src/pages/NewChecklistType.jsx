import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import SubtypeEditor from '../components/SubtypeEditor';
import api, { apiErrMsg } from '../api/axios';
import { useToast } from './TypeBuilder';

// ─────────────────────────────────────────────────────────
//  Create Checklist — a single focused page:
//  1. Name the checklist type + its first subtype
//  2. Immediately add phases & questions to that subtype
//  No sidebar, no browsing other existing types.
// ─────────────────────────────────────────────────────────
export default function NewChecklistType() {
  const navigate = useNavigate();
  const { show: toast, Toasts } = useToast();

  const [step, setStep] = useState('form'); // 'form' | 'editing'

  // Step 1 — create form
  const [typeName,    setTypeName]    = useState('');
  const [subtypeName, setSubtypeName] = useState('');
  const [creating,    setCreating]    = useState(false);
  const [error,       setError]       = useState('');

  // Step 2 — the newly created type/subtype, now being filled in
  const [typeLabel, setTypeLabel] = useState('');
  const [subtype,   setSubtype]   = useState(null); // { id, label, phases: [] }

  const handleCreate = async e => {
    e.preventDefault();
    const tName = typeName.trim(), sName = subtypeName.trim();
    if (!tName || !sName) { setError('Both a type name and a subtype name are required.'); return; }
    setCreating(true); setError('');
    try {
      // Reuse an existing heading with the same name instead of creating a
      // duplicate — multiple subtypes of the same standard (e.g. "ABC 12345-3")
      // should be nested under one heading, not one heading per subtype.
      const existing = await api.get('/types/');
      const match = (Array.isArray(existing.data) ? existing.data : [])
        .find(t => t.label.trim().toLowerCase() === tName.toLowerCase());
      const t = match ? match : (await api.post('/types/', { label: tName })).data;

      // Same guard for subtypes: reuse an existing one under this heading
      // instead of creating a duplicate (e.g. resubmitting "12345-3-1" twice).
      const existingSub = (t.subtypes || [])
        .find(sub => sub.label.trim().toLowerCase() === sName.toLowerCase());
      let subtypeData;
      if (existingSub) {
        subtypeData = (await api.get(`/subtypes/${existingSub.id}/`)).data;
        toast(`"${sName}" already exists — opening it`);
      } else {
        const s = await api.post(`/types/${t.id}/subtypes/`, { label: sName });
        subtypeData = { ...s.data, phases: [] };
        toast(`✓ "${sName}" created — now add phases & questions`);
      }
      setTypeLabel(t.label);
      setSubtype(subtypeData);
      setStep('editing');
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="page">
      <Navbar title="New Checklist" />
      <Toasts />
      <div className="content fade-up max-w-5xl">

        {step === 'form' ? (
          <>
            <div className="page-header">
              <span className="page-label">Admin</span>
              <h1 className="page-title">Create Checklist</h1>
            </div>

            <form className="card flex flex-col gap-4" onSubmit={handleCreate}>
              {error && (
                <div className="text-sm font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 dark:text-red-400 dark:bg-red-400/10 dark:border-red-400/20">
                  {error}
                </div>
              )}
              <div className="field">
                <label className="field-label">Checklist Type Name</label>
                <input value={typeName} onChange={e => setTypeName(e.target.value)}
                  placeholder="e.g. ABC 12345-3" autoFocus />
                <span className="field-hint">The overall standard or template family this checklist belongs to.</span>
              </div>
              <div className="field">
                <label className="field-label">Subtype Name</label>
                <input value={subtypeName} onChange={e => setSubtypeName(e.target.value)}
                  placeholder="e.g. 12345-3-1"
                  onKeyDown={e => e.key === 'Enter' && handleCreate(e)} />
                <span className="field-hint">The specific variant you're building phases &amp; questions for.</span>
              </div>
              <div className="flex justify-end gap-2.5 pt-1">
                <button type="button" className="btn-secondary" onClick={() => navigate('/')}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={creating || !typeName.trim() || !subtypeName.trim()}>
                  {creating ? 'Creating…' : 'Create Checklist'}
                </button>
              </div>
            </form>
          </>
        ) : (
          <SubtypeEditor
            typeLabel={typeLabel}
            subtype={subtype}
            setSubtype={setSubtype}
            toast={toast}
            onDone={() => navigate('/')}
          />
        )}
      </div>
    </div>
  );
}
