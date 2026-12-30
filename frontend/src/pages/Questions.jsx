/**
 * Questions.jsx — All bugs fixed
 *
 * Fixes:
 *  1. doSave shows the ACTUAL error message in a visible banner — not a tiny badge
 *  2. readOnly correctly computed with type-safe author comparison
 *  3. Dead phaseSource state removed
 *  4. Submit Audit disabled during save to prevent double-submit
 *  5. loading indicator for custom types
 *  6. auto-save error doesn't block manual save
 *  7. All loading/error states handled with proper UX
 */

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import EvidenceHistoryModal from '../components/EvidenceHistoryModal';
import MaturityControl from '../components/MaturityControl';
import api, { apiErrMsg } from '../api/axios';
import { complianceValue } from '../utils/scoring';
import { questionLabel as sharedQuestionLabel } from '../utils/questionLabels';
import { PHASES as STATIC_PHASES } from '../data/questionsData';
import HelpTip from '../components/HelpTip';
import { placeAssessorSets } from '../utils/assessorPlacement';
import { HELP } from '../content/guidance';

// ─────────────────────────────────────────────────────────────
//  Constants
// ─────────────────────────────────────────────────────────────
// Compliance pill color classes — background / text / border per option kind
const CPILL_COLORS = {
  'cp-yes': { on: 'bg-emerald-50 text-emerald-700 border-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400 dark:border-emerald-400' },
  'cp-par': { on: 'bg-amber-50 text-amber-700 border-amber-600 dark:bg-amber-400/10 dark:text-amber-400 dark:border-amber-400' },
  'cp-no':  { on: 'bg-red-50 text-red-700 border-red-600 dark:bg-red-400/10 dark:text-red-400 dark:border-red-400' },
  'cp-na':  { on: 'bg-blue-50 text-blue-700 border-blue-600 dark:bg-blue-500/[0.14] dark:text-blue-400 dark:border-blue-500' },
};

// Default compliance options — used when question has no custom ones stored
// Points / numeric scores are NOT shown on the audit page (requirement). Scoring is still calculated and
// used by the summary, dashboard and reports; set to true only to bring the on-page scores back.
export const SHOW_SCORES = false;

const DEFAULT_COMPLIANCE_OPTS = [
  { value: 'yes',     label: 'Yes',     cls: 'cp-yes' },
  { value: 'partial', label: 'Partial', cls: 'cp-par' },
  { value: 'no',      label: 'No',      cls: 'cp-no'  },
  { value: 'na',      label: 'N/A',     cls: 'cp-na'  },
];

// Get compliance options for a question:
// If the question has _for:'compliance' options stored → use those (custom labels)
// Otherwise → use the hardcoded defaults
function getComplianceOpts(q) {
  const custom = (q?.options || []).filter(o => o._for === 'compliance');
  if (custom.length > 0) {
    return custom.map((o, i) => ({
      value: o.value,
      label: o.label,
      cls: ['cp-yes','cp-par','cp-no','cp-na'][i] || 'cp-na',
    }));
  }
  return DEFAULT_COMPLIANCE_OPTS;
}

// Get radio or checkbox options for a question by _for type
function getTypedOpts(q, forType) {
  const typed = (q?.options || []).filter(o => o._for === forType);
  // Fallback: if no _for tags exist at all (legacy data), use all options for radio
  if (typed.length === 0 && forType === 'radio') {
    const untagged = (q?.options || []).filter(o => !o._for);
    return untagged;
  }
  if (typed.length === 0 && forType === 'checkbox') {
    const untagged = (q?.options || []).filter(o => !o._for);
    return untagged;
  }
  return typed;
}

// Shared byte-size formatter (single definition — reused by both upload sections).
const fmtBytes = b => b < 1024 ? `${b} B` : b < 1048576 ? `${(b/1024).toFixed(0)} KB` : `${(b/1048576).toFixed(1)} MB`;

// ─────────────────────────────────────────────────────────────
//  PDF generation
// ─────────────────────────────────────────────────────────────
async function generatePDF(checklist, phases, answers) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const LM = 14, MR = 196;
  let y = 20;

  const guard = () => { if (y > 270) { doc.addPage(); y = 18; } };
  const line = (txt, x, sz = 10, bold = false, rgb = [20,20,20]) => {
    guard();
    doc.setFontSize(sz); doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setTextColor(...rgb);
    doc.splitTextToSize(String(txt||''), MR - x).forEach(ln => { guard(); doc.text(ln, x, y); y += sz * 0.44; });
  };
  const kv = (label, val) => {
    guard();
    doc.setFontSize(8); doc.setFont('helvetica','bold'); doc.setTextColor(100,100,100);
    doc.text(label.toUpperCase()+':', LM, y);
    doc.setFont('helvetica','normal'); doc.setTextColor(20,20,20);
    doc.splitTextToSize(String(val||'—'), MR-LM-34).forEach(ln => { doc.text(ln, LM+34, y); y += 5.2; });
  };

  doc.setFillColor(37,99,235); doc.rect(0,0,210,30,'F');
  doc.setFontSize(17); doc.setFont('helvetica','bold'); doc.setTextColor(255,255,255);
  doc.text('CHECKLIST REPORT', LM, 14);
  doc.setFontSize(11); doc.setFont('helvetica','normal');
  doc.text(checklist.title, LM, 22);
  y = 38;

  kv('Client', checklist.client); kv('Author', checklist.author_name);
  kv('Date', checklist.date);
  kv('Type', [checklist.checklist_type, checklist.subtype].filter(Boolean).join(' / ') || '—');
  kv('Status', checklist.is_complete ? 'Complete' : 'In Progress');
  if (checklist.remarks) kv('Remarks', checklist.remarks);

  // Score summary header block
  const phaseScs = phases.map(p => {
    const qs2  = p.questions || [];
    const sc2  = qs2.reduce((s, q) => {
      const k2  = String(q.id);
      const ft2 = q.field_types || [];
      const opts = q.options || [];
      const getOScore = (forType, val) => {
        const o = opts.find(x => x._for === forType && x.value === val);
        return o?.score || 0;
      };
      if (ft2.includes('compliance')) {
        const v2 = answers[`${k2}_compliance`] || answers[k2] || '';
        const stored = opts.find(x => x._for === 'compliance' && x.value === v2);
        return s + (stored?.score || 0);
      }
      if (ft2.includes('radio')) return s + getOScore('radio', answers[`${k2}_radio`] || '');
      return s;
    }, 0);
    const mx2 = qs2.reduce((s, q) => {
      const mx = q.max_score > 0 ? q.max_score : Math.max(0, ...(q.options||[]).map(o=>o.score||0));
      return s + mx;
    }, 0);
    return { label: p.label, score: sc2, max: mx2 };
  });
  const totSc = phaseScs.reduce((s,p)=>s+p.score,0);
  const totMx = phaseScs.reduce((s,p)=>s+p.max,0);
  const totPct = totMx > 0 ? Math.round((totSc/totMx)*100) : null;

  if (totMx > 0) {
    guard();
    doc.setFillColor(245,247,255); doc.rect(LM, y, MR-LM, 14, 'F');
    doc.setDrawColor(37,99,235); doc.rect(LM, y, MR-LM, 14);
    doc.setFontSize(11); doc.setFont('helvetica','bold'); doc.setTextColor(37,99,235);
    doc.text(`TOTAL SCORE: ${totSc} / ${totMx}  (${totPct}%)`, LM+4, y+9);
    y += 20;
  }
  y += 6;

  phases.forEach((phase, pi) => {
    guard();
    doc.setFillColor(37,99,235); doc.rect(LM, y, MR-LM, 8.5, 'F');
    doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(255,255,255);
    doc.text(`${String(pi+1).padStart(2,'0')}  ·  ${phase.label}`, LM+3, y+5.8);
    y += 13;

    (phase.questions||[]).forEach(q => {
      guard();
      const k = String(q.id);
      line(`${q.ref?q.ref+' · ':''}${q.title}`, LM, 10, true);
      y += 1;
      line(q.text, LM+2, 8.5, false, [70,70,70]);
      y += 3;

      if ((q.field_types||[]).includes('compliance')) {
        const v = answers[`${k}_compliance`] || answers[k] || '';
        const found = getComplianceOpts(q).find(c => c.value === v);
        const rgb = v==='yes'?[5,150,105]:(v==='partial'||v==='partially')?[180,120,0]:v==='no'?[200,38,38]:[120,120,120];
        doc.setFontSize(9.5); doc.setFont('helvetica','bold'); doc.setTextColor(...rgb);
        doc.text(`•  ${found?found.label.toUpperCase():'NOT ANSWERED'}`, LM+2, y); y += 7;
      }
      if ((q.field_types||[]).includes('radio')) {
        const v = answers[`${k}_radio`]||'';
        const f = (q.options||[]).find(o=>o.value===v);
        if (f) { line(`Selection: ${f.label}`, LM+2, 8.5, false, [60,60,60]); y += 2; }
      }
      if ((q.field_types||[]).includes('text') && answers[`${k}_text`]) {
        line(`Response: ${answers[`${k}_text`]}`, LM+2, 8.5, false, [60,60,60]); y += 2;
      }
      const obs = answers[`${k}_obs`]||'';
      if (obs) {
        doc.setFontSize(7.5); doc.setFont('helvetica','bold'); doc.setTextColor(120,120,120);
        doc.text('OBSERVATIONS / EVIDENCE', LM+2, y); y += 4.5;
        line(obs, LM+2, 8.5, false, [60,60,60]); y += 2;
      }
      // Question score
      const qScoreVal = (() => {
        const k3 = String(q.id); const ft3 = q.field_types || []; const opts3 = q.options || [];
        const mx3 = q.max_score > 0 ? q.max_score : Math.max(0, ...opts3.map(o=>o.score||0));
        if (mx3 === 0) return null;
        let sc3 = 0;
        if (ft3.includes('compliance')) {
          const v3 = answers[`${k3}_compliance`] || answers[k3] || '';
          const o3 = opts3.find(x => x._for === 'compliance' && x.value === v3);
          sc3 = o3?.score || 0;
        } else if (ft3.includes('radio')) {
          const v3 = answers[`${k3}_radio`] || '';
          const o3 = opts3.find(x => x._for === 'radio' && x.value === v3);
          sc3 = o3?.score || 0;
        }
        return { sc3, mx3 };
      })();
      if (qScoreVal) {
        doc.setFontSize(8); doc.setFont('helvetica','bold');
        doc.setTextColor(qScoreVal.sc3 > 0 ? 5 : 150, qScoreVal.sc3 > 0 ? 150 : 100, qScoreVal.sc3 > 0 ? 105 : 100);
        doc.text(`Score: ${qScoreVal.sc3}/${qScoreVal.mx3} pts`, LM+2, y); y += 5;
      }
      y += 2;
      doc.setDrawColor(200,200,200); doc.line(LM, y-1, MR, y-1); y += 3;
    });

    // score footer
    const ph = phaseScs[pi];
    if (ph && ph.max > 0) {
      guard();
      const ppct = Math.round((ph.score/ph.max)*100);
      doc.setFontSize(8.5); doc.setFont('helvetica','bold'); doc.setTextColor(37,99,235);
      doc.text(`Score: ${ph.score}/${ph.max} (${ppct}%)`, LM, y); y += 6;
    }
    y += 4;
  });

  // Total score footer
  if (totMx > 0) {
    guard();
    doc.setFillColor(37,99,235); doc.rect(LM, y, MR-LM, 12,'F');
    doc.setFontSize(12); doc.setFont('helvetica','bold'); doc.setTextColor(255,255,255);
    doc.text(`FINAL SCORE: ${totSc} / ${totMx}  (${totPct}%)`, LM+4, y+8.5);
    y += 16;
  }

  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFontSize(7); doc.setFont('helvetica','normal'); doc.setTextColor(160,160,160);
    doc.text(`${checklist.title}  ·  Generated ${new Date().toLocaleDateString()}  ·  Page ${i} of ${total}`, LM, 293);
  }
  doc.save(`${checklist.title.replace(/[^a-z0-9]/gi,'_')}_report.pdf`);
}

