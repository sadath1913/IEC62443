import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import MapEvidenceModal from '../components/MapEvidenceModal';
import EvidenceHistoryModal from '../components/EvidenceHistoryModal';
import AuditTrail from '../components/AuditTrail';
import api, { apiErrMsg, classifyError } from '../api/axios';
import {
  buildQuestionMapFromSubtype,
  buildStaticQuestionMap,
  diffSnapshots,
} from '../utils/questionLabels';

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function fmtShort(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
}

export default function ChecklistDetail() {
  const { id }   = useParams();
  const navigate = useNavigate();
  const { isAdmin, user } = useAuth();

  const [checklist,  setChecklist]  = useState(null);
  const [revisions,  setRevisions]  = useState([]);
  const [perms,      setPerms]      = useState([]);
  const [users,      setUsers]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [tab,        setTab]        = useState('history'); // 'history' | 'permissions' | 'files' | 'activity'

  // Permission grant form
  const [grantUser,  setGrantUser]  = useState('');
  const [grantLevel, setGrantLevel] = useState('view');
  const [granting,   setGranting]   = useState(false);
  const [grantError, setGrantError] = useState('');

  // Evidence → questions mapping modal
  const [mapFile, setMapFile] = useState(null);
  // Evidence version / change history modal (who edited + when)
  const [historyFile, setHistoryFile] = useState(null);

  // Human-readable question labels for history (qid -> {ref,title}).
  const [questionMap, setQuestionMap] = useState(() => buildStaticQuestionMap());

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      api.get(`/checklists/${id}/`),
      api.get(`/checklists/${id}/revisions/`),
    ]).then(([clRes, revRes]) => {
      setChecklist(clRes.data);
      setRevisions(revRes.data);
      if (clRes.data.permissions) setPerms(clRes.data.permissions);
      const subtypeId = clRes.data?.subtype_obj;
      if (subtypeId) {
        api.get(`/subtypes/${subtypeId}/`)
          .then(r => setQuestionMap(buildQuestionMapFromSubtype(r.data)))
          .catch(() => setQuestionMap(buildStaticQuestionMap()));
      } else {
        setQuestionMap(buildStaticQuestionMap());
      }
    }).catch(err => {
      if (classifyError(err) !== 'session') navigate('/audits');
    })
      .finally(() => setLoading(false));
  }, [id, navigate]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (isAdmin) {
      api.get('/users/').then(r => setUsers(r.data)).catch(() => {});
    }
  }, [isAdmin]);

  const handleGrantPermission = async (e) => {
    e.preventDefault();
    setGrantError('');
    if (!grantUser) { setGrantError('Please select a user.'); return; }
    setGranting(true);
    try {
      await api.post(`/checklists/${id}/permissions/`, {
        user: parseInt(grantUser),
        access_level: grantLevel,
      });
      setGrantUser('');
      setGrantLevel('view');
      // Reload permissions
      const r = await api.get(`/checklists/${id}/`);
      setPerms(r.data.permissions || []);
    } catch (err) {
      setGrantError(err?.response?.data?.detail || 'Failed to grant permission.');
    } finally {
      setGranting(false);
    }
  };

  const handleRevokePermission = async (permId) => {
    if (!window.confirm('Revoke this permission?')) return;
    try {
      await api.delete(`/checklists/${id}/permissions/${permId}/`);
      setPerms(prev => prev.filter(p => p.id !== permId));
    } catch (err) {
      setGrantError(apiErrMsg(err));
    }
  };

  const handleChangeLevel = async (permId, newLevel) => {
    try {
      await api.patch(`/checklists/${id}/permissions/${permId}/`, { access_level: newLevel });
      setPerms(prev => prev.map(p => p.id === permId ? { ...p, access_level: newLevel } : p));
    } catch (err) {
      setGrantError(apiErrMsg(err));
    }
  };

  if (loading) return (
    <div className="page">
      <Navbar title="Checklist Detail" />
      <div className="content"><p className="text-gray-400 text-[15px] dark:text-gray-500">Loading…</p></div>
    </div>
  );

  const files = checklist?.files || [];
  // Prefer the structured Site table fields; retain the legacy tag as a
  // fallback for older audit records that have not been linked to a Site.
  const siteLabel = [
    checklist?.site_name,
    checklist?.site_location,
  ].filter(Boolean).join(' — ') || checklist?.effective_site || '';
  // Edit access mirrors the Questions page: admins, the author, or an explicit grant.
  // eslint-disable-next-line eqeqeq
  // Archived audits are read-only for everyone (backend enforces it too).
  const canEdit = !checklist?.is_archived && (isAdmin || String(checklist?.author) === String(user?.id) ||
    checklist?.my_access === 'edit');
  const handleMappedFile = (updated) =>
    setChecklist(prev => prev ? {
      ...prev, files: (prev.files || []).map(f => (f.id === updated.id ? updated : f)),
    } : prev);

  const tabBtn = (key, label, count) => (
    <button
      className={`flex items-center gap-1.5 px-4 py-2.5 bg-transparent border-0 border-b-2 cursor-pointer text-sm font-medium transition-colors ${
        tab === key
          ? 'text-blue-600 border-blue-600 dark:text-blue-400 dark:border-blue-400'
          : 'text-gray-400 border-transparent hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-300'
      }`}
      onClick={() => setTab(key)}
    >
      {label}
      {count !== undefined && count !== null && (
      <span className={`font-mono text-[10px] tracking-wider rounded-full px-1.5 py-0.5 border ${
        tab === key
          ? 'bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-500/10 dark:border-blue-500/30 dark:text-blue-400'
          : 'bg-gray-100 border-gray-200 text-gray-400 dark:bg-gray-700/60 dark:border-gray-700 dark:text-gray-500'
      }`}>{count}</span>
      )}
    </button>
  );

  return (
    <div className="page">
      <Navbar title={checklist?.title || 'Detail'} />

      <div className="content fade-up">

        {/* Header */}
        <div className="page-header">
          <span className="page-label">Detail</span>
          <h1 className="page-title">{checklist?.title}</h1>
          <div className="flex-1" />
          <button className="btn" onClick={() => navigate(`/audits/${id}/findings`)}>Findings &amp; Remediation</button>
          <button className="btn-primary" onClick={() => navigate(`/questions/${id}`)}>
            {checklist?.is_archived ? 'View Checklist →' : 'Open Checklist →'}
          </button>
        </div>
        {checklist?.is_archived && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-sm text-amber-700 dark:text-amber-400 mb-4">
            Archived on {fmtDate(checklist.archived_at)} — this is a read-only historical record. It cannot be edited or deleted.
          </div>
        )}

        {/* Meta card */}
        <div className="card mb-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-4">
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-400 font-medium dark:text-gray-500">Client</span>
              <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{checklist?.client}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-400 font-medium dark:text-gray-500">Author</span>
              <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{checklist?.author_name}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-400 font-medium dark:text-gray-500">Date</span>
              <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{fmtShort(checklist?.date)}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-400 font-medium dark:text-gray-500">Type</span>
              <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{checklist?.subtype || checklist?.checklist_type || '—'}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-400 font-medium dark:text-gray-500">Status</span>
              <span className={`inline-flex items-center gap-1.5 w-fit px-2.5 py-1 rounded-full text-xs font-medium ${
                checklist?.is_archived ? 'bg-gray-100 text-gray-600 dark:bg-gray-500/15 dark:text-gray-300'
                  : checklist?.is_complete ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-400' : 'bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${checklist?.is_archived ? 'bg-gray-400' : checklist?.is_complete ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {checklist?.is_archived ? 'Archived' : checklist?.is_complete ? 'Complete' : 'In Progress'}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-400 font-medium dark:text-gray-500">Last Updated</span>
              <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{fmtDate(checklist?.updated_at)}</span>
            </div>
          </div>
          {(siteLabel || checklist?.system_name || checklist?.business_unit || checklist?.audit_cycle || checklist?.domain) && (
            <div className="flex flex-wrap gap-2 border-t border-gray-200 pt-3.5 mb-3 dark:border-gray-700" data-testid="audit-tags">
              {[['Site', siteLabel], ['System', checklist.system_name], ['Business unit', checklist.business_unit],
                ['Audit cycle', checklist.audit_cycle], ['Domain', checklist.domain], ['IEC 62443 part', checklist.standard_part]]
                .filter(([, v]) => v).map(([k, v]) => (
                <span key={k} className="px-2.5 py-1 rounded-full text-xs bg-blue-500/10 text-blue-500 dark:text-blue-300">{k}: <strong>{v}</strong></span>))}
            </div>
          )}
          {checklist?.remarks && (
            <div className="border-t border-gray-200 pt-3.5 dark:border-gray-700">
              <span className="font-mono text-[10px] uppercase tracking-widest text-gray-400 font-medium dark:text-gray-500">Remarks</span>
              <p className="text-sm text-gray-500 leading-relaxed mt-1.5 dark:text-gray-400">{checklist.remarks}</p>
            </div>
          )}
        </div>

        {/* Tab bar */}
        <div className="flex gap-0.5 mb-5 border-b border-gray-200 dark:border-gray-700">
          {tabBtn('history', 'Edit History')}
          {tabBtn('files', 'Attachments', files.length)}
          {tabBtn('activity', 'Activity')}
          {isAdmin && tabBtn('permissions', 'Access Control', perms.length)}
        </div>

        {/* ── Activity tab ── */}
        {tab === 'activity' && (
          <div className="animate-fade-up">
            <AuditTrail checklistId={id} compact />
          </div>
        )}

        {/* ── History tab: timestamp + changed questions only ── */}
        {tab === 'history' && (() => {
          const groups = [];
          (revisions || []).forEach((rev, i) => {
            if (!rev) return;
            const prevRev = revisions[i + 1];
            if (!prevRev?.responses_snapshot) return; // initial save has no "before"
            const changes = diffSnapshots(prevRev.responses_snapshot, rev.responses_snapshot, questionMap);
            if (!changes || changes.length === 0) return; // header-only saves carry no question edit
            groups.push({ rev, changes });
          });
          if (groups.length === 0) {
            return (
              <div className="animate-fade-up">
                <div className="flex flex-col items-center gap-3 py-14 text-center">
                  <div className="text-4xl opacity-25 leading-none">◷</div>
                  <div className="text-sm text-gray-400 dark:text-gray-500">No question edits yet.</div>
                </div>
              </div>
            );
          }
          return (
            <div className="animate-fade-up flex flex-col">
              {groups.map(({ rev, changes }) => (
                <div key={rev.id} className="flex gap-3.5">
                  <div className="flex flex-col items-center flex-shrink-0 w-[18px] pt-3.5">
                    <div className="w-2.5 h-2.5 rounded-full border-2 border-white bg-gray-400 flex-shrink-0 dark:border-gray-900 dark:bg-gray-500" />
                  </div>
                  <div className="flex-1 pb-4">
                    <div className="bg-white border border-gray-200 rounded-lg px-4 py-3 shadow-sm dark:bg-gray-800 dark:border-gray-700 dark:shadow-none">
                      <div className="font-mono text-xs text-gray-400 mb-2 dark:text-gray-500">{fmtDate(rev.edited_at)}</div>
                      <div className="flex flex-col gap-1.5">
                        {changes.map(c => (
                          <div key={c.key} className="text-sm text-gray-900 dark:text-gray-100">
                            <span className="font-semibold">{c.primary}</span>
                            <span className="text-gray-500 dark:text-gray-400">: {String(c.before ?? '') || '—'} → {String(c.after ?? '') || '—'}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {/* ── Files tab ── */}
        {tab === 'files' && (
          <div className="animate-fade-up">
            {files.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-14 text-center">
                <div className="text-4xl opacity-25 leading-none">📎</div>
                <div className="text-sm text-gray-400 dark:text-gray-500">No files attached to this checklist.</div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {files.map(f => (
                  <div key={f.id} className="flex items-start gap-3.5 bg-white border border-gray-200 rounded-lg px-[18px] py-3.5 shadow-sm dark:bg-gray-800 dark:border-gray-700 dark:shadow-none">
                    <div className="text-gray-400 flex-shrink-0 mt-0.5 dark:text-gray-500">
                      <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                        <path d="M4 2h7l3 3v11H4V2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                        <path d="M11 2v4h3" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                      </svg>
                    </div>
                    <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                      {f.url ? (
                        <a href={f.url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-blue-600 no-underline hover:underline w-fit dark:text-blue-400">{f.original_name}</a>
                      ) : (
                        <span title="File bytes are missing on the server — please re-upload">
                          <span className="text-sm font-semibold text-gray-500 dark:text-gray-400">{f.original_name}</span>
                          {' '}<span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap dark:bg-amber-400/10 dark:text-amber-400 dark:border-amber-400/25">missing — re-upload</span>
                        </span>
                      )}
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${
                          f.is_current === false
                            ? 'bg-gray-100 text-gray-500 border-gray-200 dark:bg-gray-700 dark:text-gray-400 dark:border-gray-600'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-400 dark:border-emerald-400/25'
                        }`}>
                          v{f.version || 1}{f.is_current === false ? '' : ' • current'}
                        </span>
                        {f.uploaded_by_name && (
                          <span className="text-[11px] text-gray-500 dark:text-gray-400">by <strong>{f.uploaded_by_name}</strong></span>
                        )}
                        {f.evidence_kind && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 whitespace-nowrap dark:bg-violet-400/10 dark:text-violet-400 dark:border-violet-400/25" title="ML evidence type: procedure / record / metric">
                            {f.evidence_kind}
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        {f.mime_type || 'Unknown type'} · {(f.size_bytes / 1024).toFixed(0)} KB
                        · Uploaded {fmtDate(f.uploaded_at)}
                        {f.sha256 && <span className="font-mono" title={f.sha256}> · ⛨ {f.sha256.slice(0, 8)}…</span>}
                      </span>
                      <span className="text-[11px] text-gray-400 dark:text-gray-500">Question: <code className="font-mono text-[10px] bg-gray-100 px-1.5 py-0.5 rounded dark:bg-gray-700">{f.question_key}</code>
                        {(f.linked_question_keys || []).length > 0 && (
                          <> · also linked to: {(f.linked_question_keys || []).map(k => (
                            <code key={k} className="font-mono text-[10px] bg-teal-50 text-teal-700 px-1.5 py-0.5 rounded ml-1 dark:bg-teal-400/10 dark:text-teal-400">{k}</code>
                          ))}</>
                        )}
                      </span>
                      {(f.mapped_questions || []).filter(m => m.notes).map(m => (
                        <span key={m.id} className="text-[11px] text-gray-400 dark:text-gray-500">⤷ Q{m.question_key}: {m.notes}</span>
                      ))}
                      <span className="flex items-center gap-3 mt-0.5">
                        <button type="button" onClick={() => setMapFile(f)}
                          className="text-xs text-blue-600 hover:underline w-fit dark:text-blue-400">
                          Map to Questions ({(f.linked_question_keys || []).length} mapped)
                        </button>
                        <button type="button" onClick={() => setHistoryFile(f)}
                          className="text-xs text-gray-500 hover:text-gray-800 hover:underline w-fit dark:text-gray-400 dark:hover:text-gray-200"
                          title="See every version of this file plus who changed it and when">
                          🕓 History — who changed it
                        </button>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Permissions tab ── */}
        {tab === 'permissions' && isAdmin && (
          <div className="animate-fade-up">
            <p className="text-sm text-gray-500 leading-relaxed mb-5 dark:text-gray-400">
              Grant specific users access to this checklist beyond their default role.
              A Viewer can be upgraded to <strong className="text-gray-900 dark:text-gray-100">Edit</strong> access on this checklist only.
            </p>

            {/* Grant form */}
            <form className="flex gap-3.5 items-end flex-wrap mb-2" onSubmit={handleGrantPermission}>
              <div className="field flex-[2] min-w-[180px]">
                <label className="field-label">User</label>
                <select value={grantUser} onChange={e => setGrantUser(e.target.value)}>
                  <option value="">— Select user —</option>
                  {users
                    .filter(u => u.id !== checklist?.author && !perms.find(p => p.user === u.id))
                    .map(u => (
                      <option key={u.id} value={u.id}>{u.username} ({u.role})</option>
                    ))}
                </select>
              </div>
              <div className="field flex-1 min-w-[150px]">
                <label className="field-label">Access Level</label>
                <select value={grantLevel} onChange={e => setGrantLevel(e.target.value)}>
                  <option value="view">View only</option>
                  <option value="edit">Can edit</option>
                </select>
              </div>
              <div className="flex items-end pb-5">
                <button type="submit" className="btn-primary" disabled={granting || !grantUser}>
                  {granting ? 'Granting…' : 'Grant Access'}
                </button>
              </div>
            </form>
            {grantError && (
              <div className="text-sm font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 mb-4 dark:text-red-400 dark:bg-red-500/10 dark:border-red-500/20">
                {grantError}
              </div>
            )}

            {/* Current permissions */}
            {perms.length === 0 ? (
              <p className="text-sm text-gray-400 py-4 dark:text-gray-500">No custom permissions yet. Author and Admins always have full access.</p>
            ) : (
              <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm dark:bg-gray-800 dark:border-gray-700 dark:shadow-none">
                <div className="grid grid-cols-[1fr_100px_80px] sm:grid-cols-[1fr_120px_1fr_1fr_80px] gap-3 px-4 py-2.5 bg-gray-50 border-b border-gray-200 font-mono text-[9px] tracking-widest uppercase text-gray-400 dark:bg-gray-900/40 dark:border-gray-700 dark:text-gray-500">
                  <span>User</span>
                  <span>Access Level</span>
                  <span className="hidden sm:block">Granted By</span>
                  <span className="hidden sm:block">Granted At</span>
                  <span></span>
                </div>
                {perms.map((p, i) => (
                  <div key={p.id} className={`grid grid-cols-[1fr_100px_80px] sm:grid-cols-[1fr_120px_1fr_1fr_80px] gap-3 px-4 py-3 items-center text-sm hover:bg-gray-50 dark:hover:bg-gray-700/20 transition-colors ${
                    i < perms.length - 1 ? 'border-b border-gray-200 dark:border-gray-700' : ''
                  }`}>
                    <span className="font-semibold text-gray-900 truncate dark:text-gray-100">{p.username}</span>
                    <select
                      className="text-xs py-1.5 px-2"
                      value={p.access_level}
                      onChange={e => handleChangeLevel(p.id, e.target.value)}
                    >
                      <option value="view">View only</option>
                      <option value="edit">Can edit</option>
                    </select>
                    <span className="hidden sm:block text-xs text-gray-400 dark:text-gray-400">{p.granted_by_name || '—'}</span>
                    <span className="hidden sm:block text-xs text-gray-400 dark:text-gray-400">{fmtShort(p.granted_at)}</span>
                    <button className="btn-danger text-xs py-1.5 px-2.5"
                      onClick={() => handleRevokePermission(p.id)}>
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      </div>

      {mapFile && (
        <MapEvidenceModal
          checklist={checklist}
          file={mapFile}
          canEdit={canEdit}
          onUpdated={(updated) => { handleMappedFile(updated); setMapFile(updated); }}
          onClose={() => setMapFile(null)}
        />
      )}
      {historyFile && (
        <EvidenceHistoryModal
          checklistId={id}
          file={historyFile}
          onClose={() => setHistoryFile(null)}
        />
      )}
    </div>
  );
}
