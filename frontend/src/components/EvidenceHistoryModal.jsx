import { useEffect, useState } from 'react';
import api, { apiErrMsg } from '../api/axios';

function fmtDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch { return '—'; }
}

function fmtBytes(n) {
  if (n === null || n === undefined) return '—';
  const kb = Number(n) / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

const TRAIL_CLS = {
  'evidence.uploaded': 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  'evidence.versioned': 'bg-teal-50 text-teal-700 dark:bg-teal-400/10 dark:text-teal-400',
  'evidence.deleted': 'bg-red-50 text-red-600 dark:bg-red-400/10 dark:text-red-400',
  'evidence.restored': 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400',
  'evidence.mapped': 'bg-teal-50 text-teal-700 dark:bg-teal-400/10 dark:text-teal-400',
  'evidence.unmapped': 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  'evidence.note_changed': 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400',
};

/**
 * EvidenceHistoryModal — view one evidence document + who changed it and when.
 *
 * Open from: ChecklistDetail "Attachments" tab → History button, or
 * Questions page → per-attachment History link.
 *
 * Shows every preserved version (v1, v2…) with uploader + timestamp, plus the
 * append-only activity trail (uploaded / versioned / deleted / restored /
 * mapped / unmapped / note edited) with actor + timestamp.
 */
export default function EvidenceHistoryModal({ checklistId, file, onClose }) {
  const [family, setFamily] = useState(null);
  const [trail, setTrail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!checklistId || !file) return;
    let cancelled = false;
    setLoading(true); setError('');
    api.get(`/checklists/${checklistId}/files/${file.id}/history/`)
      .then(r => {
        if (cancelled) return;
        setFamily(r.data.family || []);
        setTrail(r.data.trail || []);
      })
      .catch(async () => {
        // Fallback for older API without /history/: versions + activities.
        try {
          const [famRes, actRes] = await Promise.all([
            api.get(`/checklists/${checklistId}/files/`, {
              params: { versions: 'all', search: file.original_name },
            }),
            api.get(`/checklists/${checklistId}/activities/`, {
              params: {
                event: 'evidence.uploaded,evidence.versioned,evidence.deleted,evidence.restored,evidence.mapped,evidence.unmapped,evidence.note_changed',
                limit: 500,
              },
            }),
          ]);
          if (cancelled) return;
          const same = (famRes.data || []).filter(f =>
            f.original_name === file.original_name && String(f.question_key) === String(file.question_key));
          const ids = new Set(same.map(f => f.id));
          setFamily(same.sort((a, b) => (b.version || 0) - (a.version || 0)));
          setTrail((actRes.data.results || []).filter(t => ids.has(t.evidence_id)));
        } catch (err) {
          if (!cancelled) setError(apiErrMsg(err));
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [checklistId, file]);

  if (!file) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[85vh] flex flex-col dark:bg-gray-900 dark:border dark:border-gray-700"
        onClick={e => e.stopPropagation()}>
        <div className="px-6 pt-5 pb-3 border-b border-gray-100 dark:border-gray-800">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Evidence history</h3>
          <p className="text-sm text-gray-500 mt-0.5 truncate dark:text-gray-400" title={file.original_name}>
            {file.original_name} <span className="text-gray-500 dark:text-gray-400">· Q{file.question_key}</span>
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 flex flex-col gap-5">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:border-red-500/20 dark:text-red-400">{error}</div>
          )}
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500 dark:text-gray-400">
              <span className="spinner" /> Loading history…
            </div>
          ) : (
            <>
              <section>
                <h4 className="font-mono text-[11px] uppercase tracking-widest text-gray-400 mb-2 dark:text-gray-500">
                  Versions ({(family || []).length})
                </h4>
                {(family || []).length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No versions found.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {(family || []).map(v => (
                      <div key={v.id} className="flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50/50 px-3.5 py-2.5 dark:bg-gray-800 dark:border-gray-700">
                        <span className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded border whitespace-nowrap ${
                          v.is_current
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-400 dark:border-emerald-400/25'
                            : 'bg-gray-100 text-gray-500 border-gray-200 dark:bg-gray-700 dark:text-gray-400 dark:border-gray-600'
                        }`}>
                          v{v.version}{v.is_current ? ' • current' : ''}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm text-gray-900 dark:text-gray-100">
                            Uploaded by <strong>{v.uploaded_by_name || '—'}</strong>
                            <span className="text-gray-500 dark:text-gray-400"> · {fmtDateTime(v.uploaded_at)}</span>
                            {v.evidence_kind && (
                              <span className="ml-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 dark:bg-violet-400/10 dark:text-violet-400 dark:border-violet-400/25">{v.evidence_kind}</span>
                            )}
                          </div>
                          <div className="text-xs text-gray-400 font-mono truncate dark:text-gray-500" title={v.sha256 || ''}>
                            {fmtBytes(v.size_bytes)} · sha256 {v.sha256 ? v.sha256.slice(0, 12) + '…' : '—'}
                          </div>
                        </div>
                        {v.url && (
                          <a href={v.url} target="_blank" rel="noreferrer"
                            className="text-xs text-blue-600 hover:underline whitespace-nowrap dark:text-blue-400">
                            Download
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <h4 className="font-mono text-[11px] uppercase tracking-widest text-gray-400 mb-2 dark:text-gray-500">
                  Changes — who / when / what ({(trail || []).length})
                </h4>
                {(trail || []).length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No recorded changes yet — only the original upload.</p>
                ) : (
                  <div className="flex flex-col">
                    {(trail || []).map(t => (
                      <div key={t.id} className="flex gap-3">
                        <div className="flex flex-col items-center flex-shrink-0 w-[18px] pt-3">
                          <div className="w-2.5 h-2.5 rounded-full border-2 border-white bg-gray-400 flex-shrink-0 dark:border-gray-900 dark:bg-gray-500" />
                        </div>
                        <div className="flex-1 pb-2.5">
                          <div className="rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 dark:bg-gray-800 dark:border-gray-700">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${TRAIL_CLS[t.event] || 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'}`}>
                                {t.event_label || t.event}
                              </span>
                              <span className="font-mono text-[11px] text-gray-400 dark:text-gray-500">{fmtDateTime(t.created_at)}</span>
                              <span className="text-xs text-gray-600 dark:text-gray-300">by <strong>{t.actor_name || '—'}</strong></span>
                              {t.evidence_version ? (
                                <span className="font-mono text-[10px] text-gray-400 dark:text-gray-500">v{t.evidence_version}</span>
                              ) : null}
                            </div>
                            <div className="text-[13px] text-gray-700 mt-1 dark:text-gray-300">{t.description}</div>
                            {(t.prev_value || t.new_value) && (
                              <div className="font-mono text-[11px] text-gray-500 mt-1 dark:text-gray-400">
                                {String(t.prev_value || '—').slice(0, 120)}
                                <span className="text-gray-300 dark:text-gray-600"> → </span>
                                {String(t.new_value || '—').slice(0, 120)}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 flex justify-end dark:border-gray-800">
          <button className="btn btn-secondary px-4 py-2 text-sm" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