// ─────────────────────────────────────────────────────────────
//  PhaseUploadSection — shared upload at the phase level
// ─────────────────────────────────────────────────────────────
function PhaseUploadSection({ phase, checklistId, allFiles, readOnly, onFileAdded, onFileRemoved, defaultExpanded = true }) {
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState('');
  const [expanded, setExpanded] = useState(defaultExpanded);
  const phaseKey   = `phase_${phase.id ?? phase.label}`;
  const phaseFiles = allFiles.filter(f => f.question_key === phaseKey);
  const fmt = fmtBytes;

  const handleUpload = async (e) => {
    const file = e.target.files[0];
    if (!file || readOnly) return;
    e.target.value = '';
    setUploadErr(''); setUploading(true);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('question_key', phaseKey);
    fd.append('scope', 'phase');
    try {
      const r = await api.post(`/checklists/${checklistId}/files/`, fd);
      onFileAdded(r.data);
    } catch (err) {
      setUploadErr(apiErrMsg(err));
    } finally { setUploading(false); }
  };

  const handleRemove = async (fid) => {
    if (!window.confirm('Remove this attachment?')) return;
    await api.delete(`/checklists/${checklistId}/files/${fid}/`).catch(() => {});
    onFileRemoved(fid);
  };

  if (readOnly && phaseFiles.length === 0) return null;

  return (
    <div className={`qs-section-attachments bg-white border border-dashed border-slate-300 rounded-lg px-3 py-2 mb-3 shadow-sm dark:bg-slate-900 dark:border-slate-600 ${expanded ? 'is-expanded' : 'is-collapsed'}`}>
      <button type="button" className="qs-section-attachments-toggle w-full flex items-center justify-between gap-3 text-left" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
        <span className="flex items-center gap-2 text-[12px] font-semibold text-gray-700 dark:text-gray-300">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="text-blue-600 flex-shrink-0 dark:text-blue-400">
            <path d="M3 2h7l3 3v7H3V2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
            <path d="M10 2v4h3" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
          </svg>
          <span>Section Attachments <em className="font-normal italic text-gray-400 text-xs not-italic dark:text-gray-500">(shared for all questions in this section)</em></span>
          <span className="font-normal text-[11px] text-slate-500">{phaseFiles.length} {phaseFiles.length === 1 ? 'document' : 'documents'} attached</span>
        </span>
        <span aria-hidden="true" className="qs-attachment-chevron text-slate-500 text-sm">{expanded ? '⌃' : '⌄'}</span>
      </button>
      {expanded && (
        <div className="qs-section-attachments-content pt-2">
      {phaseFiles.length > 0 && (
        <div className="flex flex-col gap-1.5 mb-2">
          {phaseFiles.map(f => (
            <div key={f.id} className="flex items-center gap-2.5 px-2.5 py-1.5 bg-white border border-gray-200 rounded text-[12px] text-gray-500 dark:bg-gray-900 dark:border-gray-700 dark:text-gray-500">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="flex-shrink-0">
                <path d="M3 2h8l2 2v9H3V2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
              </svg>
              {f.url ? (
                <a href={f.url} target="_blank" rel="noreferrer" className="flex-1 text-blue-600 no-underline font-medium whitespace-nowrap overflow-hidden text-ellipsis hover:underline dark:text-blue-400">{f.original_name}</a>
              ) : (
                <span className="flex-1 min-w-0 whitespace-nowrap overflow-hidden text-ellipsis" title="File bytes are missing on the server — please re-upload">
                  <span className="font-medium text-gray-500 dark:text-gray-400">{f.original_name}</span>
                  {' '}<span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap dark:bg-amber-400/10 dark:text-amber-400 dark:border-amber-400/25">missing — re-upload</span>
                </span>
              )}
              <span className="font-mono text-[10px] text-gray-400 whitespace-nowrap dark:text-gray-500">{fmt(f.size_bytes)}</span>
              {!readOnly && (
                <button className="bg-transparent border-none text-gray-400 text-base leading-none px-1 rounded hover:text-red-600 transition-colors dark:text-gray-500 dark:hover:text-red-400" onClick={() => handleRemove(f.id)} title="Remove">×</button>
              )}
            </div>
          ))}
        </div>
      )}
      {!readOnly && (
        <>
          <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 border border-dashed border-gray-300 rounded-lg text-xs font-medium text-gray-700 cursor-pointer transition-colors w-fit select-none bg-transparent hover:border-blue-600 hover:text-blue-600 hover:bg-blue-50 dark:border-gray-700 dark:text-gray-300 dark:hover:border-blue-500 dark:hover:text-blue-400 dark:hover:bg-blue-500/10 ${uploading ? 'opacity-60 cursor-not-allowed' : ''}`}>
            <input type="file" multiple onChange={handleUpload} disabled={uploading} className="hidden" />
            {uploading
              ? <><span className="spinner w-3 h-3 border-[1.5px]" /> Uploading…</>
              : <><svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M6 1v7M3.5 5.5L6 3l2.5 2.5M1.5 10.5h9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                </svg> Attach to entire section</>
            }
          </label>
          {uploadErr && <p className="text-[13px] text-red-600 bg-red-50 px-3 py-1.5 rounded mt-1.5 dark:text-red-400 dark:bg-red-400/10">{uploadErr}</p>}
        </>
      )}

        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  QuestionCard
// ─────────────────────────────────────────────────────────────
/** Question ids answered N/A without a justification note (rule: N/A needs a reason). */
export function findNaMissing(answers) {
  const bad = [];
  Object.keys(answers || {}).forEach(k => {
    if (!k.endsWith('_compliance') || answers[k] !== 'na') return;
    const id = k.slice(0, -'_compliance'.length);
    const note = String(answers[`${id}_obs`] || answers[`${id}_text`] || '').trim();
    if (!note) bad.push(id);
  });
  return bad;
}
const NA_MSG = 'Add a justification note for every Not Applicable answer — your changes will save once each N/A has a reason.';

export function QuestionCard({ q, phase, subtype, requirement, answers, setAns, readOnly, checklistId, allFiles, allQuestions, onFileAdded, onFileUpdated, onFileRemoved, onCreateFinding, questionScore, questionMaxScore, evidenceEnabled = true }) {
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState('');
  const [linking, setLinking]     = useState(false);
  const [linkErr, setLinkErr]     = useState('');
  const [linkPick, setLinkPick]   = useState('');
  const [linkSearch, setLinkSearch] = useState('');
  const [linkNotes, setLinkNotes]   = useState('');
  const [historyFile, setHistoryFile] = useState(null);
  // Phase 1 (ML): evidence type for the maturity gate.
  const [uploadKind, setUploadKind] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDesc, setUploadDesc] = useState('');
  const [kindErr, setKindErr] = useState('');

  const qKey      = String(q.id);
  const qLabelMap = useMemo(() => {
    const m = new Map();
    for (const qq of allQuestions || []) m.set(String(qq.id), { ref: qq.ref || '', title: qq.title || '' });
    return m;
  }, [allQuestions]);
  const questionLabel = (key) => sharedQuestionLabel(qLabelMap, key);
  const linkedToHere = f => (f.linked_question_keys || []).map(String).includes(qKey);
  const myFiles   = allFiles.filter(f => String(f.question_key) === qKey || linkedToHere(f));
  // Other current question-scope files that could be linked to this question.
  const linkCandidates = allFiles.filter(f =>
    f.is_current !== false && f.scope === 'question' &&
    String(f.question_key) !== qKey && !linkedToHere(f));
  const mappingFor = f => (f.mapped_questions || []).find(m => String(m.question_key) === qKey);
  // Search box filters the link picker by file name or source question.
  const ls = linkSearch.trim().toLowerCase();
  const visibleCandidates = !ls ? linkCandidates : linkCandidates.filter(f =>
    (f.original_name || '').toLowerCase().includes(ls) ||
    questionLabel(f.question_key).toLowerCase().includes(ls));
  const fieldTypes = Array.isArray(q.field_types) ? q.field_types : ['compliance','textarea'];
  const compVal   = answers[`${qKey}_compliance`] || answers[qKey] || '';
  const radioVal  = answers[`${qKey}_radio`] || '';
  const cbVal     = answers[`${qKey}_checkbox`] || [];
  const textVal   = answers[`${qKey}_text`] || '';
  const obsVal    = answers[`${qKey}_obs`] || '';


  const handleUpload = async (e) => {
    const file = e.target.files[0];
    if (!file || readOnly) return;
    e.target.value = '';
    setUploadErr(''); setUploading(true);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('question_key', qKey);
    if (uploadKind) fd.append('evidence_kind', uploadKind);
    if (uploadTitle.trim()) fd.append('title', uploadTitle.trim());
    if (uploadDesc.trim()) fd.append('description', uploadDesc.trim());
    try {
      const r = await api.post(`/checklists/${checklistId}/files/`, fd);
      onFileAdded(r.data);
      setUploadTitle(''); setUploadDesc('');
    } catch (err) {
      setUploadErr(apiErrMsg(err));
    } finally { setUploading(false); }
  };

  const handleKindChange = async (f, kind) => {
    setKindErr('');
    try {
      const r = await api.patch(`/checklists/${checklistId}/files/${f.id}/`, { evidence_kind: kind });
      onFileUpdated(r.data);
    } catch (err) {
      setKindErr(apiErrMsg(err));
    }
  };

  const handleRemoveFile = async (f) => {
    const isPrimary = String(f.question_key) === qKey;
    if (!window.confirm(isPrimary
      ? 'Remove this attachment? It will also disappear from every question it is linked to.'
      : 'Remove the link to this question? The file stays attached to its other question(s).')) return;
    if (isPrimary) {
      await api.delete(`/checklists/${checklistId}/files/${f.id}/`).catch(() => {});
      onFileRemoved(f.id);
    } else {
      setLinkErr('');
      try {
        const r = await api.delete(`/checklists/${checklistId}/files/${f.id}/links/${encodeURIComponent(qKey)}/`);
        onFileUpdated(r.data);
      } catch (err) {
        setLinkErr(apiErrMsg(err));
      }
    }
  };

  const handleLinkFile = async () => {
    if (!linkPick || readOnly) return;
    setLinkErr(''); setLinking(true);
    try {
      const r = await api.post(`/checklists/${checklistId}/files/${linkPick}/links/`,
        { question_key: qKey, notes: linkNotes.trim() });
      onFileUpdated(r.data);
      setLinkPick(''); setLinkNotes(''); setLinkSearch('');
    } catch (err) {
      setLinkErr(apiErrMsg(err));
    } finally {
      setLinking(false);
    }
  };

  const fmt = fmtBytes;

  return (
    <div id={`q-${qKey}`} className={`relative bg-white border border-slate-200 border-l-4 rounded-lg px-4 py-3 flex flex-col gap-2.5 transition-all shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:shadow-md hover:border-slate-300 dark:bg-slate-900 dark:border-slate-700/80 dark:hover:border-slate-600 dark:shadow-none ${
        compVal==='yes' ? 'border-l-emerald-500' : (compVal==='partial'||compVal==='partially') ? 'border-l-amber-500' : compVal==='no' ? 'border-l-red-500' : compVal==='na' ? 'border-l-blue-400' : 'border-l-slate-300 dark:border-l-slate-600'
      } ${readOnly ? 'opacity-90' : ''}`}>
      <div className="flex items-baseline gap-2.5 flex-wrap">
        {onCreateFinding && <button type="button" onClick={() => onCreateFinding(q)} className="ml-auto order-last inline-flex items-center gap-1.5 rounded-md border border-blue-300 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-500/40 dark:text-blue-300 dark:hover:bg-blue-500/10" title="Create finding from this question">⚑ Finding</button>}
        {q.ref && <span className="font-mono text-[11px] font-semibold tracking-wider text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded flex-shrink-0 dark:text-blue-300 dark:bg-blue-500/10 dark:border-blue-400/20">{q.ref}</span>}
        {SHOW_SCORES && questionMaxScore > 0 && (
          <span className={`ml-auto flex-shrink-0 font-mono text-[11px] font-bold tracking-wide px-2.5 py-0.5 rounded-[20px] border transition-colors ${
            questionScore > 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-400 dark:border-emerald-400/25' : 'bg-gray-100 text-gray-400 border-gray-200 dark:bg-gray-700 dark:text-gray-500 dark:border-gray-700'
          }`}>
            {questionScore}/{questionMaxScore} pts
          </span>
        )}
      </div>
      {requirement && (
        <div className="flex items-center gap-2 -mt-2 flex-wrap" title={requirement.title || requirement.label}>
          {String(requirement.kind || '').toLowerCase() === 're' ? (
            <span className="font-mono text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded border bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-400/10 dark:text-violet-400 dark:border-violet-400/25">
              RE
            </span>
          ) : String(requirement.kind || '').toLowerCase() === 'br' ? (
            <span className="font-mono text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded border bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/25">
              BR
            </span>
          ) : null}
          {requirement.foundational_req != null && (
            <span className="font-mono text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded border bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-400/10 dark:text-teal-400 dark:border-teal-400/25"
              title={`Foundational Requirement FR${requirement.foundational_req}${requirement.min_sl != null ? ` — applies from SL${requirement.min_sl}` : ''}`}>
              FR{requirement.foundational_req}{requirement.min_sl != null ? ` · SL${requirement.min_sl}+` : ''}
            </span>
          )}
        </div>
      )}
      <p className="text-[14px] font-semibold text-slate-900 leading-snug -mt-1 max-w-5xl dark:text-slate-100">{q.text}</p>

      {(q.guidance || q.evidence_required) && (
        <div className="flex flex-col gap-1.5 bg-slate-50 border border-slate-200 border-l-[3px] border-l-blue-500 rounded-md px-3 py-2 dark:bg-slate-800/60 dark:border-slate-700 dark:border-l-blue-400">
          {q.guidance && (
            <p className="text-[13px] text-gray-600 leading-relaxed dark:text-gray-300">
              <strong className="text-gray-800 dark:text-gray-100">Guidance: </strong>{q.guidance}
            </p>
          )}
          {q.evidence_required && (
            <p className="text-[13px] text-gray-600 leading-relaxed dark:text-gray-300">
              <strong className="text-gray-800 dark:text-gray-100">Evidence required: </strong>{q.evidence_required}
            </p>
          )}
        </div>
      )}

      {fieldTypes.includes('compliance') && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-slate-500 dark:text-slate-400">Compliance</span>
          <div className="flex gap-2 flex-wrap">
            {getComplianceOpts(q).map(opt => {
              const on = compVal === opt.value;
              return (
                <label key={opt.value}
                  className={`inline-flex items-center justify-center gap-1.5 min-w-[88px] px-4 py-2 rounded-md text-[13px] font-semibold tracking-wide select-none border transition-all duration-150 focus-within:ring-2 focus-within:ring-blue-500/50 ${
                    readOnly ? 'cursor-default pointer-events-none' : 'cursor-pointer'
                  } ${
                    on
                      ? `font-bold shadow-sm ${CPILL_COLORS[opt.cls]?.on || CPILL_COLORS['cp-na'].on}`
                      : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-400/60 dark:hover:bg-blue-500/10 dark:hover:text-blue-300'
                  }`}>
                  <input type="radio" name={`comp_${qKey}`} value={opt.value}
                    checked={compVal===opt.value}
                    onChange={() => !readOnly && setAns(`${qKey}_compliance`, opt.value)}
                    disabled={readOnly} className="sr-only" />
                  {on && <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 6.5l2.5 2.5 4.5-5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  {opt.label}
                </label>
              );
            })}
          </div>
          {compVal === 'na' && !fieldTypes.includes('textarea') && (
            <div className="flex flex-col gap-1" data-testid="na-justification">
              <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-amber-700 dark:text-amber-400">
                Justification for Not Applicable (required)
                <HelpTip title={HELP.naJustification.title} body={HELP.naJustification.body} more={HELP.naJustification.more} className="ml-1 normal-case" />
              </span>
              <textarea className="text-sm py-2 px-3 resize-y min-h-[70px]"
                value={obsVal} readOnly={readOnly}
                onChange={e => !readOnly && setAns(`${qKey}_obs`, e.target.value)}
                placeholder={readOnly ? '—' : 'Why does this requirement not apply?'} />
            </div>
          )}
          {compVal === 'na' && fieldTypes.includes('textarea') && !String(obsVal || '').trim() && (
            <span className="text-xs text-amber-600 dark:text-amber-400" data-testid="na-justification-hint">
              A justification is required for Not Applicable — add it in the Observations box below.
            </span>
          )}
        </div>
      )}

      {fieldTypes.includes('radio') && getTypedOpts(q, 'radio').length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-slate-500 dark:text-slate-400">Select one</span>
          <div className="flex flex-col gap-1.5">
            {getTypedOpts(q, 'radio').map(opt => {
              const on = radioVal === opt.value;
              return (
                <label key={opt.value}
                  className={`opt ${on ? 'opt-on' : ''} ${readOnly ? 'opt-static' : ''}`}>
                  <input type="radio" name={`radio_${qKey}`} value={opt.value}
                    checked={radioVal===opt.value}
                    onChange={() => !readOnly && setAns(`${qKey}_radio`, opt.value)}
                    disabled={readOnly} className="sr-only" />
                  <span className="opt-mark rounded-full" aria-hidden="true">
                    <span className={`h-2 w-2 rounded-full bg-white transition-transform duration-150 ${on ? 'scale-100' : 'scale-0'}`} />
                  </span>
                  <span className="text-sm leading-snug">{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {fieldTypes.includes('checkbox') && getTypedOpts(q, 'checkbox').length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-slate-500 dark:text-slate-400">Select all that apply</span>
          <div className="flex flex-col gap-1.5">
            {getTypedOpts(q, 'checkbox').map(opt => {
              const checked = cbVal.includes(opt.value);
              return (
                <label key={opt.value}
                  className={`opt ${checked ? 'opt-on' : ''} ${readOnly ? 'opt-static' : ''}`}>
                  <input type="checkbox" checked={checked} disabled={readOnly} className="sr-only"
                    onChange={() => {
                      if (readOnly) return;
                      setAns(`${qKey}_checkbox`, checked ? cbVal.filter(v=>v!==opt.value) : [...cbVal, opt.value]);
                    }} />
                  <span className="opt-mark rounded-md" aria-hidden="true">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className={`transition-transform duration-150 ${checked ? 'scale-100' : 'scale-0'}`}>
                      <path d="M2.5 6.5l2.5 2.5 4.5-5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </span>
                  <span className="text-sm leading-snug">{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {fieldTypes.includes('text') && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-slate-500 dark:text-slate-400">Response</span>
          <input className="text-sm py-2.5 px-3" type="text" value={textVal} readOnly={readOnly}
            onChange={e => !readOnly && setAns(`${qKey}_text`, e.target.value)}
            placeholder={readOnly ? '—' : (q.placeholder || 'Enter your response…')} />
        </div>
      )}

      {fieldTypes.includes('textarea') && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-slate-500 dark:text-slate-400">Observations / Evidence</span>
          <textarea className="text-sm leading-relaxed py-2.5 px-3 resize-y min-h-[100px]" value={obsVal} readOnly={readOnly}
            onChange={e => !readOnly && setAns(`${qKey}_obs`, e.target.value)}
            placeholder={readOnly ? '—' : (q.placeholder || 'Document your findings, evidence, or notes…')} />
        </div>
      )}

      {/* Evidence upload follows the question's own setting (enabled where the checklist requires evidence);
          files already attached stay visible even if upload was later switched off. */}
      {((evidenceEnabled && fieldTypes.includes('file')) || myFiles.length > 0) && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-slate-500 dark:text-slate-400">Attachments</span>
          {myFiles.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {myFiles.map(f => {
                const isPrimary = String(f.question_key) === qKey;
                const mapping = !isPrimary ? mappingFor(f) : null;
                return (
                <div key={f.id} className="flex items-center gap-2.5 px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-md text-[13px] text-slate-500 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-400">
                  <svg width="15" height="15" viewBox="0 0 15 15" fill="none" className="flex-shrink-0">
                    <path d="M3 2h7l3 3v9H3V2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                    <path d="M10 2v4h3" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                  </svg>
                  <span className="flex-1 min-w-0">
                    {f.url ? (
                      <a href={f.url} target="_blank" rel="noreferrer" className="block text-blue-600 no-underline font-medium whitespace-nowrap overflow-hidden text-ellipsis hover:underline dark:text-blue-400">{f.title || f.original_name}</a>
                    ) : (
                      <span className="block whitespace-nowrap overflow-hidden text-ellipsis" title="File bytes are missing on the server — please re-upload">
                        <span className="font-medium text-gray-500 dark:text-gray-400">{f.original_name}</span>
                        {' '}<span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap dark:bg-amber-400/10 dark:text-amber-400 dark:border-amber-400/25">missing — re-upload</span>
                      </span>
                    )}
                    {(f.title || f.description || f.integrity_status === 'mismatch') && (
                      <span className="block text-[11px] text-gray-500 dark:text-gray-400">
                        {f.title ? <>{f.original_name}{f.description ? ' — ' : ''}</> : null}{f.description}
                        {f.integrity_status === 'mismatch' && (
                          <span className="ml-1 font-mono text-[10px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 border border-red-300 dark:bg-red-500/15 dark:text-red-400">HASH MISMATCH</span>)}
                      </span>
                    )}
                    {mapping?.notes && (
                      <span className="block text-[11px] text-gray-400 whitespace-nowrap overflow-hidden text-ellipsis dark:text-gray-500" title={mapping.notes}>⤷ {mapping.notes}</span>
                    )}
                  </span>
                  {!isPrimary && (
                    <span title={`Linked from: ${questionLabel(f.question_key)}`}
                      className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 whitespace-nowrap dark:bg-teal-400/10 dark:text-teal-400 dark:border-teal-400/25">linked</span>
                  )}
                  <span className="font-mono text-[10px] text-gray-400 whitespace-nowrap dark:text-gray-500" title={f.uploaded_by_name ? `Uploaded by ${f.uploaded_by_name}` : ''}>
                    {f.version > 1 ? `v${f.version} · ` : ''}{fmt(f.size_bytes)}{f.uploaded_by_name ? ` · ${f.uploaded_by_name}` : ''}
                  </span>
                  {!readOnly ? (
                    <select value={f.evidence_kind || ''} onChange={e => handleKindChange(f, e.target.value)}
                      title="Evidence type for the ML gate: procedure / record / metric"
                      className="text-[10px] rounded border border-gray-200 bg-white px-1 py-0.5 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-200">
                      <option value="">Unspecified</option>
                      <option value="procedure">Procedure</option>
                      <option value="record">Record</option>
                      <option value="metric">Metric</option>
                    </select>
                  ) : (f.evidence_kind ? (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 whitespace-nowrap dark:bg-violet-400/10 dark:text-violet-400 dark:border-violet-400/25">{f.evidence_kind}</span>
                  ) : null)}
                  <button className="bg-transparent border-none text-gray-400 text-[11px] leading-none px-1 rounded hover:text-blue-600 hover:underline transition-colors dark:text-gray-500 dark:hover:text-blue-400"
                    onClick={() => setHistoryFile(f)} title="See every version plus who changed it and when">🕓</button>
                  {!readOnly && <button className="bg-transparent border-none text-gray-400 text-base leading-none px-1 rounded hover:text-red-600 transition-colors dark:text-gray-500 dark:hover:text-red-400" onClick={() => handleRemoveFile(f)} title={isPrimary ? 'Remove' : 'Unlink from this question'}>×</button>}
                </div>
                );
              })}
            </div>
          )}
          {!readOnly && linkCandidates.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold tracking-[.08em] uppercase text-slate-500 dark:text-slate-400">Map existing evidence</span>
              <div className="flex items-center gap-2 flex-wrap">
                <input type="search" value={linkSearch} onChange={e => setLinkSearch(e.target.value)}
                  placeholder="Search evidence or source question…"
                  className="text-[13px] flex-1 min-w-[140px]"
                  aria-label="Search evidence to link" />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select value={linkPick} onChange={e => { setLinkPick(e.target.value); setLinkErr(''); }}
                  disabled={linking}
                  className="text-[13px] max-w-full flex-1 min-w-[140px]"
                  aria-label="Link existing evidence to this question">
                  <option value="">Select evidence… ({visibleCandidates.length} available)</option>
                  {visibleCandidates.map(f => (
                    <option key={f.id} value={f.id}>
                      {f.original_name} (from: {questionLabel(f.question_key)})
                    </option>
                  ))}
                </select>
                <button type="button" onClick={handleLinkFile} disabled={linking || !linkPick}
                  className="btn btn-ghost px-2.5 py-1 text-xs">
                  {linking ? 'Linking…' : 'Link'}
                </button>
              </div>
              {linkPick && (
                <input type="text" value={linkNotes} onChange={e => setLinkNotes(e.target.value)}
                  placeholder="Mapping note (optional) — why this evidence applies here"
                  className="text-[13px]" maxLength={2000}
                  aria-label="Mapping note" />
              )}
            </div>
          )}
          {linkErr && <p className="text-[13px] text-red-600 bg-red-50 px-3 py-1.5 rounded mt-1 dark:text-red-400 dark:bg-red-400/10">{linkErr}</p>}
          {!readOnly && (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                  Evidence type <HelpTip title={HELP.evidenceType.title} body={HELP.evidenceType.body} more={HELP.evidenceType.more} />
                  <select value={uploadKind} onChange={e => setUploadKind(e.target.value)}
                    title="Procedure = policy/training · Record = log/checklist showing repeatable practice · Metric = analysis + improvement"
                    className="ml-1.5 text-xs rounded border border-gray-200 bg-white px-1.5 py-1 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100">
                    <option value="">Unspecified</option>
                    <option value="procedure">Procedure</option>
                    <option value="record">Record</option>
                    <option value="metric">Metric</option>
                  </select>
                </label>
                <input value={uploadTitle} onChange={e => setUploadTitle(e.target.value)} maxLength={200}
                  placeholder="Evidence title (optional)" aria-label="Evidence title"
                  className="text-xs rounded border border-gray-200 bg-white px-2 py-1 w-48 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100" />
                <input value={uploadDesc} onChange={e => setUploadDesc(e.target.value)}
                  placeholder="Description (optional)" aria-label="Evidence description"
                  className="text-xs rounded border border-gray-200 bg-white px-2 py-1 flex-1 min-w-[160px] dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100" />
              </div>
              <label className={`inline-flex items-center gap-1.5 px-4 py-2 border border-dashed border-slate-300 bg-slate-50 rounded-md text-[13px] font-medium text-gray-700 cursor-pointer transition-colors w-fit select-none hover:border-blue-600 hover:text-blue-600 hover:bg-blue-50 dark:border-gray-700 dark:text-gray-300 dark:hover:border-blue-500 dark:hover:text-blue-400 dark:hover:bg-blue-500/10 ${uploading ? 'opacity-60 cursor-not-allowed' : ''}`}>
                <input type="file" multiple onChange={handleUpload} disabled={uploading} className="hidden" />
                {uploading
                  ? <><span className="spinner w-3 h-3 border-[1.5px]" /> Uploading…</>
                  : <><svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                      <path d="M6.5 1.5v7M4 6l2.5-2.5L9 6M1.5 10.5h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg> Attach file</>
                }
              </label>
              {uploadErr && <p className="text-[13px] text-red-600 bg-red-50 px-3 py-1.5 rounded mt-1.5 dark:text-red-400 dark:bg-red-400/10">{uploadErr}</p>}
              {kindErr && <p className="text-[13px] text-red-600 bg-red-50 px-3 py-1.5 rounded mt-1.5 dark:text-red-400 dark:bg-red-400/10">{kindErr}</p>}
            </>
          )}
        </div>
      )}

      {historyFile && (
        <EvidenceHistoryModal
          checklistId={checklistId}
          file={historyFile}
          onClose={() => setHistoryFile(null)}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  Main Questions page
// ─────────────────────────────────────────────────────────────
export default function Questions() {
  const { id }   = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlMode  = searchParams.get('mode'); // 'view' | 'edit' | null
  const { user, isViewer, isAuditor } = useAuth();

  const [checklist,     setChecklist]     = useState(null);
  const [phases,        setPhases]        = useState([]);
  const [loadingPhases, setLoadingPhases] = useState(false);
  const [answers,       setAnswers]       = useState({});
  const [phaseIdx,      setPhaseIdx]      = useState(0);
  const [assessmentView, setAssessmentView] = useState('single'); // 'single' | 'list'
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [autoNext, setAutoNext] = useState(true);
  const [loadState,     setLoadState]     = useState('loading'); // 'loading'|'ok'|'error'

  const [saving,     setSaving]     = useState(false);
  const [saveStatus, setSaveStatus] = useState(''); // ''|'saving'|'saved'|'error'
  const [saveErrMsg, setSaveErrMsg] = useState(''); // shown in visible banner
  // UR-11: quick search / filter of requirements and evidence during an assessment
  const [hideIntro, setHideIntro] = useState(() => { try { return localStorage.getItem('icat.questions.intro.hidden') === '1'; } catch { return false; } });
  const dismissIntro = () => { setHideIntro(true); try { localStorage.setItem('icat.questions.intro.hidden', '1'); } catch { /* ignore */ } };
  const [qSearch, setQSearch] = useState('');
  const [qStatus, setQStatus] = useState('');      // '', unanswered, yes, partially, no, na
  const [qEvidence, setQEvidence] = useState('');  // '', with, without

  const [pdfBusy,   setPdfBusy]   = useState(false);
  const [allFiles,  setAllFiles]  = useState([]);
  // Phase 1 (ML)
  const [maturity, setMaturity] = useState(null);
  const [mlDefault, setMlDefault] = useState(null);
  const [mlDefaultSaving, setMlDefaultSaving] = useState(false);
  const [mlErr, setMlErr] = useState('');
  // Centralized backend compliance (single source of truth — same engine as
  // dashboard, summary exports and reports). Refreshed on load + every save.
  const [assessment, setAssessment] = useState(null);

  // Template modal
  const [templateModal,  setTemplateModal]  = useState(false);
  const [templateName,   setTemplateName]   = useState('');
  const [templateSaving, setTemplateSaving] = useState(false);
  const [templateMsg,    setTemplateMsg]    = useState('');

  // Excel answer import

  const autoSaveRef = useRef(null);
  const panelRef    = useRef(null);
  const answersRef  = useRef({});

  const refreshAssessment = useCallback(() => {
    api.get(`/checklists/${id}/assessment/`)
      .then(r => setAssessment(r.data))
      .catch(() => { /* compliance display keeps last known values */ });
  }, [id]);

  // Phase 1 (ML): fetch per-requirement maturity (only when the standard enables it).
  const refreshMaturity = useCallback(() => {
    api.get(`/checklists/${id}/maturity/`)
      .then(r => setMaturity(r.data))
      .catch(() => setMaturity(null));
  }, [id]);

  // Phase 1 (ML): live refresh when another tab/user writes ML or evidence.
  useEffect(() => {
    const onChanged = (e) => {
      const cid = e?.detail?.checklist_id;
      if (cid != null && String(cid) !== String(id)) return;
      refreshMaturity();
      refreshAssessment();
    };
    window.addEventListener('icat:audit-changed', onChanged);
    return () => window.removeEventListener('icat:audit-changed', onChanged);
  }, [id, refreshMaturity, refreshAssessment]);

  // Keep ref in sync with state
  useEffect(() => { answersRef.current = answers; }, [answers]);

  // ── Load checklist + phases ──────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    setLoadState('loading');
    setSaveErrMsg('');
    setPhaseIdx(0);

    api.get(`/checklists/${id}/`)
      .then(async res => {
        if (!alive) return;
        const cl = res.data;
        setChecklist(cl);
        setAnswers(cl.responses || {});
        setAllFiles(cl.files || []);
        setMlDefault(cl.ml_target_default ?? null);
        if (cl.features?.ml_enabled) {
          api.get(`/checklists/${id}/maturity/`).then(r => { if (alive) setMaturity(r.data); }).catch(() => {});
        } else {
          setMaturity(null);
        }

        if (cl.subtype_obj) {
          // Custom type — fetch phases from DB
          setLoadingPhases(true);
          try {
            const r = await api.get(`/subtypes/${cl.subtype_obj}/`);
            if (!alive) return;
            // Store the subtype object as a property on the phases array
            // so cards can inherit subtype-level data if needed
            // Retired questions stay visible only where this audit already has an answer.
            const hasAns = qid => ['_compliance', '_obs', '_text', '_radio'].some(sf => (cl.responses || {})[`${qid}${sf}`]);
            const phasesArr = (r.data.phases || []).map(ph => ({
              ...ph, questions: (ph.questions || []).filter(q => q.is_active !== false || hasAns(q.id)),
            }));
            phasesArr._subtypeData = r.data;   // {id, label, …}
            setPhases(phasesArr);
          } catch (err) {
            if (!alive) return;
            // Fallback to static for built-in types only
            setPhases(STATIC_PHASES);
          } finally {
            if (alive) setLoadingPhases(false);
          }
        } else {
          // No subtype linked — use static IEC 62443 phases
          setPhases(STATIC_PHASES);
        }

        if (alive) {
          setLoadState('ok');
          api.get(`/checklists/${id}/assessment/`)
            .then(r => { if (alive) setAssessment(r.data); })
            .catch(() => {});
        }
      })
      .catch(err => {
        if (!alive) return;
        const s = err?.response?.status;
        if (s === 404 || s === 403) navigate('/audits');
        else setLoadState('error');
      });

    return () => { alive = false; clearTimeout(autoSaveRef.current); };
  }, [id, navigate]);

  // ── Derived: is this editable? ────────────────────────────────────────────────
  // Use == not === to handle potential int/string mismatch on author id
  // eslint-disable-next-line eqeqeq
  const isOwner  = checklist && user && String(checklist.author) === String(user.id);
  // Read-only when any of these are true:
  //  - still loading
  //  - user has viewer role (always read-only)
  //  - auditor who doesn't own this checklist
  //  - URL mode is explicitly 'view'
  //
  // viewModeForced is ONLY true when ?mode=view is in the URL.
  // If no mode param: editing is allowed for permitted users.
  // If mode=edit: editing is explicitly enabled.
  const viewModeForced = urlMode === 'view';
  // Backend-computed effective access (checklist.my_access) takes precedence:
  // a non-owner holding an explicit admin edit grant on a shared audit must
  // stay editable even though the role defaults say read-only. Without this,
  // granted auditors/viewers saw a read-only page while the API would have
  // accepted their saves and uploads.
  const grantedEdit = checklist?.my_access === 'edit';
  const readOnly = loadState === 'loading' || loadingPhases
    || Boolean(checklist?.is_archived)          // archived audits are permanent read-only records
    || viewModeForced
    || (!isOwner && !grantedEdit
        && (isViewer || isAuditor || checklist?.my_access === 'view'));

  // ── Scoring ──────────────────────────────────────────────────────────────────

  const allQs = phases.flatMap(p => p.questions || []);

  // Map question id → its BR/RE requirement (keeps BR and RE clearly
  // distinguishable on every question card; empty for static fallbacks).
  const reqByQid = {};
  for (const p of phases) {
    for (const req of (p.requirements || [])) {
      for (const q of (req.questions || [])) {
        reqByQid[String(q.id)] = req;
      }
    }
  }

  // Checks if a question has been answered at all (any field has a value)
  const isAnswered = (q) => {
    const k  = String(q.id);
    const ft = Array.isArray(q.field_types) ? q.field_types : ['compliance','textarea'];
    if (ft.includes('compliance') && (answers[`${k}_compliance`] || answers[k])) return true;
    if (ft.includes('radio')      && answers[`${k}_radio`])                       return true;
    if (ft.includes('checkbox')   && (answers[`${k}_checkbox`] || []).length > 0) return true;
    if (ft.includes('text')       && answers[`${k}_text`]?.trim())                return true;
    if (ft.includes('textarea')   && answers[`${k}_obs`]?.trim())                 return true;
    if (ft.includes('file') && allFiles.some(f => String(f.question_key) === k ||
      (f.linked_question_keys || []).map(String).includes(k)))  return true;
    return false;
  };

  // Get the score for a single question based on the currently selected option
  const getQuestionScore = (q) => {
    const k   = String(q.id);
    const opts = q.options || [];
    // Check each selectable type in order of precedence
    const selectors = [
      () => { const v = answers[`${k}_compliance`] || answers[k]; return v ? opts.find(o => o._for === 'compliance' && o.value === v) : null; },
      () => { const v = answers[`${k}_radio`]; return v ? opts.find(o => o._for === 'radio' && o.value === v) : null; },
      () => {
        const selected = answers[`${k}_checkbox`] || [];
        if (!selected.length) return null;
        const cbOpts = opts.filter(o => o._for === 'checkbox' && selected.includes(o.value));
        if (!cbOpts.length) return null;
        return { score: cbOpts.reduce((s, o) => s + (o.score || 0), 0) };
      },
    ];

    for (const fn of selectors) {
      const found = fn();
      if (found) return found.score || 0;
    }
    return 0;
  };

  // Max possible score for a question (highest option score across all selectable types)
  const getMaxScore = (q) => {
    if (q.max_score > 0) return q.max_score;  // use stored value if set
    const scores = (q.options || []).map(o => o.score || 0);
    return scores.length > 0 ? Math.max(...scores) : 0;
  };

  // Phase-level score aggregation
  const phaseScores = phases.map(p => {
    const qs    = p.questions || [];
    const score = qs.reduce((s, q) => s + getQuestionScore(q), 0);
    const max   = qs.reduce((s, q) => s + getMaxScore(q), 0);
    return { phaseId: p.id, label: p.label, score, max, count: qs.length, answered: qs.filter(isAnswered).length };
  });

  const totalScore    = phaseScores.reduce((s, p) => s + p.score, 0);
  const totalMaxScore = phaseScores.reduce((s, p) => s + p.max, 0);
  const scorePct      = totalMaxScore > 0 ? Math.round((totalScore / totalMaxScore) * 100) : 0;

  // Legacy compliance counts (kept for the score bar display).
  // Uses the shared value mapping so backend-saved 'partially' and custom
  // option values count the same way the backend does.
  const counts = allQs.reduce((acc, q) => {
    const k = String(q.id);
    const v = complianceValue(answers[`${k}_compliance`] || answers[k] || '');
    if (v === 1.0)        acc.yes++;
    else if (v === 0.5)   acc.par++;
    else if (v === 0.0)   acc.no++;
    if (isAnswered(q))    acc.answered++;
    return acc;
  }, { yes: 0, par: 0, no: 0, answered: 0 });

  // Navigator chip status for one question (colour-coded like the answer edge on its card).
  const navStatus = q => {
    const v = String(answers[`${q.id}_compliance`] || answers[q.id] || '');
    if (v === 'yes') return 'yes';
    if (v === 'partial' || v === 'partially') return 'par';
    if (v === 'no') return 'no';
    if (v === 'na') return 'na';
    return isAnswered(q) ? 'done' : 'todo';
  };
  const NAV_CHIP = {
    yes:  'bg-emerald-500 border-emerald-600 text-white',
    par:  'bg-amber-400 border-amber-500 text-amber-950',
    no:   'bg-red-500 border-red-600 text-white',
    na:   'bg-blue-400 border-blue-500 text-white',
    done: 'bg-slate-500 border-slate-600 text-white',
    todo: 'bg-white border-slate-300 text-slate-500 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-400',
  };
  const jumpToQuestion = qid => {
    const qs = currentPhase?.questions || [];
    const idx = qs.findIndex(q => String(q.id) === String(qid));
    if (idx >= 0) setActiveQuestionIndex(idx);
    if (assessmentView === 'list') document.getElementById(`q-${qid}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const createFindingFromQuestion = q => { const req = reqByQid[String(q.id)]; navigate(`/audits/${id}/findings`, { state: { source: 'checklist-question', checklistId: id, questionId: q.id, questionRef: q.ref || '', questionTitle: q.title || '', questionText: q.text || '', phaseLabel: currentPhase?.label || '', requirementId: req?.id || req?.requirement_id || null, requirementLabel: req?.label || '' } }); };

  const totalQ  = allQs.length;
  const pct     = totalQ ? Math.round((counts.answered / totalQ) * 100) : 0;
  const hasScoring = totalMaxScore > 0;

  // Backend compliance display (authoritative): weighted partial credit ÷
  // applicable weight (Yes=1, Partial=0.5, No/Unanswered=0, N/A excluded).
  const beTotals = assessment?.totals;
  const beAchieved = beTotals ? (beTotals.achieved || 0) : 0;
  const bePossible = beTotals ? (beTotals.possible || 0) : 0;
  const beCompliance = beTotals ? beTotals.compliance_pct : null;

  // ── Snapshot builder shared by auto-save and manual save ────────────────────
  // The score snapshot lets ViewAudits / Summary show the score without recompute.
  // The compliance snapshot mirrors the backend formula (weighted partial
  // credit; unanswered counts as 0, N/A excluded) so list views can show
  // compliance without stale per-row recomputation.
  const buildSnapshots = useCallback(() => {
    const score_snapshot = totalMaxScore > 0
      ? { score: totalScore, maxScore: totalMaxScore, pct: scorePct }
      : null;
    let snapAchieved = 0, snapPossible = 0;
    for (const q of allQs) {
      const w = Number.isFinite(q.weightage) ? q.weightage : 1.0;
      const v = complianceValue(answers[`${q.id}_compliance`] || answers[q.id] || '');
      if (v === null) continue; // N/A excluded entirely
      snapPossible += w;
      if (v !== undefined) snapAchieved += w * v; // unanswered adds 0
    }
    snapAchieved = Math.round(snapAchieved * 100) / 100;
    snapPossible = Math.round(snapPossible * 100) / 100;
    const compliance_snapshot = snapPossible > 0
      ? { compliance_pct: Math.round((snapAchieved / snapPossible) * 1000) / 10,
          fulfilled: snapAchieved, applicable: snapPossible }
      : null;
    return { score_snapshot, compliance_snapshot };
  }, [totalScore, totalMaxScore, scorePct, allQs, answers]);

  // ── Answer setter + auto-save ────────────────────────────────────────────────
  const setAns = useCallback((key, val) => {
    if (readOnly) return;
    setAnswers(prev => {
      const next = { ...prev, [key]: val };
      answersRef.current = next;
      return next;
    });
    clearTimeout(autoSaveRef.current);
    setSaveStatus('saving');
    setSaveErrMsg('');
    autoSaveRef.current = setTimeout(async () => {
      if (findNaMissing(answersRef.current).length) {   // hold the save until N/A has a reason
        setSaveStatus('error'); setSaveErrMsg(NA_MSG); return;
      }
      try {
        const snaps = buildSnapshots();
        await api.patch(`/checklists/${id}/`, {
          responses: {
            ...answersRef.current,
            _score_snapshot: snaps.score_snapshot,
            _compliance_snapshot: snaps.compliance_snapshot,
          },
          _note: 'Auto-save',
        });
        setSaveStatus('saved');
        refreshAssessment();
      } catch (err) {
        setSaveStatus('error');
        setSaveErrMsg(apiErrMsg(err));
      }
    }, 2000);
  }, [id, readOnly, buildSnapshots, refreshAssessment]);

  // ── Manual save ── shows full error message on failure ───────────────────────
  const doSave = useCallback(async (markComplete = false) => {
    clearTimeout(autoSaveRef.current);
    if (findNaMissing(answersRef.current).length) {
      setSaveStatus('error'); setSaveErrMsg(NA_MSG); return;
    }
    setSaving(true);
    setSaveStatus('saving');
    setSaveErrMsg('');
    try {
      const snaps = buildSnapshots();
      await api.patch(`/checklists/${id}/`, {
        responses:   {
          ...answersRef.current,
          _score_snapshot: snaps.score_snapshot,
          _compliance_snapshot: snaps.compliance_snapshot,
        },
        is_complete: markComplete,
        _note:       markComplete ? 'Submitted' : 'Saved',
      });
      setSaveStatus('saved');
      refreshAssessment();
      if (markComplete) navigate('/audits');
    } catch (err) {
      setSaveStatus('error');
      setSaveErrMsg(apiErrMsg(err));
    } finally {
      setSaving(false);
    }
  }, [id, navigate, buildSnapshots, refreshAssessment]);

  // ── navigation ─────────────────────────────────────────────────────────
  const phaseAnswered = p => (p.questions||[]).some(q => isAnswered(q));

  const goToPhase = idx => {
    setPhaseIdx(Math.max(0, Math.min(phases.length - 1, idx)));
    setActiveQuestionIndex(0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    panelRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  // ?focus=<questionId> (e.g. from Dashboard "Continue Audit") jumps to the
  // phase containing that question and scrolls it into view.
  const focusQ = searchParams.get('focus');
  useEffect(() => {
    if (!focusQ || phases.length === 0) return;
    const idx = phases.findIndex(p => (p.questions || []).some(q => String(q.id) === String(focusQ)));
    if (idx < 0) return;
    setPhaseIdx(idx);
    const t = setTimeout(() => {
      document.getElementById(`q-${focusQ}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusQ, phases.length]);

  // ── File helpers ─────────────────────────────────────────────────────────────
  // Evidence feeds the ML gate, so refresh maturity + assessment on every change.
  const handleFileAdded   = f   => { setAllFiles(prev => [...prev, f]); refreshMaturity(); refreshAssessment(); };
  const handleFileUpdated = f   => { setAllFiles(prev => prev.map(x => (x.id === f.id ? f : x))); refreshMaturity(); refreshAssessment(); };
  const handleFileRemoved = fid => { setAllFiles(prev => prev.filter(f => f.id !== fid)); refreshMaturity(); refreshAssessment(); };

  // ── PDF ──────────────────────────────────────────────────────────────────────
  const handlePDF = async () => {
    setPdfBusy(true);
    try { await generatePDF(checklist, phases, answers); }
    catch (e) { setSaveErrMsg('PDF generation failed: ' + e.message); }
    finally   { setPdfBusy(false); }
  };

  // ── Save as template ─────────────────────────────────────────────────────────
  const handleSaveAsTemplate = async () => {
    const name = templateName.trim();
    if (!name) { setTemplateMsg('Please enter a template name.'); return; }
    setTemplateSaving(true); setTemplateMsg('');
    try {
      await api.post('/checklists/', {
        title:          name,
        client:         checklist.client,
        date:           new Date().toISOString().split('T')[0],
        remarks:        checklist.remarks || '',
        checklist_type: checklist.checklist_type || '',
        subtype:        checklist.subtype || '',
        subtype_obj:    checklist.subtype_obj || null,
        responses:      {},
        is_complete:    false,
      });
      setTemplateMsg('✓ Template saved! It now appears in your checklists list.');
      setTemplateName('');
      setTimeout(() => { setTemplateModal(false); setTemplateMsg(''); }, 2400);
    } catch (err) {
      setTemplateMsg('Failed: ' + apiErrMsg(err));
    } finally {
      setTemplateSaving(false);
    }
  };

  const currentPhase = phases[phaseIdx];

  // Keyboard navigation is question-only (never changes SPE/phase). Ignore typing contexts.
  useEffect(() => {
    if (assessmentView !== 'single' || !currentPhase) return;
    const onKeyDown = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      const tag = target?.tagName?.toLowerCase();
      if (target?.isContentEditable || ['input', 'textarea', 'select'].includes(tag)) return;
      const questions = (currentPhase.questions || []).filter(q => {
        if (qSearch.trim()) {
          const needle = qSearch.trim().toLowerCase();
          const hay = [q.ref, q.title, q.text, reqByQid[String(q.id)]?.label, reqByQid[String(q.id)]?.title].join(' ').toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        const comp = answers[`${q.id}_compliance`] || answers[q.id] || '';
        if (qStatus === 'unanswered' && comp) return false;
        if (qStatus && qStatus !== 'unanswered' && comp !== qStatus) return false;
        const n = (allFiles || []).filter(f => f.is_current !== false &&
          (String(f.question_key) === String(q.id) || (f.linked_question_keys || []).map(String).includes(String(q.id)))).length;
        if (qEvidence === 'with' && n === 0) return false;
        if (qEvidence === 'without' && n > 0) return false;
        return true;
      });
      if (!questions.length) return;
      const currentIndex = Math.min(activeQuestionIndex, questions.length - 1);
      if (event.key === 'ArrowLeft' && currentIndex > 0) {
        event.preventDefault();
        setActiveQuestionIndex(currentIndex - 1);
      } else if (event.key === 'ArrowRight' && currentIndex < questions.length - 1) {
        event.preventDefault();
        setActiveQuestionIndex(currentIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [assessmentView, currentPhase, activeQuestionIndex, qSearch, qStatus, qEvidence, answers, allFiles, reqByQid]);

  // ─────────────────────────────────────────────────────────────────────────────
  //  Loading / error screens
  // ─────────────────────────────────────────────────────────────────────────────
  if (loadState === 'loading') return (
    <div className="page">
      <Navbar title="Checklist" />
      <div className="flex-1 flex flex-col items-center justify-center gap-4 px-8 py-[60px] text-gray-600 text-[15px] dark:text-gray-300">
        <div className="spinner w-8 h-8 border-[3px]" />
        <p>Loading checklist…</p>
      </div>
    </div>
  );

  if (loadState === 'error') return (
    <div className="page">
      <Navbar title="Checklist" />
      <div className="flex-1 flex flex-col items-center justify-center gap-4 px-8 py-[60px] text-gray-600 text-[15px] dark:text-gray-300">
        <svg width="36" height="36" viewBox="0 0 36 36" fill="none" className="text-red-600 dark:text-red-400">
          <circle cx="18" cy="18" r="16" stroke="currentColor" strokeWidth="2"/>
          <path d="M18 11v8M18 22v2" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
        </svg>
        <p className="text-red-600 text-base font-semibold dark:text-red-400">Failed to load checklist.</p>
        <button className="btn-secondary" onClick={() => navigate('/audits')}>
          ← Back to Checklists
        </button>
      </div>
    </div>
  );



  // ─────────────────────────────────────────────────────────────────────────────
  //  Main render
  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <div className="page q-root">
      <Navbar title={checklist?.title || 'Checklist'} />

      {/* Fixed to exactly one viewport below the 64px navbar. Must NOT be flex-1: that lets
          the box grow to the full question list, so the window scrolls and the left
          navigator scrolls away. Only the question pane (panelRef) should scroll. */}
      <div className="flex flex-col flex-none min-h-0 overflow-hidden h-[calc(100dvh-64px)]">

        {/* ── Score / action bar ── */}
        <div className="flex-shrink-0 bg-white border-b border-slate-200 px-6 py-3 flex items-center gap-4 flex-wrap shadow-[0_1px_3px_rgba(15,23,42,0.06)] z-10 dark:bg-slate-900 dark:border-slate-700/80 dark:shadow-none">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            {SHOW_SCORES && (
            <div className="flex items-baseline gap-1.5" title={beTotals ? `Scores ${beAchieved} of ${bePossible} points (Yes=1, Partial=0.5, No/Unanswered=0; N/A excluded)` : 'Compliance not computed yet'}>
              <span className="font-mono text-2xl font-bold leading-none text-emerald-600 dark:text-emerald-400">
                {beCompliance == null ? '—' : `${beCompliance}%`}
              </span>
              <span className="text-[11px] text-gray-400 tracking-wide whitespace-nowrap dark:text-gray-500">Compliance{beTotals ? ` (${beAchieved}/${bePossible})` : ''}</span>
            </div>
            )}
            {SHOW_SCORES && hasScoring ? (
              <>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-bold leading-none text-gray-900 dark:text-gray-100">
                    {totalScore}<span className="text-base font-medium text-gray-400 dark:text-gray-500">/{totalMaxScore}</span>
                  </span>
                  <span className="text-[11px] text-gray-400 tracking-wide whitespace-nowrap dark:text-gray-500">Score</span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-bold leading-none text-blue-600 dark:text-blue-400">{scorePct}%</span>
                  <span className="text-[11px] text-gray-400 tracking-wide whitespace-nowrap dark:text-gray-500">Score %</span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-bold leading-none text-gray-900 dark:text-gray-100">{counts.answered}/{totalQ}</span>
                  <span className="text-[11px] text-gray-400 tracking-wide whitespace-nowrap dark:text-gray-500">Answered</span>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 border-l-[3px] border-l-emerald-500 bg-slate-50 pl-3 pr-4 py-1.5 dark:border-slate-700 dark:border-l-emerald-400 dark:bg-slate-800/60">
                  <span className="text-xl font-bold tabular-nums leading-none text-emerald-700 dark:text-emerald-400">{counts.yes}</span>
                  <span className="text-[11px] font-semibold uppercase tracking-[.08em] text-slate-500 whitespace-nowrap dark:text-slate-400">Yes</span>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 border-l-[3px] border-l-amber-500 bg-slate-50 pl-3 pr-4 py-1.5 dark:border-slate-700 dark:border-l-amber-400 dark:bg-slate-800/60">
                  <span className="text-xl font-bold tabular-nums leading-none text-amber-700 dark:text-amber-400">{counts.par}</span>
                  <span className="text-[11px] font-semibold uppercase tracking-[.08em] text-slate-500 whitespace-nowrap dark:text-slate-400">Partial</span>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 border-l-[3px] border-l-red-500 bg-slate-50 pl-3 pr-4 py-1.5 dark:border-slate-700 dark:border-l-red-400 dark:bg-slate-800/60">
                  <span className="text-xl font-bold tabular-nums leading-none text-red-700 dark:text-red-400">{counts.no}</span>
                  <span className="text-[11px] font-semibold uppercase tracking-[.08em] text-slate-500 whitespace-nowrap dark:text-slate-400">No</span>
                </div>
              </>
            )}
            <div className="flex-1 flex flex-col items-start gap-1.5 min-w-[160px] max-w-md ml-2">
              <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden dark:bg-slate-700">
                <div className="h-full bg-blue-600 dark:bg-blue-500 rounded-full transition-[width] duration-500 ease-out" style={{width:`${pct}%`}} />
              </div>
              <span className="text-xs font-medium text-slate-600 tabular-nums whitespace-nowrap dark:text-slate-300">{pct}% answered <span className="text-slate-400 dark:text-slate-500">({counts.answered}/{totalQ})</span></span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-shrink-0">
            <span className={`text-xs font-medium whitespace-nowrap min-w-[90px] text-right ${
              saveStatus==='saving' ? 'text-amber-600 dark:text-amber-400' : saveStatus==='saved' ? 'text-emerald-600 dark:text-emerald-400' : saveStatus==='error' ? 'text-red-600 dark:text-red-400' : ''
            }`}>
              {saveStatus==='saving'?'● Saving…':saveStatus==='saved'?'✓ Saved':saveStatus==='error'?'✕ Save failed':''}
            </span>

            <button className="btn-secondary text-[13px] font-semibold py-1.5 px-3.5 inline-flex items-center gap-1.5 whitespace-nowrap"
              onClick={() => navigate(`/audits/${id}/findings`)} title="Findings & remediation">
              Findings
            </button>

            <button className="btn-secondary text-[13px] font-semibold py-1.5 px-3.5 inline-flex items-center gap-1.5 whitespace-nowrap" onClick={handlePDF}
              disabled={pdfBusy || phases.length === 0}>
              {pdfBusy ? 'Generating…' : (
                <><svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path d="M6.5 1v8M4 6.5l2.5 2.5 2.5-2.5M1.5 10.5h10"
                    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg> PDF</>
              )}
            </button>

            {!readOnly && (
              <button className="btn-secondary text-[13px] font-semibold py-1.5 px-3.5 inline-flex items-center gap-1.5 whitespace-nowrap"
                onClick={() => { setTemplateName(checklist.title + ' (copy)'); setTemplateModal(true); }}>
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <rect x="2" y="2" width="7" height="9" rx="1" stroke="currentColor" strokeWidth="1.4"/>
                  <path d="M5 2V1h5l1 1v9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                Save as Template
              </button>
            )}

            {readOnly ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[.08em] uppercase text-slate-600 bg-slate-100 border border-slate-300 rounded-md px-3 py-1.5 dark:text-slate-300 dark:bg-slate-800 dark:border-slate-600">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <rect x="2" y="5" width="8" height="6" rx="1" stroke="currentColor" strokeWidth="1.2"/>
                  <path d="M4 5V3.5a2 2 0 014 0V5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
                </svg>
                Read-only
              </span>
            ) : (
              <button
                className={`text-[13px] font-semibold py-1.5 px-3.5 whitespace-nowrap ${saveStatus==='saved' ? 'btn-secondary' : 'btn-primary'}`}
                onClick={() => doSave(false)}
                disabled={saving}
              >
                {saving ? 'Saving…' : saveStatus==='saved' ? '✓ Saved' : 'Save Draft'}
              </button>
            )}
          </div>
        </div>

        {/* ── View-mode banner with Switch to Edit button ── */}
        {viewModeForced && !isViewer && isOwner && loadState === 'ok' && (
          <div className="flex-shrink-0 flex items-center gap-2.5 bg-blue-50/70 border-b border-blue-100 px-6 py-2.5 text-sm text-slate-700 dark:bg-blue-500/10 dark:border-blue-500/20 dark:text-slate-300">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-blue-600 flex-shrink-0 dark:text-blue-400">
              <ellipse cx="7" cy="7" rx="6" ry="4" stroke="currentColor" strokeWidth="1.3"/>
              <circle cx="7" cy="7" r="1.8" fill="currentColor"/>
            </svg>
            <span className="flex-1">Viewing in <strong className="text-gray-900 dark:text-gray-100">read-only</strong> mode.</span>
            {!isViewer && (
              <button className="btn-primary text-[13px] py-1.5 px-3.5 inline-flex items-center gap-1.5"
                onClick={() => navigate(`/questions/${id}?mode=edit`)}>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M8.5 1.5l2 2-6 6H2.5v-2l6-6z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
                </svg>
                Edit this Audit
              </button>
            )}
          </div>
        )}

        {/* ── Visible error banner (shown when save/submit fails) ── */}
        {!checklist?.is_archived && !hideIntro && (
          <div className="mx-auto w-[calc(100%-2rem)] max-w-[1500px] mt-4 flex-shrink-0 rounded-lg bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-900 dark:bg-blue-500/10 dark:border-blue-500/25 dark:text-blue-200" data-testid="questions-intro" role="region" aria-label="How to use this page">
            <div className="flex items-start gap-3">
              <p className="flex-1 leading-relaxed"><strong>How this page works:</strong> answer each requirement (Yes / Partially / No / N/A), attach evidence,
                then — where shown — set its <strong>Maturity Level</strong>. Answers save automatically. Use the search box to find a requirement or file.
                <a href="/guide#steps" className="ml-1 underline">Open the Audit Guide</a></p>
              <button type="button" onClick={dismissIntro} className="text-xs underline shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded">Got it</button>
            </div>
          </div>
        )}
        {checklist?.is_archived && (
          <div className="mx-auto w-[calc(100%-2rem)] max-w-[1500px] mt-4 flex-shrink-0 rounded-lg bg-amber-50 border border-amber-300 px-4 py-3 text-sm font-medium text-amber-800 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-300" data-testid="archived-banner">
            This audit is archived — a read-only historical record. It cannot be edited or deleted.
          </div>
        )}
        {saveErrMsg && (
          <div className="flex-shrink-0 flex items-center gap-2.5 bg-red-50 border border-red-300 border-l-4 border-l-red-600 px-[18px] py-3 text-sm font-medium text-gray-900 dark:bg-red-400/10 dark:border-red-400 dark:border-l-red-400 dark:text-gray-100">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="text-red-600 flex-shrink-0 dark:text-red-400">
              <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M8 5v4M8 10.5v.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
            <span className="flex-1 leading-relaxed"><strong className="text-red-600 dark:text-red-400">Save failed:</strong> {saveErrMsg}</span>
            <button className="bg-red-600 text-white border-none rounded font-semibold text-[13px] py-1.5 px-3 cursor-pointer whitespace-nowrap transition-opacity hover:opacity-85 dark:bg-red-400 dark:text-gray-900" onClick={() => { setSaveErrMsg(''); doSave(false); }}>
              Retry
            </button>
            <button className="bg-transparent border-none text-gray-400 text-lg cursor-pointer px-1 leading-none transition-colors hover:text-gray-900 dark:text-gray-500 dark:hover:text-gray-100" onClick={() => setSaveErrMsg('')}>×</button>
          </div>
        )}

        {/* ── Read-only notice ── */}
        {readOnly && loadState === 'ok' && !loadingPhases && (
          <div className="flex-shrink-0 flex items-center gap-2 bg-slate-50 border-b border-slate-200 border-l-[3px] border-l-blue-600 px-6 py-2.5 text-[13px] font-medium text-slate-700 dark:bg-slate-800/70 dark:border-slate-700 dark:border-l-blue-500 dark:text-slate-300">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-blue-600 flex-shrink-0 dark:text-blue-400">
              <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.3"/>
              <path d="M7 6v4M7 4.5v.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
            {isViewer
              ? 'You have Viewer access — this checklist is read-only.'
              : 'You can only edit checklists you created.'}
          </div>
        )}

        {/* ── Loading phases indicator (custom types) ── */}
        {loadingPhases && (
          <div className="flex-shrink-0 flex items-center gap-2.5 bg-white border-b border-gray-200 px-6 py-2.5 text-sm text-gray-400 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-500">
            <div className="spinner w-3.5 h-3.5 border-2" />
            Loading questionnaire phases…
          </div>
        )}

        <div className="flex flex-1 min-h-0">

        {/* ── Left navigator (wide screens): sections + question map ── */}
        {!loadingPhases && phases.length > 0 && (
          <aside aria-label="Audit navigator" data-testid="audit-navigator"
            className="hidden lg:flex flex-col w-72 xl:w-80 flex-shrink-0 overflow-y-auto border-r border-slate-200 bg-white dark:bg-slate-900 dark:border-slate-700/80">
            <div className="px-5 pt-5 pb-4 border-b border-slate-200 dark:border-slate-700/80">
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[.08em] text-slate-500 dark:text-slate-400">Overall progress</span>
                <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{pct}%</span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-slate-200 overflow-hidden dark:bg-slate-700">
                <div className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">{counts.answered} of {totalQ} questions answered</div>
            </div>

            {currentPhase && (currentPhase.questions || []).length > 0 && (
              <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-700/80" data-testid="question-map">
                <div className="pb-2 text-[11px] font-semibold uppercase tracking-[.08em] text-slate-500 dark:text-slate-400">Questions in this section</div>
                <div className="flex flex-wrap gap-1.5">
                  {(currentPhase.questions || []).map((q, qi) => {
                    const st = navStatus(q);
                    return (
                      <button key={q.id} type="button" onClick={() => jumpToQuestion(q.id)}
                        title={`${q.ref ? q.ref + ' · ' : ''}${q.title || ''}`}
                        className={`h-7 min-w-[28px] px-1.5 rounded-md border text-[11px] font-semibold tabular-nums transition-transform hover:-translate-y-px ${NAV_CHIP[st]}`}>
                        {qi + 1}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {[['yes','Yes'],['par','Partial'],['no','No'],['na','N/A'],['done','Answered'],['todo','Unanswered']].map(([k, l]) => (
                    <span key={k} className="inline-flex items-center gap-1.5">
                      <span className={`inline-block h-2.5 w-2.5 rounded-sm border ${NAV_CHIP[k]}`} />{l}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <nav className="px-3 py-3" aria-label="Sections">
              <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[.08em] text-slate-500 dark:text-slate-400">Sections</div>
              <ul className="flex flex-col gap-1">
                {phases.map((p, i) => {
                  const ps = phaseScores[i] || { answered: 0, count: 0 };
                  const done = ps.count > 0 && ps.answered === ps.count;
                  const ppct = ps.count ? Math.round((ps.answered / ps.count) * 100) : 0;
                  const active = phaseIdx === i;
                  return (
                    <li key={p.id ?? i}>
                      <button type="button" onClick={() => goToPhase(i)} aria-current={active ? 'true' : undefined}
                        className={`w-full text-left flex items-start gap-3 rounded-lg px-3 py-2.5 border transition-colors ${
                          active ? 'bg-blue-50 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/30'
                                 : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}>
                        <span className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-[11px] font-bold tabular-nums ${
                          done ? 'bg-emerald-600 text-white' : active ? 'bg-blue-700 text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}`}>
                          {done ? '✓' : String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block text-[13px] leading-snug ${active ? 'font-semibold text-slate-900 dark:text-slate-100' : 'font-medium text-slate-700 dark:text-slate-300'}`}>{p.label}</span>
                          <span className="mt-1.5 flex items-center gap-2">
                            <span className="h-1 flex-1 rounded-full bg-slate-200 overflow-hidden dark:bg-slate-700">
                              <span className={`block h-full rounded-full ${done ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${ppct}%` }} />
                            </span>
                            <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{ps.answered}/{ps.count}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </aside>
        )}

        <div className="flex flex-col flex-1 min-w-0 min-h-0">

        {/* ── Questions panel ── */}
        <div ref={panelRef} data-testid="questions-panel" className="flex-1 min-h-0 flex flex-col overflow-hidden px-3 sm:px-5 xl:px-8 pt-3 pb-4">

          {/* Empty — no phases */}
          {!loadingPhases && phases.length === 0 && (
            <div className="flex flex-col items-center gap-3.5 py-16 px-8 text-center max-w-[480px] mx-auto">
              <div className="text-[44px] opacity-25 leading-none">☐</div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">No questions in this checklist yet</h3>
              <p className="text-[15px] text-gray-600 leading-relaxed dark:text-gray-300">
                {checklist?.subtype_obj
                  ? 'This checklist type has no questions yet. Open Type Builder to add phases and questions.'
                  : 'No checklist type was linked. Go back and select a type.'}
              </p>
              <div className="flex gap-2.5 flex-wrap justify-center">
                <button className="btn-secondary" onClick={() => navigate('/audits')}>
                  ← Checklists
                </button>
                {checklist?.subtype_obj && (
                  <button className="btn-primary" onClick={() => navigate('/type-builder')}>
                    Open Type Builder →
                  </button>
                )}
              </div>
            </div>
          )}

          {/* with no questions */}
          {!loadingPhases && phases.length > 0 && currentPhase && (currentPhase.questions||[]).length === 0 && (
            <div className="max-w-[1500px] mx-auto animate-fade-up" key={phaseIdx}>
              <div className="flex items-center gap-2.5 mb-3 pb-2 border-b border-slate-300 dark:border-slate-700">
                <span className="text-[11px] font-bold tabular-nums tracking-[.1em] text-white bg-blue-700 px-2.5 py-1 rounded-md whitespace-nowrap dark:bg-blue-600">{String(phaseIdx+1).padStart(2,'0')}</span>
                <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">{currentPhase.label}</h2>
              </div>
              <div className="flex flex-col items-center gap-3.5 py-8 px-6 text-center bg-gray-50 border border-dashed border-gray-300 rounded-xl mb-6 dark:bg-gray-800 dark:border-gray-700">
                <p className="text-[15px] text-gray-600 leading-relaxed dark:text-gray-300">No questions in this phase yet.</p>
                <button className="btn-secondary" onClick={() => navigate('/type-builder')}>
                  Add questions in Type Builder →
                </button>
              </div>
              {!readOnly && phaseIdx === phases.length - 1 && (
                <div className="flex justify-end pt-3 mt-2 border-t border-slate-300 dark:border-slate-700 flex-shrink-0">
                  <button className="btn-primary" onClick={() => doSave(true)} disabled={saving}>
                    {saving ? 'Submitting…' : 'Submit Audit ›'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Normal phase with questions */}
          {!loadingPhases && phases.length > 0 && currentPhase && (currentPhase.questions||[]).length > 0 && (
            <div className="max-w-[1500px] mx-auto qs-phase-content flex flex-col flex-1 min-h-0 w-full" key={phaseIdx}>
              <div className={assessmentView === 'single' ? "qs-phase-sticky qs-single-sticky-group" : "qs-phase-sticky"}>
              <div className="flex items-center gap-2.5 mb-3 pb-2 border-b border-slate-300 dark:border-slate-700">
                <span className="text-[11px] font-bold tabular-nums tracking-[.1em] text-white bg-blue-700 px-2.5 py-1 rounded-md whitespace-nowrap dark:bg-blue-600">{String(phaseIdx+1).padStart(2,'0')}</span>
                <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">{currentPhase.label}</h2>
                {(() => {
                  const ps = phaseScores.find(p => p.phaseId === currentPhase.id);
                  if (!SHOW_SCORES || !ps || ps.max === 0) return null;
                  const ppct = Math.round((ps.score/ps.max)*100);
                  return (
                    <div className="ml-auto flex items-baseline gap-1.5">
                      <span className="font-mono text-lg font-bold text-gray-900 dark:text-gray-100">{ps.score}/{ps.max}</span>
                      <span className="font-mono text-xs text-gray-400 dark:text-gray-500">({ppct}%)</span>
                      <span className="text-[11px] text-gray-400 tracking-wide dark:text-gray-500">phase score</span>
                    </div>
                  );
                })()}
                <div className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 shadow-sm dark:bg-slate-900 dark:border-slate-700/80" data-testid="assessment-view-toggle">
                  <button type="button" onClick={() => setAssessmentView('single')} aria-pressed={assessmentView === 'single'} className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all ${assessmentView === 'single' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><span aria-hidden="true">▣</span> Single</button>
                  <button type="button" onClick={() => setAssessmentView('list')} aria-pressed={assessmentView === 'list'} className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all ${assessmentView === 'list' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><span aria-hidden="true">☷</span> List</button>
                </div>
              </div>

              {/* Phase 2 (SL): zone banner — this checklist assesses one zone/conduit */}
              {(checklist?.zone_name || checklist?.zone) && (
                <div className="flex items-center gap-2 px-4 py-2.5 mb-4 rounded-lg bg-teal-50 border border-teal-200 text-[13px] text-teal-900 dark:bg-teal-500/5 dark:border-teal-500/15 dark:text-teal-300">
                  <span className="font-mono text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded bg-teal-600 text-white flex-shrink-0">
                    {checklist.zone_kind || 'zone'}
                  </span>
                  <span className="font-semibold truncate">{checklist.zone_name || `Zone #${checklist.zone}`}</span>
                  <span className="text-teal-700/70 dark:text-teal-400/70 whitespace-nowrap">
                    SL assessed per FR1–FR7 — see Audit Summary
                  </span>
                </div>
              )}

              {/* Shared section attachment bar stays in the fixed header.
                  Single View opens it; List View keeps it compact/collapsed. */}
              {(assessmentView === 'single' || assessmentView === 'list') && (
                <PhaseUploadSection
                  phase={currentPhase}
                  checklistId={id}
                  allFiles={allFiles}
                  readOnly={readOnly}
                  onFileAdded={handleFileAdded}
                  onFileRemoved={handleFileRemoved}
                  defaultExpanded={assessmentView === 'single'}
                />
              )}
              </div>

              <div className="qs-list-question-scroll flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1">
                {(() => {
                  // Maturity assessor sets are rendered by STABLE ids: each requirement's assessor set is placed
                  // directly after the last (visible) question that belongs to that requirement (req.questions).
                  const mlOn = Boolean(checklist?.features?.ml_enabled);
                  const matById = {};
                  for (const r of (maturity?.requirements || [])) matById[String(r.requirement_id)] = r;
                  const keep = q => {
                  if (qSearch.trim()) {
                    const needle = qSearch.trim().toLowerCase();
                    const hay = [q.ref, q.title, q.text, reqByQid[String(q.id)]?.label, reqByQid[String(q.id)]?.title,
                      ...(allFiles || []).filter(f => String(f.question_key) === String(q.id) || (f.linked_question_keys || []).map(String).includes(String(q.id)))
                        .map(f => `${f.original_name} ${f.title || ''} ${f.description || ''}`)].join(' ').toLowerCase();
                    if (!hay.includes(needle)) return false;
                  }
                  const comp = answers[`${q.id}_compliance`] || answers[q.id] || '';
                  if (qStatus === 'unanswered' && comp) return false;
                  if (qStatus && qStatus !== 'unanswered' && comp !== qStatus) return false;
                  const n = (allFiles || []).filter(f => f.is_current !== false &&
                    (String(f.question_key) === String(q.id) || (f.linked_question_keys || []).map(String).includes(String(q.id)))).length;
                  if (qEvidence === 'with' && n === 0) return false;
                  if (qEvidence === 'without' && n > 0) return false;
                  return true;
                  };
                  const filteredQuestions = (currentPhase.questions || []).filter(keep);
                  const visible = assessmentView === 'single'
                    ? (filteredQuestions.length ? [filteredQuestions[Math.min(activeQuestionIndex, filteredQuestions.length - 1)]] : [])
                    : filteredQuestions;
                  const out = [];
                  placeAssessorSets(visible, reqByQid, mlOn).forEach(item => {
                    if (item.type === 'question') {
                      const q = item.question;
                      out.push(
                        <QuestionCard key={q.id} q={q}
                          phase={currentPhase}
                          subtype={phases._subtypeData}
                          requirement={reqByQid[String(q.id)]}
                          answers={answers} setAns={(key, val) => { setAns(key, val); if (assessmentView === 'single' && autoNext && !readOnly && (key.endsWith('_compliance') || key.endsWith('_radio'))) { const sourceQs = filteredQuestions; const currentQ = sourceQs.findIndex(x => String(x.id) === String(q.id)); if (currentQ >= 0 && currentQ < sourceQs.length - 1) setActiveQuestionIndex(currentQ + 1); } }}
                          onCreateFinding={createFindingFromQuestion}
                          readOnly={readOnly} checklistId={id}
                          evidenceEnabled={checklist?.features?.evidence_upload !== false}
                          allFiles={allFiles}
                          allQuestions={allQs}
                          onFileAdded={handleFileAdded}
                          onFileUpdated={handleFileUpdated}
                          onFileRemoved={handleFileRemoved}
                          questionScore={SHOW_SCORES ? getQuestionScore(q) : 0}
                          questionMaxScore={SHOW_SCORES ? getMaxScore(q) : 0}
                        />
                      );
                    } else {
                      const r = item.requirement; const n = item.questionCount;
                      out.push(
                        <section key={`ml-${r.id}`} data-testid="assessor-set" data-requirement-id={r.id}
                          aria-label={`Maturity assessment for ${r.label || r.code}`}
                          className="-mt-2 ml-2 sm:ml-6 pl-3 sm:pl-4 border-l-4 border-violet-300 dark:border-violet-500/40 flex flex-col gap-1.5">
                          <p className="text-[12px] text-violet-800 dark:text-violet-300">
                            <strong>Maturity assessment</strong> for {r.label || r.code} — based on {n > 1 ? `the ${n} questions above` : 'the question above'}.
                            Choose the level your evidence supports.
                          </p>
                          <MaturityControl checklistId={id} requirement={r}
                            record={matById[String(r.id)] || { ml_achieved: null, ml_target: null, not_applicable: false, kinds_present: [], suggested_ml: null, gate_missing: [] }}
                            defaultTarget={maturity?.default_target ?? mlDefault}
                            readOnly={readOnly}
                            onSaved={() => { refreshMaturity(); refreshAssessment(); }} />
                        </section>
                      );
                    }
                  });
                  return out;
                })()}

              {assessmentView === 'list' && (
                <div className="qs-list-phase-navigation flex items-center justify-between gap-3 border-t border-slate-200 pt-3 mt-3 dark:border-slate-700" data-testid="list-phase-navigation">
                  <button type="button" className="btn-secondary" onClick={() => { setPhaseIdx(Math.max(0, phaseIdx - 1)); setActiveQuestionIndex(0); }} disabled={phaseIdx <= 0}>← Previous SPE</button>
                  <span className="text-xs text-slate-500">{phaseIdx + 1} / {phases.length} SPEs</span>
                  <button type="button" className="btn-primary" onClick={() => { setPhaseIdx(Math.min(phases.length - 1, phaseIdx + 1)); setActiveQuestionIndex(0); }} disabled={phaseIdx >= phases.length - 1}>Next SPE →</button>
                </div>
              )}
              </div>

              {assessmentView === 'single' && (currentPhase.questions || []).length > 0 && (() => {
                const filtered = (currentPhase.questions || []).filter(q => {
                  if (qSearch.trim()) { const needle = qSearch.trim().toLowerCase(); const hay = [q.ref, q.title, q.text, reqByQid[String(q.id)]?.label, reqByQid[String(q.id)]?.title].join(' ').toLowerCase(); if (!hay.includes(needle)) return false; }
                  const comp = answers[`${q.id}_compliance`] || answers[q.id] || ''; if (qStatus === 'unanswered' && comp) return false; if (qStatus && qStatus !== 'unanswered' && comp !== qStatus) return false;
                  const n = (allFiles || []).filter(f => f.is_current !== false && (String(f.question_key) === String(q.id) || (f.linked_question_keys || []).map(String).includes(String(q.id)))).length; if (qEvidence === 'with' && n === 0) return false; if (qEvidence === 'without' && n > 0) return false; return true;
                });
                const idx = Math.min(activeQuestionIndex, Math.max(0, filtered.length - 1));
                return <div className="relative z-0 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm dark:bg-slate-900 dark:border-slate-700/80" data-testid="single-question-navigation">
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"><input type="checkbox" checked={autoNext} onChange={e => setAutoNext(e.target.checked)} disabled={readOnly}/> Auto next <span className="text-xs text-slate-400" title="Automatically advance after selecting a compliance answer">ⓘ</span></label>
                  <div className="flex items-center gap-2"><span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Question {filtered.length ? idx + 1 : 0} of {filtered.length}</span>
                    <button type="button" className="btn-secondary !px-2.5 !py-1.5 !text-xs" onClick={() => setActiveQuestionIndex(Math.max(0, idx - 1))} disabled={idx <= 0}>← Previous Question</button>
                    <button type="button" className="btn-primary !px-2.5 !py-1.5 !text-xs" onClick={() => {
                      if (idx < filtered.length - 1) setActiveQuestionIndex(idx + 1);
                      else if (phaseIdx < phases.length - 1) { setPhaseIdx(phaseIdx + 1); setActiveQuestionIndex(0); }
                    }} disabled={!filtered.length || (idx >= filtered.length - 1 && phaseIdx >= phases.length - 1)}>{idx >= filtered.length - 1 ? 'Next SPE →' : 'Next Question →'}</button>
                  </div>
                </div>;
              })()}



              {/* ── Phase 1 (ML): per-requirement maturity for this phase ── */}
              {checklist?.features?.ml_enabled && (
                <div className="flex flex-col gap-3 mb-8">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-violet-800 dark:text-violet-300">Maturity Level — {currentPhase.label}</h3>
                    <span className="text-[11px] text-gray-400 dark:text-gray-500">Each maturity box appears right after its question. Set an audit-wide default target here.</span>
                  </div>
                  {!readOnly && (
                    <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                      <label className="font-semibold">Audit default target
                        <select value={mlDefault ?? ''} disabled={mlDefaultSaving}
                          onChange={async e => {
                            const v = e.target.value === '' ? null : Number(e.target.value);
                            setMlDefaultSaving(true); setMlErr('');
                            try {
                              const r = await api.patch(`/checklists/${id}/`, { ml_target_default: v });
                              setMlDefault(r.data.ml_target_default ?? null);
                              refreshMaturity(); refreshAssessment();
                            } catch (err) { setMlErr(apiErrMsg(err)); } finally { setMlDefaultSaving(false); }
                          }}
                          className="ml-1.5 rounded border border-gray-200 bg-white px-1.5 py-1 dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100">
                          <option value="">Not set</option>
                          {[1, 2, 3, 4].map(t => <option key={t} value={t}>ML{t}</option>)}
                        </select>
                      </label>
                      {mlErr && <span className="text-red-600 dark:text-red-400">{mlErr}</span>}
                    </div>
                  )}
                  {(() => {
                    // Requirements with no question in this phase cannot sit under a question — list them here.
                    const present = new Set((currentPhase.questions || []).map(q => String(q.id)));
                    const orphans = (currentPhase.requirements || []).filter(r => !(r.questions || []).some(q => present.has(String(q.id))));
                    const byId = {};
                    for (const r of (maturity?.requirements || [])) byId[String(r.requirement_id)] = r;
                    if ((currentPhase.requirements || []).length === 0) return (
                      <p className="text-xs text-gray-400 italic dark:text-gray-500">No BR/RE requirements in this phase — ML applies per requirement only.</p>
                    );
                    return orphans.map(req => (
                      <MaturityControl key={req.id} checklistId={id} requirement={req}
                        record={byId[String(req.id)] || { ml_achieved: null, ml_target: null, not_applicable: false, kinds_present: [], suggested_ml: null, gate_missing: [] }}
                        defaultTarget={maturity?.default_target ?? mlDefault}
                        readOnly={readOnly}
                        onSaved={() => { refreshMaturity(); refreshAssessment(); }} />
                    ));
                  })()}
                </div>
              )}

              {!readOnly && phaseIdx === phases.length - 1 && (
                <div className="flex justify-end pt-5 mt-2 border-t border-slate-300 dark:border-slate-700">
                  <button className="btn-primary" onClick={() => doSave(true)} disabled={saving}>
                    {saving ? 'Submitting…' : 'Submit Audit ›'}
                  </button>
                </div>
              )}
            </div>
          )}

        </div>

        </div>{/* /content column */}
        </div>{/* /navigator + content row */}

        {/* ── Template modal ── */}
        {templateModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-[5px] z-[400] flex items-center justify-center p-6" onClick={() => setTemplateModal(false)}>
            <div className="animate-fade-up bg-white border border-gray-200 rounded-xl pt-7 px-8 pb-[30px] w-full max-w-[480px] shadow-[0_24px_64px_rgba(0,0,0,0.15)] dark:bg-gray-800 dark:border-gray-700 dark:shadow-[0_24px_64px_rgba(0,0,0,0.4)]" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-3.5">
                <h3 className="text-[19px] font-bold text-gray-900 dark:text-gray-100">Save as Reusable Template</h3>
                <button className="bg-transparent border-none text-xl text-gray-400 cursor-pointer w-[34px] h-[34px] flex items-center justify-center rounded transition-colors hover:text-gray-900 hover:bg-gray-100 dark:text-gray-500 dark:hover:text-gray-100 dark:hover:bg-gray-700" onClick={() => setTemplateModal(false)}>✕</button>
              </div>
              <p className="text-sm text-gray-600 leading-relaxed mb-[22px] dark:text-gray-300">
                Creates a blank copy of <strong className="text-gray-900 dark:text-gray-100">{checklist?.title}</strong> with the same type
                and structure but all answers cleared — ready for a new audit.
              </p>
              <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Template Name</label>
              <input className="block mb-3.5" value={templateName}
                onChange={e => setTemplateName(e.target.value)}
                placeholder="e.g. IEC 62443 Audit Template"
                onKeyDown={e => e.key==='Enter' && handleSaveAsTemplate()}
                autoFocus />
              {templateMsg && (
                <p className={`text-sm font-medium py-2.5 px-3.5 rounded mb-3.5 ${
                  templateMsg.startsWith('✓')
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-400/10 dark:text-emerald-400 dark:border-emerald-400'
                    : 'bg-red-50 text-red-700 border border-red-300 dark:bg-red-400/10 dark:text-red-400 dark:border-red-400'
                }`}>
                  {templateMsg}
                </p>
              )}
              <div className="flex justify-end gap-2.5 pt-1.5">
                <button className="btn-secondary" onClick={() => setTemplateModal(false)}>Cancel</button>
                <button className="btn-primary" onClick={handleSaveAsTemplate}
                  disabled={templateSaving || !templateName.trim()}>
                  {templateSaving ? 'Saving…' : 'Save Template'}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
