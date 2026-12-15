/**
 * SelectType.jsx — Step 2 of the "Conduct Audit" flow
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import api, { apiErrMsg, classifyError } from '../api/axios';
import { CHECKLIST_TYPES as STATIC_TYPES } from '../data/questionsData';
import { getCompanyDraft } from './SelectCompany';

const TYPE_KEY = 'audit_type_draft';
export function saveTypeDraft(data)  { sessionStorage.setItem(TYPE_KEY, JSON.stringify(data)); }
export function getTypeDraft()       { try { return JSON.parse(sessionStorage.getItem(TYPE_KEY) || 'null'); } catch { return null; } }
export function clearTypeDraft()     { sessionStorage.removeItem(TYPE_KEY); }

export default function SelectType() {
  const navigate    = useNavigate();
  const { isAdmin } = useAuth();

  const [types,       setTypes]       = useState([]);
  const [open,        setOpen]        = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [loadErr,     setLoadErr]     = useState('');
  const [usingStatic, setUsingStatic] = useState(false);
  const [picked,      setPicked]      = useState([]);
  const company = getCompanyDraft();

  useEffect(() => {
    if (!company) navigate('/audit/new', { replace: true });
    const existing = getTypeDraft();
    if (existing?.selections?.length) setPicked(existing.selections);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api.get('/types/')
      .then(r => {
        const data = Array.isArray(r.data) ? r.data : [];
        if (data.length > 0) {
          setTypes(data); setUsingStatic(false);
        } else {
          setTypes(STATIC_TYPES.map(t => ({ id: t.id, label: t.label, is_builtin: true, subtypes: t.subtypes, _static: true })));
          setUsingStatic(true);
        }
      })
      .catch(err => {
        if (classifyError(err) === 'session') {
          setTypes(STATIC_TYPES.map(t => ({ id: t.id, label: t.label, is_builtin: true, subtypes: t.subtypes, _static: true })));
          setUsingStatic(true);
        } else {
          setLoadErr(apiErrMsg(err));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const toggle = typeId => setOpen(o => o === typeId ? null : typeId);
  const isPicked = sub => picked.some(p => p.id === sub.id);

  const toggleSubtype = (subtype, parentLabel, parentSl = false) => {
    if (subtype._static || typeof subtype.id !== 'number') {
      setLoadErr('This built-in checklist is not stored in the database yet — please ask an admin to create it in Manage Types.');
      return;
    }
    setLoadErr('');
    setPicked(prev => prev.some(p => p.id === subtype.id)
      ? prev.filter(p => p.id !== subtype.id)
      : [...prev, { id: subtype.id, label: subtype.label, typeLabel: parentLabel, sl: parentSl }]);
  };

  const handleContinue = () => {
    if (picked.length === 0) return;
    saveTypeDraft({ selections: picked, checklist_type: picked[0].typeLabel, subtype: picked[0].label, subtype_obj: picked[0].id });
    navigate('/audit/details');
  };

  const pickedSl = picked.filter(p => p.sl);
  const typeSl = (type) => !!type?.features?.sl_enabled;

  const handleDelete = async (e, typeId) => {
    e.stopPropagation();
    if (!window.confirm('Delete this type and all its subtypes/questions?')) return;
    await api.delete(`/types/${typeId}/`).catch(() => {});
    setTypes(prev => prev.filter(t => t.id !== typeId));
  };

  return (
    <div className="page">
      <Navbar title="Select Type" />
      <div className="content animate-fade-up">
        <div className="page-header">
          <div>
            <p className="page-label">Step 2 of 3</p>
            <h1 className="page-title !text-3xl">Select Checklists</h1>
          </div>
          {isAdmin && (
            <button className="btn btn-secondary ml-auto" onClick={() => navigate('/type-builder')}>
              + Manage Types
            </button>
          )}
        </div>

        {/* Steps */}
        <div className="steps">
          {[['Company', 'done'], ['Checklists', 'active'], ['Audit Details', '']].map(([label, state], i) => (
            <div key={label} className="contents">
              {i > 0 && <div className="step-line" />}
              <div className={`step ${state}`}>
                <span>{state === 'done' ? '✓' : i + 1}</span>
                {label}
              </div>
            </div>
          ))}
        </div>

        {/* Company banner */}
        {company && (
          <div className="flex items-center justify-between px-4 py-3 mb-4 rounded-xl bg-white/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 text-sm shadow-[0_2px_10px_-2px_rgba(15,23,42,0.08)]">
            <div className="text-gray-500 dark:text-gray-400">
              <strong className="text-gray-900 dark:text-gray-200">Company:</strong>{' '}
              <span className="text-blue-700 dark:text-blue-400">{company.company_name}</span>
            </div>
            <button className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
              onClick={() => navigate('/audit/new')}>
              ← Change company
            </button>
          </div>
        )}

        <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
          Select one or more checklists to attach to this company audit.
        </p>

        {loadErr && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg mb-4 bg-red-500/10 border border-red-500/20 text-sm text-red-700 dark:text-red-400">
            <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
              <circle cx="7.5" cy="7.5" r="6.5" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M7.5 5v4M7.5 10.5v.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
            {loadErr}
          </div>
        )}

        {usingStatic && !loadErr && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-lg mb-4 bg-blue-500/5 border border-blue-500/10 text-sm text-blue-700 dark:text-blue-400">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.3"/>
              <path d="M7 6v4M7 4.5v.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
            Showing built-in types from local fallback. Data is not loaded from the database.
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400 text-sm">
            <span className="spinner" /> Loading types…
          </div>
        ) : !loadErr && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            {types.map(type => (
              <div key={type.id} className="rounded-2xl border border-slate-200/80 dark:border-slate-700/70 bg-white/90 dark:bg-slate-800/80 overflow-hidden shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:shadow-none">
                {/* Type header */}
                <div
                  className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors"
                  onClick={() => toggle(type.id)}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-gray-900 dark:text-gray-100 text-sm">{type.label}</span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {(type.subtypes || []).length} subtype{(type.subtypes || []).length === 1 ? '' : 's'}
                    </span>
                    {typeSl(type) && (
                      <span className="font-mono text-[10px] font-bold tracking-wider uppercase px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-700 dark:text-teal-400 border border-teal-500/20" title="Security Level: one checklist per zone/conduit">
                        SL
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                    {isAdmin && !type._static && (
                      <>
                        <button
                          className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                          onClick={() => navigate(`/type-builder?edit=${type.id}`)} title="Edit type"
                        >
                          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                            <path d="M9 2l2 2-7 7H2v-2l7-7z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                          </svg>
                        </button>
                        {!type.is_builtin && (
                          <button
                            className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            onClick={e => handleDelete(e, type.id)} title="Delete type"
                          >
                            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                              <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                                stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          </button>
                        )}
                      </>
                    )}
                    <svg
                      className={`w-4 h-4 text-gray-500 dark:text-gray-400 transition-transform ${open === type.id ? 'rotate-180' : ''}`}
                      viewBox="0 0 14 14" fill="none"
                    >
                      <path d="M3 5l4 4 4-4" stroke="currentColor" strokeWidth="1.5"
                        strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </div>
                </div>

                {/* Subtypes */}
                {open === type.id && (
                  <div className="border-t border-gray-200 dark:border-gray-700 p-3 flex flex-col gap-1.5 animate-fade-up">
                    {(type.subtypes || []).length === 0 ? (
                      <p className="text-sm text-gray-500 dark:text-gray-400 py-2 text-center">
                        No subtypes yet.{isAdmin ? ' Add them in Manage Types.' : ''}
                      </p>
                    ) : (type.subtypes || []).map(sub => (
                      <button
                        key={sub.id}
                        className={`flex items-center gap-3 w-full text-left px-3 py-2.5 rounded-lg
                                   text-sm transition-colors ${
                          isPicked(sub)
                            ? 'bg-blue-500/10 border border-blue-500/30 text-blue-800 dark:border-blue-500/20 dark:text-blue-300'
                            : 'hover:bg-gray-100 text-gray-700 border border-transparent dark:hover:bg-gray-700/50 dark:text-gray-300'
                        }`}
                        aria-pressed={isPicked(sub)}
                        onClick={() => toggleSubtype(sub, type.label, typeSl(type))}
                      >
                        <span className={`w-4 h-4 rounded flex items-center justify-center flex-shrink-0
                                          text-xs font-bold border ${
                          isPicked(sub)
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-400 text-transparent dark:border-slate-500'
                        }`}>✓</span>
                        {sub.label}
                        {typeSl(type) && (
                          <span className="ml-auto font-mono text-[10px] font-bold tracking-wider uppercase px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-700 dark:text-teal-400 border border-teal-500/20 flex-shrink-0" title="SL checklist — one per zone">
                            SL
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {/* Create custom */}
            <button
              className="xl:col-span-2 flex items-center justify-center gap-2 w-full py-4 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700 text-sm text-gray-500 dark:text-gray-400 hover:border-blue-500/40 hover:text-blue-400 transition-colors"
              onClick={() => navigate('/type-builder')}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 2v10M2 7h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
              Create Custom Checklist Type
            </button>
          </div>
        )}

        {/* Phase 2 (SL): one checklist per zone for SL-enabled subtypes */}
        {pickedSl.length > 0 && (
          <div className="flex items-start gap-2 px-4 py-3 rounded-lg mt-4 bg-teal-500/5 border border-teal-500/10 text-sm text-teal-700 dark:text-teal-300">
            <span className="flex-1">
              {pickedSl.length} SL-enabled checklist{pickedSl.length > 1 ? 's' : ''} selected — 
              the next step asks for one zone/conduit per checklist (existing or new, with SL-T targets).
            </span>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between mt-6 pt-4 border-t border-gray-200 dark:border-gray-800">
          <span className="text-sm text-gray-500 dark:text-gray-400">
            {picked.length === 0 ? 'No checklist selected'
              : `${picked.length} checklist${picked.length > 1 ? 's' : ''} selected`}
          </span>
          <button className="btn btn-primary" disabled={picked.length === 0} onClick={handleContinue}>
            Continue to Audit Details →
          </button>
        </div>
      </div>
    </div>
  );
}
