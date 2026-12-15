import { useMemo, useState } from 'react';
import api, { apiErrMsg } from '../api/axios';
import useChecklistQuestions from '../hooks/useChecklistQuestions';

/**
 * MapEvidenceModal — Evidence page → "Map to Questions".
 *
 * Maps one evidence item to many questions (and shows existing mappings).
 * Search filters questions by ref/title/phase; each row shows its
 * mapped/unmapped state; mapping notes are optional per link.
 */
export default function MapEvidenceModal({ checklist, file, onUpdated, onClose, canEdit }) {
  const { questions, loading: qLoading } = useChecklistQuestions(checklist);
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const mapped = useMemo(() => {
    const s = new Set((file.linked_question_keys || []).map(String));
    return s;
  }, [file]);

  const q = search.trim().toLowerCase();
  const visible = !q ? questions : questions.filter(x =>
    [x.ref, x.title, x.phase, String(x.id)].some(v => (v || '').toLowerCase().includes(q)));

  const toggle = async (question) => {
    const key = String(question.id);
    if (!canEdit || busy) return;
    setBusy(key); setError('');
    try {
      let r;
      if (mapped.has(key)) {
        r = await api.delete(
          `/checklists/${checklist.id}/files/${file.id}/links/${encodeURIComponent(key)}/`);
      } else {
        r = await api.post(`/checklists/${checklist.id}/files/${file.id}/links/`,
          { question_key: key, notes: (notes[key] || '').trim() });
      }
      onUpdated(r.data);
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[85vh] flex flex-col
                      dark:bg-gray-900" onClick={e => e.stopPropagation()}>
        <div className="px-6 pt-5 pb-3 border-b border-gray-100 dark:border-gray-800">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Map to Questions</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5 truncate" title={file.original_name}>{file.original_name}</p>
          <input type="search" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search questions by ref, title or phase…"
            className="mt-3 text-sm" autoFocus />
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-3">
          {error && (
            <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-600
                            dark:bg-red-500/10 dark:border-red-500/20 dark:text-red-400">{error}</div>
          )}
          {qLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500 dark:text-gray-400">
              <span className="spinner" /> Loading questions…
            </div>
          ) : visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">
              {questions.length === 0 ? 'No questions found for this audit.' : 'No questions match your search.'}
            </p>
          ) : (
            <div className="flex flex-col gap-1.5 py-1">
              {visible.map(x => {
                const key = String(x.id);
                const isMapped = mapped.has(key);
                return (
                  <div key={key}
                    className={`rounded-lg border px-3 py-2.5 transition-colors ${
                      isMapped
                        ? 'bg-teal-50/60 border-teal-200 dark:bg-teal-400/5 dark:border-teal-400/25'
                        : 'bg-white border-gray-200 dark:bg-gray-900 dark:border-gray-700'}`}>
                    <div className="flex items-start gap-2.5">
                      <input type="checkbox" checked={isMapped} disabled={!canEdit || busy === key}
                        onChange={() => toggle(x)} className="mt-1 w-auto"
                        aria-label={`Map to ${x.ref || x.title}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                          {x.ref && <span className="font-mono text-xs text-blue-600 mr-1.5 dark:text-blue-400">{x.ref}</span>}
                          {x.title}
                        </div>
                        <div className="text-xs text-gray-400 dark:text-gray-500">{x.phase}</div>
                        {(!isMapped && canEdit) && (
                          <input type="text" value={notes[key] || ''}
                            onChange={e => setNotes(n => ({ ...n, [key]: e.target.value }))}
                            placeholder="Mapping note (optional)"
                            className="mt-1.5 text-xs py-1.5" maxLength={2000} />
                        )}
                        {isMapped && (file.mapped_questions || []).filter(m => String(m.question_key) === key && m.notes).map(m => (
                          <div key={m.id} className="mt-1 text-xs text-gray-500 dark:text-gray-400">⤷ {m.notes}</div>
                        ))}
                      </div>
                      {busy === key
                        ? <span className="spinner w-4 h-4" />
                        : isMapped && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 whitespace-nowrap dark:bg-teal-400/10 dark:text-teal-400 dark:border-teal-400/25">mapped</span>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 flex justify-end dark:border-gray-800">
          <button className="btn btn-secondary px-4 py-2 text-sm" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
