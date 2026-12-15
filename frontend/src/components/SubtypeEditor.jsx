import { useState, useRef } from 'react';
import api, { apiErrMsg } from '../api/axios';
import { Editable, QuestionModal } from '../pages/TypeBuilder';

// ─────────────────────────────────────────────────────────
//  SubtypeEditor — focused phases & questions editor for ONE
//  subtype. No sidebar, no browsing other types. Shared by the
//  "Create Checklist" and "Edit Checklist" dashboard flows.
// ─────────────────────────────────────────────────────────
export default function SubtypeEditor({ typeLabel, subtype, setSubtype, toast, onDone, doneLabel = 'Done →' }) {
  const [newPhase,   setNewPhase]   = useState('');
  const [creatingPh, setCreatingPh] = useState(false);
  const [phaseErr,   setPhaseErr]   = useState('');

  const [qModal,   setQModal]   = useState(null); // null | 'new' | questionObj
  const [selPhase, setSelPhase] = useState(null);

  const importInputRef = useRef(null);
  const [importing, setImporting] = useState(false);

  const handleImportFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !subtype) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post(`/subtypes/${subtype.id}/import/`, fd);
      const r = await api.get(`/subtypes/${subtype.id}/`);
      setSubtype(r.data);
      const { phases_created, requirements_created, questions_imported } = res.data;
      toast(`✓ Imported ${questions_imported} question${questions_imported !== 1 ? 's' : ''}`
        + ` (${phases_created} new phase${phases_created !== 1 ? 's' : ''},`
        + ` ${requirements_created} new requirement${requirements_created !== 1 ? 's' : ''})`);
    } catch (err) {
      toast('Import failed: ' + apiErrMsg(err), 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleCreatePhase = async e => {
    e.preventDefault();
    const label = newPhase.trim(); if (!label || !subtype) return;
    setCreatingPh(true); setPhaseErr('');
    try {
      const r = await api.post(`/subtypes/${subtype.id}/phases/`, { label });
      setSubtype(s => ({ ...s, phases: [...(s.phases || []), { ...r.data, questions: [] }] }));
      setNewPhase('');
      toast(`✓ Phase "${label}" added`);
    } catch (err) {
      setPhaseErr(apiErrMsg(err));
    } finally {
      setCreatingPh(false);
    }
  };

  const handleDeletePhase = async phase => {
    if (!window.confirm(`Delete phase "${phase.label}" and all its questions?`)) return;
    await api.delete(`/phases/${phase.id}/`).catch(() => {});
    setSubtype(s => ({ ...s, phases: (s.phases || []).filter(p => p.id !== phase.id) }));
    toast('Phase deleted');
  };

  const handleRenamePhase = async (phase, label) => {
    const payload = { label };
    await api.patch(`/phases/${phase.id}/`, payload);
    setSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p => p.id === phase.id
        ? { ...p, label }
        : p),
    }));
    toast(`Renamed to "${label}"`);
  };

  const handleAddQuestion = async data => {
    const r = await api.post(`/phases/${selPhase.id}/questions/`, data);
    setSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p =>
        p.id === selPhase.id ? { ...p, questions: [...(p.questions || []), r.data] } : p
      ),
    }));
    setQModal(null);
    toast('✓ Question added');
  };

  const handleEditQuestion = async data => {
    const r = await api.patch(`/questions/${qModal.id}/`, data);
    setSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p => ({
        ...p,
        questions: (p.questions || []).map(q => q.id === r.data.id ? r.data : q),
      })),
    }));
    setQModal(null);
    toast('✓ Question updated');
  };

  const handleDeleteQuestion = async (phase, q) => {
    if (!window.confirm('Delete this question?')) return;
    await api.delete(`/questions/${q.id}/`);
    setSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p =>
        p.id === phase.id ? { ...p, questions: (p.questions || []).filter(x => x.id !== q.id) } : p
      ),
    }));
    toast('Question deleted');
  };

  const totalQs = (subtype?.phases || []).reduce((n, p) => n + (p.questions?.length || 0), 0);

  return (
    <>
      <div className="page-header">
        <span className="page-label">{typeLabel}</span>
        <Editable value={subtype.label}
          onSave={label => { api.patch(`/subtypes/${subtype.id}/`, { label }); setSubtype(s => ({ ...s, label })); }}
          className="page-title" />
        <div className="flex-1" />
        <span className="font-mono text-xs text-gray-400 tracking-wide dark:text-gray-500">
          {(subtype.phases || []).length} phase{(subtype.phases || []).length !== 1 ? 's' : ''} · {totalQs} question{totalQs !== 1 ? 's' : ''}
        </span>
        <input ref={importInputRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={handleImportFile} />
        <button className="btn-secondary" disabled={importing} onClick={() => importInputRef.current?.click()}>
          {importing ? 'Importing…' : 'Import Excel/CSV'}
        </button>
        <button className="btn-primary" onClick={onDone}>{doneLabel}</button>
      </div>

      <div className="flex items-start gap-2.5 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3.5 text-sm text-gray-600 leading-relaxed mb-6 dark:bg-blue-500/10 dark:border-blue-400/20 dark:text-gray-300">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="text-blue-600 flex-shrink-0 mt-0.5 dark:text-blue-400">
          <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.3"/>
          <path d="M8 7v5M8 5v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
        Add a phase below, then add questions to each phase.
      </div>

      {/* Phases */}
      {(subtype.phases || []).map((phase, pi) => (
        <div key={phase.id} className="bg-white border border-gray-200 rounded-xl mb-4 overflow-hidden shadow-sm dark:bg-gray-800 dark:border-gray-700 dark:shadow-none">
          <div className="flex items-center gap-2.5 px-[18px] py-3.5 bg-gray-50 border-b border-gray-200 flex-wrap dark:bg-gray-700 dark:border-gray-700">
            <span className="font-mono text-[10px] font-semibold tracking-[.14em] uppercase text-blue-700 bg-blue-50 px-2.5 py-1 rounded whitespace-nowrap flex-shrink-0 dark:text-blue-400 dark:bg-blue-500/10">Phase {String(pi + 1).padStart(2, '0')}</span>
            <Editable
              value={phase.label}
              onSave={label => handleRenamePhase(phase, label)}
              className="text-base font-bold text-gray-900 flex-1 dark:text-gray-100"
            />
            <span className="font-mono text-[11px] text-gray-400 tracking-wide whitespace-nowrap dark:text-gray-500">{(phase.questions || []).length} Q</span>
            <button
              className="btn-primary text-[13px] py-1.5 px-3.5 flex-shrink-0"
              onClick={() => { setSelPhase(phase); setQModal('new'); }}
            >
              + Question
            </button>
            <button
              className="bg-transparent border-none cursor-pointer text-gray-400 p-1.5 rounded flex items-center transition-all flex-shrink-0 hover:text-red-600 hover:bg-red-50 dark:text-gray-500 dark:hover:text-red-400 dark:hover:bg-red-400/10"
              title="Delete phase"
              onClick={() => handleDeletePhase(phase)}
            >
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                  stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          </div>

          {/* Questions */}
          <div className="px-3.5 pt-2.5 pb-3.5">
            {(phase.questions || []).length === 0 && (
              <p className="text-[13px] text-gray-400 italic px-1 py-2.5 dark:text-gray-500">
                No questions yet — click <strong className="not-italic text-gray-700 dark:text-gray-300">+ Question</strong> to add one.
              </p>
            )}
            {(phase.questions || []).map((q, qi) => (
              <div key={q.id} className="flex items-start justify-between gap-3 px-3.5 py-3 border border-gray-200 rounded mb-1.5 bg-gray-50 transition-colors hover:border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:hover:border-gray-600">
                <div className="flex gap-2.5 flex-1 min-w-0 items-start">
                  <span className="font-mono text-[10px] font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded flex-shrink-0 mt-0.5 dark:text-blue-400 dark:bg-blue-500/10">{q.ref || `${pi + 1}.${qi + 1}`}</span>
                  <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                    <span className="text-[15px] font-bold text-gray-900 dark:text-gray-100">{q.title}</span>
                    <span className="text-[13px] text-gray-600 whitespace-nowrap overflow-hidden text-ellipsis dark:text-gray-300">{q.text}</span>
                    <div className="flex gap-1 flex-wrap mt-0.5">
                      {(q.field_types || []).map(ft => (
                        <span key={ft} className="font-mono text-[9px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-gray-100 text-gray-400 border border-gray-200 dark:bg-gray-700 dark:text-gray-500 dark:border-gray-700">{ft}</span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex gap-1 flex-shrink-0">
                  <button
                    className="w-7 h-7 flex items-center justify-center bg-transparent border-none cursor-pointer rounded text-gray-400 transition-all hover:text-blue-600 hover:bg-blue-50 dark:text-gray-500 dark:hover:text-blue-400 dark:hover:bg-blue-500/10"
                    title="Edit question"
                    onClick={() => { setSelPhase(phase); setQModal(q); }}
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                      <path d="M9 2l2 2-7 7H2v-2l7-7z" stroke="currentColor"
                        strokeWidth="1.3" strokeLinejoin="round"/>
                    </svg>
                  </button>
                  <button
                    className="w-7 h-7 flex items-center justify-center bg-transparent border-none cursor-pointer rounded text-gray-400 transition-all hover:text-red-600 hover:bg-red-50 dark:text-gray-500 dark:hover:text-red-400 dark:hover:bg-red-400/10"
                    title="Delete question"
                    onClick={() => handleDeleteQuestion(phase, q)}
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                      <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                        stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Add phase form */}
      <form className="flex items-center gap-2.5 px-5 py-4 bg-white border border-dashed border-gray-300 rounded-xl mt-2 transition-colors focus-within:border-blue-600 dark:bg-gray-800 dark:border-gray-700 dark:focus-within:border-blue-500" onSubmit={handleCreatePhase}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-blue-600 flex-shrink-0 dark:text-blue-400">
          <path d="M7 1.5v11M1.5 7h11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
        </svg>
        <input
          className="flex-1 bg-transparent border-none text-gray-900 text-[15px] outline-none placeholder:text-gray-400 dark:text-gray-100 dark:placeholder:text-gray-100/55"
          value={newPhase}
          onChange={e => setNewPhase(e.target.value)}
          placeholder="New phase name, e.g. Risk Assessment…"
        />
        <button type="submit" className="btn-primary" disabled={creatingPh || !newPhase.trim()}>
          {creatingPh ? 'Adding…' : 'Add Phase'}
        </button>
      </form>
      {phaseErr && <p className="text-xs text-red-600 px-3.5 pb-1.5 pt-1 dark:text-red-400">{phaseErr}</p>}

      {/* Question modal */}
      {qModal && (
        <QuestionModal
          question={qModal === 'new' ? null : qModal}
          phaseLabel={selPhase?.label}
          onSave={qModal === 'new' ? handleAddQuestion : handleEditQuestion}
          onClose={() => setQModal(null)}
        />
      )}
    </>
  );
}
