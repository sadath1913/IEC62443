import { useEffect, useState, useCallback } from 'react';
import Navbar from '../components/Navbar';
import SubtypeEditor from '../components/SubtypeEditor';
import StandardFeatureToggle from '../components/StandardFeatureToggle';
import api, { apiErrMsg, classifyError } from '../api/axios';
import { useToast, ConfirmDeleteModal } from './TypeBuilder';

// Subtle accent colors for subtype number chips — one per slot, cycles
const CHIP_COLORS = [
  '#6366f1', // indigo
  '#0ea5e9', // sky
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ec4899', // pink
  '#8b5cf6', // violet
];

const IconTrash = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 13 13" fill="none">
    <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
      stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

// ─────────────────────────────────────────────────────────
//  Edit Checklist — matches app dark theme
// ─────────────────────────────────────────────────────────
export default function EditChecklistType() {
  const { show: toast, Toasts } = useToast();

  const [types,    setTypes]    = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [fetchErr, setFetchErr] = useState('');
  const [query,    setQuery]    = useState('');

  const [loadingSub, setLoadingSub] = useState(null);
  const [typeLabel,  setTypeLabel]  = useState('');
  const [subtype,    setSubtype]    = useState(null);

  const [deleteTarget, setDeleteTarget] = useState(null);

  const requestDeleteType    = type => setDeleteTarget({ kind: 'type',    item: type });
  const requestDeleteSubtype = sub  => setDeleteTarget({ kind: 'subtype', item: sub  });

  const handleDeleteType = async type => {
    await api.delete(`/types/${type.id}/`).catch(() => {});
    setTypes(prev => prev.filter(t => t.id !== type.id));
    toast('Type deleted');
  };
  const handleDeleteSubtype = async sub => {
    await api.delete(`/subtypes/${sub.id}/`).catch(() => {});
    setTypes(prev => prev.map(t => ({ ...t, subtypes: (t.subtypes || []).filter(s => s.id !== sub.id) })));
    toast('Subtype deleted');
  };

  const loadTypes = useCallback(() => {
    setLoading(true); setFetchErr('');
    api.get('/types/')
      .then(r => setTypes(Array.isArray(r.data) ? r.data : []))
      .catch(err => { if (classifyError(err) !== 'session') setFetchErr(apiErrMsg(err)); })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadTypes(); }, [loadTypes]);

  const openSubtype = async (type, sub) => {
    setLoadingSub(sub.id);
    try {
      const r = await api.get(`/subtypes/${sub.id}/`);
      setTypeLabel(type.label);
      setSubtype(r.data);
    } catch (err) {
      toast('Failed to load: ' + apiErrMsg(err), 'error');
    } finally { setLoadingSub(null); }
  };

  const q = query.trim().toLowerCase();
  const filteredTypes = types
    .map(t => ({ ...t, subtypes: (t.subtypes || []).filter(s => !q || t.label.toLowerCase().includes(q) || s.label.toLowerCase().includes(q)) }))
    .filter(t => t.subtypes.length > 0 || (!q && (t.subtypes || []).length === 0));

  const totalSubtypes = types.reduce((n, t) => n + (t.subtypes || []).length, 0);

  return (
    <div className="page">
      <Navbar title="Edit Checklist" />
      <Toasts />
      <div className={`content animate-fade-up ${subtype ? 'max-w-5xl' : 'max-w-[1920px]'}`}>

        {!subtype ? (
          <>
            {/* ── Page Header ── */}
            <div className="page-header">
              <div>
                <p className="page-label">Admin</p>
                <h1 className="page-title">Edit Checklist</h1>
              </div>
              <div className="flex-1" />
              {!loading && !fetchErr && (
                <span className="font-mono text-xs text-gray-400 tracking-wide dark:text-gray-500">
                  {types.length} type{types.length !== 1 ? 's' : ''} · {totalSubtypes} subtype{totalSubtypes !== 1 ? 's' : ''}
                </span>
              )}
            </div>

            {/* ── Search ── */}
            <div className="relative flex items-center mb-6">
              <svg className="absolute left-3 text-gray-400 pointer-events-none dark:text-gray-500" width="14" height="14" viewBox="0 0 14 14" fill="none">
                <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4"/>
                <path d="M9.5 9.5l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
              </svg>
              <input type="text" placeholder="Search checklist types…" className="pl-9 flex-1"
                value={query} onChange={e => setQuery(e.target.value)} />
              {query && (
                <button className="absolute right-3 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 text-lg leading-none bg-transparent border-none cursor-pointer" onClick={() => setQuery('')}>×</button>
              )}
            </div>

            {/* ── Error / Loading / Empty ── */}
            {fetchErr ? (
              <div className="flex items-center gap-2.5 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400">
                {fetchErr}
              </div>
            ) : loading ? (
              <div className="flex items-center justify-center gap-3 py-16 text-gray-500 dark:text-gray-400 text-sm">
                <span className="spinner" /> Loading checklist types…
              </div>
            ) : filteredTypes.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-14 text-center card">
                <div className="text-4xl opacity-20 leading-none">◫</div>
                <div className="text-sm text-gray-500 dark:text-gray-400">
                  {query ? 'No checklist types match your search.' : 'No checklist types yet.'}
                </div>
              </div>
            ) : (
              /* ── Type Cards ── */
              <div className="flex flex-col gap-5">
                {filteredTypes.map((type, typeIdx) => {
                  const subCount = (type.subtypes || []).length;
                  return (
                    <div key={type.id} className="card p-0 overflow-hidden">

                      <div className="px-5 py-3 border-b border-gray-200 dark:border-gray-700/60 bg-white/70 dark:bg-gray-800/40">
                        <StandardFeatureToggle type={type} compact onUpdated={(t) => {
                          setTypes(prev => prev.map(x => x.id === t.id ? { ...x, features: t.features } : x));
                        }} />
                      </div>
                      {/* Type header row */}
                      <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-200 dark:border-gray-700/60 bg-white/70 dark:bg-gray-800/60">
                        {/* Left accent bar */}
                        <div className="w-1 h-6 rounded-full flex-shrink-0" style={{ background: CHIP_COLORS[typeIdx % CHIP_COLORS.length] }} />
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 flex-1">{type.label}</h2>
                        {type.is_builtin && (
                          <span className="font-mono text-[10px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20">
                            Built-in
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-gray-500 dark:text-gray-400 tracking-wide whitespace-nowrap">
                          {subCount} subtype{subCount !== 1 ? 's' : ''}
                        </span>
                        <button
                          className="p-2 rounded-lg text-gray-500 dark:text-gray-400 hover:text-white hover:bg-red-600/80 transition-colors flex-shrink-0"
                          title="Delete this header"
                          onClick={() => requestDeleteType(type)}
                        >
                          <IconTrash size={14} />
                        </button>
                      </div>

                      {/* Subtypes */}
                      {subCount === 0 ? (
                        <p className="text-xs text-gray-500 dark:text-gray-400 italic px-5 py-4">No subtypes yet.</p>
                      ) : (
                        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {type.subtypes.map((sub, subIdx) => {
                            const chipColor = CHIP_COLORS[(typeIdx * 3 + subIdx) % CHIP_COLORS.length];
                            return (
                              <div
                                key={sub.id}
                                role="button" tabIndex={0}
                                aria-disabled={loadingSub === sub.id}
                                onClick={() => { if (loadingSub !== sub.id) openSubtype(type, sub); }}
                                onKeyDown={e => { if (e.key === 'Enter' && loadingSub !== sub.id) openSubtype(type, sub); }}
                                className="group flex items-center gap-3 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700/60 bg-white/70 dark:bg-gray-800/40 hover:bg-gray-100 dark:hover:bg-gray-700/60 hover:border-gray-300 dark:hover:border-gray-600 cursor-pointer transition-all"
                              >
                                {/* Numbered chip */}
                                <span className="flex-shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold text-white"
                                  style={{ background: chipColor + '28', color: chipColor, border: `1px solid ${chipColor}40` }}>
                                  {String(subIdx + 1).padStart(2, '0')}
                                </span>

                                <span className="flex-1 min-w-0 text-[14px] font-medium text-gray-900 dark:text-gray-200 truncate">{sub.label}</span>

                                <button
                                  title="Delete subtype"
                                  onClick={e => { e.stopPropagation(); requestDeleteSubtype(sub); }}
                                  className="flex-shrink-0 p-1.5 rounded text-gray-500 dark:text-gray-400 opacity-0 group-hover:opacity-100 hover:text-red-400 hover:bg-red-500/10 transition-all"
                                >
                                  <IconTrash size={13} />
                                </button>

                                {loadingSub === sub.id
                                  ? <span className="spinner w-3.5 h-3.5 border-2 flex-shrink-0" />
                                  : (
                                    <svg width="13" height="13" viewBox="0 0 14 14" fill="none"
                                      className="flex-shrink-0 text-gray-600 dark:text-gray-300 group-hover:text-blue-400 transition-colors">
                                      <path d="M3 7h8M8 4l3 3-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                    </svg>
                                  )
                                }
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <SubtypeEditor
            typeLabel={typeLabel}
            subtype={subtype}
            setSubtype={setSubtype}
            toast={toast}
            onDone={() => { setSubtype(null); loadTypes(); }}
            doneLabel="← Back to list"
          />
        )}
      </div>

      {deleteTarget && (
        <ConfirmDeleteModal
          kind={deleteTarget.kind}
          name={deleteTarget.item.label}
          warning={deleteTarget.kind === 'type'
            ? (deleteTarget.item.is_builtin
                ? `"${deleteTarget.item.label}" is a built-in standard — deleting it removes it for every user, along with every subheader, phase, and question nested under it. This cannot be undone.`
                : `This deletes the header "${deleteTarget.item.label}" and every subheader, phase, and question nested under it. This cannot be undone.`)
            : `This deletes the subheader "${deleteTarget.item.label}" and all its phases/questions. This cannot be undone.`}
          onConfirm={async () => {
            if (deleteTarget.kind === 'type') await handleDeleteType(deleteTarget.item);
            else await handleDeleteSubtype(deleteTarget.item);
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
