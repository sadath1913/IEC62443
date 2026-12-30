/**
 * TypeBuilder.jsx — Two-panel layout
 *
 * - "Use" button waits for subtype load before opening modal
 * - Subtype cards "Create Checklist" loads full data first, no partial override
 * - selectSubtype always returns the loaded subtype (or cached one)
 * - newPhase form clears on subtype switch
 * - All API errors surfaced to user, never silently swallowed
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import StandardFeatureToggle from '../components/StandardFeatureToggle';
import api, { apiErrMsg, classifyError } from '../api/axios';

// ─────────────────────────────────────────────────────────
const FIELD_OPTS = [
  { value: 'compliance', label: 'YES / PARTIALLY / NO / NA', icon: '✓', color: '#34D399'  },
  { value: 'radio',      label: 'Radio — pick one option',  icon: '◉', color: '#60A5FA' },
  { value: 'checkbox',   label: 'Checkboxes — pick many',   icon: '☑', color: '#60A5FA' },
  { value: 'text',       label: 'Short text input',         icon: 'T',  color: '#FBBF24' },
  { value: 'textarea',   label: 'Long text / observations', icon: '≡', color: '#FBBF24' },
  { value: 'file',       label: 'File / evidence upload',   icon: '↑', color: '#F87171'    },
];


// ─────────────────────────────────────────────────────────
//  Toast
// ─────────────────────────────────────────────────────────
export function useToast() {
  const [list, setList] = useState([]);
  const show = useCallback((msg, type = 'success') => {
    const id = Date.now() + Math.random();
    setList(p => [...p, { id, msg, type }]);
    setTimeout(() => setList(p => p.filter(t => t.id !== id)), 3000);
  }, []);
  const Toasts = () => (
    <div className="fixed bottom-6 right-6 z-[9999] flex flex-col gap-2 pointer-events-none">
      {list.map(t => (
        <div key={t.id} className={`animate-fade-up bg-white border border-gray-200 border-l-4 rounded-lg px-[18px] py-3 text-sm font-medium text-gray-900 shadow-lg max-w-[320px] dark:bg-gray-800 dark:border-gray-700 dark:text-gray-100 dark:shadow-[0_8px_32px_rgba(0,0,0,0.25)] ${
          t.type === 'error' ? 'border-l-red-500 dark:border-l-red-400' : 'border-l-emerald-500 dark:border-l-emerald-400'
        }`}>{t.msg}</div>
      ))}
    </div>
  );
  return { show, Toasts };
}

// ─────────────────────────────────────────────────────────
//  Inline editable label
// ─────────────────────────────────────────────────────────
export function Editable({ value, onSave, className = '', placeholder = 'Click to edit' }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value);

  // Sync if parent value changes
  useEffect(() => { if (!editing) setVal(value); }, [value, editing]);

  const commit = () => {
    const v = val.trim();
    if (v && v !== value) onSave(v);
    else setVal(value);
    setEditing(false);
  };

  if (editing) return (
    <input
      autoFocus
      className={`bg-blue-50 border-[1.5px] border-blue-600 rounded text-gray-900 outline-none px-1.5 py-0.5 shadow-[0_0_0_3px_rgba(37,99,235,0.14)] min-w-[100px] dark:bg-gray-900 dark:border-blue-500 dark:text-gray-100 dark:shadow-[0_0_0_3px_rgba(96,165,250,0.14)] ${className}`}
      value={val}
      onChange={e => setVal(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter')  { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { setVal(value); setEditing(false); }
      }}
    />
  );

  return (
    <span
      className={`group/edit inline-flex items-center gap-1.5 cursor-pointer rounded px-1 py-0.5 transition-colors hover:bg-blue-50 dark:hover:bg-blue-500/10 ${className}`}
      onClick={() => setEditing(true)}
      title="Click to rename"
    >
      {value || <em className="opacity-40">{placeholder}</em>}
      <svg className="opacity-0 text-blue-600 transition-opacity flex-shrink-0 group-hover/edit:opacity-100 dark:text-blue-400" width="11" height="11" viewBox="0 0 11 11" fill="none">
        <path d="M7.5 1.5l2 2-6 6H1.5v-2l6-6z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/>
      </svg>
    </span>
  );
}

// ─────────────────────────────────────────────────────────
//  Create-checklist: redirect to /create with subtype pre-selected
//  No title/client re-entry — Create.jsx handles that once.
// ─────────────────────────────────────────────────────────
function useCreateChecklist() {
  const navigate = useNavigate();
  return (subtype, typeLabel) => {
    const params = new URLSearchParams({
      subtype_id:    subtype.id,
      subtype_label: subtype.label,
      type_label:    typeLabel || '',
    });
    navigate(`/create?${params.toString()}`);
  };
}

// ─────────────────────────────────────────────────────────
//  Helpers for per-type option management
// ─────────────────────────────────────────────────────────
const DEFAULT_COMPLIANCE = [
  { label: 'YES',       value: 'yes',       score: 1,   _for: 'compliance' },
  { label: 'PARTIALLY', value: 'partially', score: 0.5, _for: 'compliance' },
  { label: 'NO',        value: 'no',        score: 0,   _for: 'compliance' },
  { label: 'NA',        value: 'na',        _for: 'compliance' },
];

function getOpts(options, forType) {
  return (options || []).filter(o => o._for === forType);
}

function setOpts(options, forType, newList) {
  const others = (options || []).filter(o => o._for !== forType);
  return [...others, ...newList];
}

function makeOpt(label, forType) {
  return { label, value: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'), _for: forType };
}

// ─────────────────────────────────────────────────────────
//  Option editor sub-component (shared for all three types)
// ─────────────────────────────────────────────────────────
function OptionEditor({ label, icon, color, forType, options, onChange }) {
  const [input, setInput] = useState('');
  const [scoreInput, setScoreInput] = useState('');
  const list = getOpts(options, forType);

  const add = () => {
    const lbl = input.trim();
    if (!lbl) return;
    const score = parseInt(scoreInput, 10) || 0;
    onChange(setOpts(options, forType, [...list, { ...makeOpt(lbl, forType), score }]));
    setInput(''); setScoreInput('');
  };

  const updateScore = (i, val) => {
    const score = Math.max(0, parseInt(val, 10) || 0);
    const updated = list.map((o, j) => j === i ? { ...o, score } : o);
    onChange(setOpts(options, forType, updated));
  };

  const remove = (i) =>
    onChange(setOpts(options, forType, list.filter((_, j) => j !== i)));

  return (
    <div className="border-2 border-gray-200 rounded-lg px-5 py-4 mb-4 bg-gray-50 transition-colors focus-within:border-blue-600 dark:border-gray-700 dark:bg-gray-900 dark:focus-within:border-blue-500">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-[26px] h-[26px] rounded flex items-center justify-center text-[13px] font-bold text-white flex-shrink-0" style={{ background: color }}>{icon}</span>
        <span className="text-[13px] font-bold text-gray-900 flex-1 dark:text-gray-100">{label}</span>
        <span className="font-mono text-[11px] text-blue-600 bg-blue-50 px-2 py-0.5 rounded dark:text-blue-400 dark:bg-blue-500/10">{list.length} option{list.length !== 1 ? 's' : ''}</span>
        {list.length > 0 && (
          <span className="font-mono text-[11px] text-gray-600 bg-gray-100 px-2 py-0.5 rounded dark:text-gray-300 dark:bg-gray-700">
            max {Math.max(...list.map(o => o.score || 0))} pts
          </span>
        )}
      </div>

      <div className="flex gap-2 mb-3">
        <input className="flex-1 text-[15px] py-2.5 px-3.5" value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Option label…"
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
        />
        <input className="flex-none w-24 text-center [font-variant-numeric:tabular-nums]" type="number" min="0" value={scoreInput}
          onChange={e => setScoreInput(e.target.value)}
          placeholder="Score"
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
        />
        <button className="btn-primary whitespace-nowrap text-sm py-2.5 px-[18px]" onClick={add} disabled={!input.trim()}>
          + Add
        </button>
      </div>
      <p className="text-xs text-gray-400 mb-2.5 dark:text-gray-500">Score = marks awarded when this option is selected (0 = no marks)</p>

      {list.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {list.map((opt, i) => (
            <div key={i} className="flex items-center gap-2.5 px-3.5 py-2.5 bg-white border border-gray-200 rounded transition-colors hover:border-gray-300 dark:bg-gray-800 dark:border-gray-700 dark:hover:border-gray-600">
              <span className="font-mono text-[11px] text-gray-400 w-[18px] text-right flex-shrink-0 dark:text-gray-500">{i + 1}</span>
              <span className="flex-1 text-[15px] font-medium text-gray-900 dark:text-gray-100">{opt.label}</span>
              <div className="flex items-center gap-1 flex-shrink-0">
                <input type="number" min="0"
                  className="w-16 py-1.5 px-2 text-center [font-variant-numeric:tabular-nums] border border-gray-200 rounded bg-white text-gray-900 text-[13px] dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
                  value={opt.score || 0}
                  onChange={e => updateScore(i, e.target.value)}
                  title="Score for this option"
                />
                <span className="text-[11px] text-gray-400 font-semibold dark:text-gray-500">pts</span>
              </div>
              <button className="bg-transparent border-none cursor-pointer text-xl text-gray-400 px-1 rounded leading-none transition-colors hover:text-red-600 hover:bg-red-50 dark:text-gray-500 dark:hover:text-red-400 dark:hover:bg-red-400/10" onClick={() => remove(i)}>×</button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-gray-400 italic pt-2 pb-1 dark:text-gray-500">No options yet — type a label and click <strong className="text-gray-900 not-italic dark:text-gray-100">+ Add</strong>.</p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────
//  Question editor modal
// ─────────────────────────────────────────────────────────
export function QuestionModal({ question, phaseLabel, onSave, onClose }) {
  const [form, setForm] = useState({
    ref:              question?.ref              || '',
    title:            question?.title            || '',
    text:             question?.text             || '',
    field_types:      question?.field_types      || ['compliance', 'textarea'],
    options:          question?.options          || [],
    placeholder:      question?.placeholder      || '',
    // Scoring
    max_score:        question?.max_score        || 0,
    // Custom weightage for weighted scoring (default 1.0)
    weightage:        question?.weightage        ?? 1.0,
    // File config
    file_required:    question?.file_required    || false,
    // Evidence configuration
    evidence_required: question?.evidence_required || '',
    allowed_types:    question?.allowed_types    || [],
    max_file_size_mb: question?.max_file_size_mb || 10,
    max_files:        question?.max_files        || 5,
    // If editing a question that has no compliance options stored, default to standard ones
    _customComp:    Boolean(question?.options?.some(o => o._for === 'compliance')),
  });
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');

  const set    = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setOpt = (newOpts) => set('options', newOpts);

  const toggleFT = ft => set('field_types',
    form.field_types.includes(ft)
      ? form.field_types.filter(x => x !== ft)
      : [...form.field_types, ft]
  );

  // When compliance is first selected and no custom options stored, seed defaults
  const toggleCompliance = () => {
    const was = form.field_types.includes('compliance');
    if (!was && !form._customComp) {
      // Seed default compliance options so user can edit them
      const seeded = setOpts(form.options, 'compliance', DEFAULT_COMPLIANCE);
      setForm(f => ({ ...f, field_types: [...f.field_types, 'compliance'], options: seeded, _customComp: true }));
    } else {
      set('field_types', was
        ? form.field_types.filter(x => x !== 'compliance')
        : [...form.field_types, 'compliance']
      );
    }
  };

  const handle = async () => {
    if (!form.title.trim())       { setError('Title is required.'); return; }
    if (!form.text.trim())        { setError('Question text is required.'); return; }
    if (!form.field_types.length) { setError('Select at least one answer type.'); return; }
    if (form.field_types.includes('radio') && getOpts(form.options, 'radio').length === 0) {
      setError('Radio type requires at least one option.'); return;
    }
    if (form.field_types.includes('checkbox') && getOpts(form.options, 'checkbox').length === 0) {
      setError('Checkbox type requires at least one option.'); return;
    }
    setSaving(true); setError('');
    try {
      // Auto-derive max_score from the highest scoring option
      const allScores = form.options.map(o => o.score || 0);
      const max_score = allScores.length > 0 ? Math.max(...allScores) : 0;
      const { _customComp, ...saveData } = form;
      await onSave({ ...saveData, max_score });
    } catch (e) { setError(apiErrMsg(e)); setSaving(false); }
  };

  const hasCompliance = form.field_types.includes('compliance');
  const hasRadio      = form.field_types.includes('radio');
  const hasCheckbox   = form.field_types.includes('checkbox');

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-md z-[500] overflow-y-auto p-5 sm:p-10 flex items-start justify-center dark:bg-black/65" onClick={onClose}>
      <div className="bg-white border border-gray-200 rounded-xl pt-7 px-[30px] pb-[30px] w-full max-w-[580px] flex-shrink-0 shadow-xl dark:bg-gray-800 dark:border-gray-700 dark:shadow-none" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-[22px] pb-4 border-b border-gray-200 dark:border-gray-700">
          <div>
            <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">{question ? 'Edit Question' : 'Add Question'}</h3>
            {phaseLabel && <p className="text-[13px] text-gray-600 mt-1 flex items-center gap-1.5 dark:text-gray-300">in phase: <strong>{phaseLabel}</strong></p>}
          </div>
          <button className="bg-transparent border-none text-xl text-gray-400 cursor-pointer w-[34px] h-[34px] flex items-center justify-center rounded flex-shrink-0 transition-colors hover:text-gray-900 hover:bg-gray-100 dark:text-gray-500 dark:hover:text-gray-100 dark:hover:bg-gray-700" onClick={onClose}>✕</button>
        </div>

        {error && <div className="text-sm font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 mb-4 dark:text-red-400 dark:bg-red-400/10 dark:border-red-400/20">{error}</div>}

        {/* Ref + Title */}
        <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr] gap-3.5 mb-[18px]">
          <div className="mb-0">
            <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Ref</label>
            <input className="text-base py-2.5 px-3.5" value={form.ref} onChange={e => set('ref', e.target.value)} placeholder="1.1" />
          </div>
          <div className="mb-0">
            <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Title <span className="text-blue-600 ml-0.5 dark:text-blue-400">*</span></label>
            <input className="text-base py-2.5 px-3.5" value={form.title} onChange={e => set('title', e.target.value)} placeholder="Short question title" autoFocus />
          </div>
        </div>

        {/* Full question text */}
        <div className="mb-[18px]">
          <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Full Question Text <span className="text-blue-600 ml-0.5 dark:text-blue-400">*</span></label>
          <textarea className="text-base leading-relaxed py-2.5 px-3.5 resize-y min-h-[96px]" value={form.text}
            onChange={e => set('text', e.target.value)}
            placeholder="The complete question that auditors will answer…" rows={3} />
        </div>

        {/* Answer input types */}
        <div className="mb-[18px]">
          <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Answer Input Types <span className="text-blue-600 ml-0.5 dark:text-blue-400">*</span></label>
          <p className="text-[13px] text-gray-400 mb-2.5 leading-relaxed dark:text-gray-500">Tick every input this question should show. Each type can have its own custom options.</p>
          <div className="flex flex-col gap-2">
            {FIELD_OPTS.map(ft => {
              const isComp = ft.value === 'compliance';
              const checked = form.field_types.includes(ft.value);
              return (
                <label key={ft.value} className={`opt ${checked ? 'opt-on' : ''} text-[15px]`}>
                  <input type="checkbox" checked={checked} className="sr-only"
                    onChange={() => isComp ? toggleCompliance() : toggleFT(ft.value)} />
                  <span className="w-[30px] h-[30px] bg-gray-100 text-gray-700 rounded-lg flex items-center justify-center text-[15px] font-bold flex-shrink-0 transition-all dark:bg-white/10 dark:text-gray-200"
                    style={checked ? { background: ft.color, color: '#fff', boxShadow: `0 4px 12px -4px ${ft.color}` } : {}}>
                    {ft.icon}
                  </span>
                  <span className="flex-1">{ft.label}</span>
                  {['compliance','radio','checkbox'].includes(ft.value) && (
                    <span className="text-[10px] font-mono text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded whitespace-nowrap tracking-wide dark:text-blue-300 dark:bg-blue-500/10 dark:border-blue-400/25">custom options ↓</span>
                  )}
                  <span className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border-2 transition-all ${checked ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-400 dark:bg-blue-500' : 'border-gray-300 text-transparent dark:border-slate-500'}`} aria-hidden="true">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.5l2.5 2.5 4.5-5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Compliance options */}
        {hasCompliance && (
          <OptionEditor
            label="Compliance Options (single-select)"
            icon="✓"
            color="#34D399"
            forType="compliance"
            options={form.options}
            onChange={setOpt}
          />
        )}

        {/* Radio options */}
        {hasRadio && (
          <OptionEditor
            label="Radio Button Options (pick one)"
            icon="◉"
            color="#60A5FA"
            forType="radio"
            options={form.options}
            onChange={setOpt}
          />
        )}

        {/* Checkbox options */}
        {hasCheckbox && (
          <OptionEditor
            label="Checkbox Options (pick many)"
            icon="☑"
            color="#60A5FA"
            forType="checkbox"
            options={form.options}
            onChange={setOpt}
          />
        )}

        {/* Custom Weightage */}
        <div className="mb-[18px]">
          <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Question Weightage</label>
          <p className="text-[13px] text-gray-400 my-1 mb-2 leading-relaxed dark:text-gray-500">
            Relative importance of this question in scoring. Default 1.0 means equal weight.
            Higher values (e.g. 2.0, 3.0) increase this question's impact on the audit score.
          </p>
          <input
            type="number"
            step="0.1"
            min="0"
            max="100"
            className="text-base py-2.5 px-3.5 max-w-[160px]"
            value={form.weightage}
            onChange={e => {
              const v = parseFloat(e.target.value);
              set('weightage', Number.isFinite(v) && v >= 0 ? v : 1.0);
            }}
            placeholder="1.0"
          />
        </div>

        {/* Placeholder hint text */}
        <div className="mb-[18px]">
          <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Placeholder / Hint Text</label>
          <input className="text-base py-2.5 px-3.5" value={form.placeholder}
            onChange={e => set('placeholder', e.target.value)}
            placeholder="Hint shown in empty text/textarea fields…" />
        </div>

        {/* File upload configuration (only when 'file' type selected) */}
        {form.field_types.includes('file') && (
          <div className="bg-gray-50 border border-gray-200 rounded-lg px-5 py-4 mb-[18px] dark:bg-gray-900 dark:border-gray-700">
            <div className="mb-[18px]">
              <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">
                Evidence Required
              </label>

              <input
                type="text"
                className="text-base py-2.5 px-3.5"
                value={form.evidence_required}
                onChange={e => set('evidence_required', e.target.value)}
                placeholder="e.g. Risk Assessment Document"
              />
            </div>
            <div className="flex items-center gap-2.5 mb-3.5">
              <span className="text-red-600 font-bold dark:text-red-400">↑</span>
              <span className="text-[13px] font-bold text-gray-900 dark:text-gray-100">File Upload Configuration</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-[18px]">
              <div className="mb-0">
                <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Max File Size (MB)</label>
                <input type="number" min="1" max="100" className="text-base py-2.5 px-3.5"
                  value={form.max_file_size_mb}
                  onChange={e => set('max_file_size_mb', parseInt(e.target.value,10)||10)} />
              </div>
              <div className="mb-0">
                <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Max Files Per Question</label>
                <input type="number" min="1" max="20" className="text-base py-2.5 px-3.5"
                  value={form.max_files}
                  onChange={e => set('max_files', parseInt(e.target.value,10)||5)} />
              </div>
            </div>

            <div className="mb-0">
              <label className="block font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 mb-2 dark:text-gray-300">Allowed File Types</label>
              <p className="text-xs text-gray-400 mb-2 dark:text-gray-500">
                Leave empty to allow all types. Click to toggle.
              </p>
              <div className="flex flex-wrap gap-2">
                {['pdf','docx','xlsx','png','jpg','csv','txt','zip'].map(ext => {
                  const on = form.allowed_types.includes(ext);
                  return (
                    <button key={ext} type="button" aria-pressed={on}
                      className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border-[1.5px] font-mono text-xs font-semibold tracking-wide cursor-pointer transition-all duration-150 select-none hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        on
                          ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/25 dark:bg-blue-500 dark:border-blue-400 dark:text-white dark:shadow-blue-500/30'
                          : 'border-gray-300 bg-white text-gray-700 shadow-sm hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-gray-300 dark:hover:border-blue-400/60 dark:hover:bg-blue-500/10 dark:hover:text-blue-300'
                      }`}
                      onClick={() => set('allowed_types', on
                        ? form.allowed_types.filter(t => t !== ext)
                        : [...form.allowed_types, ext]
                      )}>
                      {on && <span className="text-[11px] font-extrabold leading-none">✓</span>}
                      {ext.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between mt-4">
              <label className="font-mono text-[11px] font-semibold tracking-wider uppercase text-gray-700 dark:text-gray-300">Upload Required</label>
              <button type="button"
                className={`relative w-11 h-6 rounded-full transition-colors duration-200 shadow-inner focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${form.file_required ? 'bg-blue-600 dark:bg-blue-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                onClick={() => set('file_required', !form.file_required)}
                role="switch" aria-checked={form.file_required}>
                <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-md transition-transform duration-200 ${form.file_required ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
              </button>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2.5 mt-2 pt-[18px] border-t border-gray-200 dark:border-gray-700">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={handle}
            disabled={saving || !form.title.trim() || !form.text.trim() || !form.field_types.length}>
            {saving ? 'Saving…' : question ? 'Save Changes' : 'Add Question'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────
//  Type-to-confirm delete modal — for a header (type) the admin must
//  type the exact header name; for a subheader (subtype) the exact
//  subheader name. Prevents accidental deletion of a whole standard
//  or variant (and everything nested under it).
// ─────────────────────────────────────────────────────────
export function ConfirmDeleteModal({ kind, name, warning, onConfirm, onCancel }) {
  const [input,   setInput]   = useState('');
  const [deleting,setDeleting]= useState(false);
  const matches = input === name;
  const NOUNS = { type: 'header', subtype: 'subheader', checklist: 'checklist', user: 'user' };
  const noun = NOUNS[kind] || 'item';

  const handle = async () => {
    if (!matches) return;
    setDeleting(true);
    await onConfirm();
    setDeleting(false);
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-md z-[500] overflow-y-auto p-5 sm:p-10 flex items-start justify-center dark:bg-black/65" onClick={onCancel}>
      <div className="bg-white border border-gray-200 rounded-xl pt-7 px-[30px] pb-[30px] w-full max-w-[460px] flex-shrink-0 shadow-xl dark:bg-gray-800 dark:border-gray-700 dark:shadow-none" onClick={e => e.stopPropagation()}>
        <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">Delete {noun}</h3>
        <p className="text-[13px] text-gray-600 mt-2 leading-relaxed dark:text-gray-300">
          {warning || `This deletes "${name}" and everything nested under it. This cannot be undone.`}
        </p>
        <p className="text-[13px] text-gray-600 mt-3 dark:text-gray-300">
          Type <strong className="text-gray-900 dark:text-gray-100">{name}</strong> to confirm.
        </p>
        <input
          autoFocus
          className="w-full mt-2 bg-white border-[1.5px] border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 outline-none focus:border-red-500 focus:shadow-[0_0_0_3px_rgba(239,68,68,0.14)] dark:bg-gray-900 dark:border-gray-700 dark:text-gray-100"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && matches) handle(); if (e.key === 'Escape') onCancel(); }}
          placeholder={name}
        />
        <div className="flex justify-end gap-2.5 mt-5">
          <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className="bg-red-600 text-white border-none rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer transition-colors hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
            disabled={!matches || deleting}
            onClick={handle}
          >
            {deleting ? 'Deleting…' : `Delete ${noun}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────
//  Excel / CSV Import Modal
// ─────────────────────────────────────────────────────────
function ExcelImportModal({ subtype, onClose, onImported }) {
  const [file,       setFile]       = useState(null);
  const [dragging,   setDragging]   = useState(false);
  const [importing,  setImporting]  = useState(false);
  const [result,     setResult]     = useState(null);   // { phases_created, requirements_created, questions_imported }
  const [error,      setError]      = useState('');
  const inputRef = useRef(null);

  const accept = '.xlsx,.csv';

  const pickFile = f => {
    if (!f) return;
    const ok = f.name.endsWith('.xlsx') || f.name.endsWith('.csv');
    if (!ok) { setError('Only .xlsx or .csv files are supported.'); return; }
    setFile(f); setError(''); setResult(null);
  };

  const handleDrop = e => {
    e.preventDefault(); setDragging(false);
    pickFile(e.dataTransfer.files[0]);
  };

  const handleSubmit = async () => {
    if (!file) return;
    setImporting(true); setError(''); setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const r = await api.post(`/subtypes/${subtype.id}/import/`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResult(r.data);
      onImported();
    } catch (err) {
      const msg = err?.response?.data?.detail
        || (typeof err?.response?.data === 'string' ? err.response.data : '')
        || err.message || 'Import failed.';
      setError(msg);
    } finally {
      setImporting(false);
    }
  };

  const COLS = [
    { col: 'Summary/Function', desc: 'Phase / section name', eg: 'Solution Staffing', req: true },
    { col: 'Requirement',      desc: 'Requirement code',     eg: 'SP.01.01',           req: true },
    { col: 'BR/R',             desc: 'Kind: BR or RE(n), empty = hidden', eg: 'BR / RE(1) / (empty)', req: false },
    { col: 'Question',         desc: 'Question text',        eg: 'Does the provider…',  req: true },
    { col: 'Response Type',    desc: 'Yes/No or textarea',   eg: 'Yes/Partial/No/N-A', req: false },
    { col: 'Guidance/Description', desc: 'Assessor guidance', eg: 'The provider must…', req: false },
    { col: 'Evidence Required',  desc: 'Evidence hint',      eg: 'Process docs…',       req: false },
    { col: 'FR',     desc: 'Foundational Requirement 1–7 (SL banks)', eg: 'FR1 / 3', req: false },
    { col: 'Min SL', desc: 'Lowest SL this SR/RE applies to (licensed 3-3/4-2 table)', eg: '1–4', req: false },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col dark:bg-gray-800"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <span className="text-2xl">📊</span> Import from Excel / CSV
            </h2>
            <p className="text-[13px] text-gray-500 mt-0.5 dark:text-gray-400">
              Bulk-import phases, requirements &amp; questions into
              <strong className="text-gray-800 dark:text-gray-200"> {subtype.label}</strong>
            </p>
          </div>
          <button
            className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors border-none cursor-pointer bg-transparent dark:hover:bg-gray-700 dark:hover:text-gray-200"
            onClick={onClose} title="Close"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          {/* Drop zone */}
          {!result && (
            <div
              className={`relative border-2 border-dashed rounded-xl transition-all ${
                dragging
                  ? 'border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-500/10'
                  : 'border-gray-300 bg-gray-50 hover:border-blue-400 hover:bg-blue-50/40 dark:border-gray-600 dark:bg-gray-900 dark:hover:border-blue-500'
              }`}
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => inputRef.current?.click()}
            >
              <input
                ref={inputRef}
                type="file"
                accept={accept}
                className="hidden"
                onChange={e => pickFile(e.target.files[0])}
              />
              <div className="flex flex-col items-center justify-center py-10 px-6 text-center cursor-pointer select-none">
                {file ? (
                  <>
                    <div className="w-14 h-14 rounded-full bg-emerald-50 flex items-center justify-center mb-3 dark:bg-emerald-500/10">
                      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="text-emerald-600 dark:text-emerald-400">
                        <rect x="4" y="2" width="20" height="24" rx="2" stroke="currentColor" strokeWidth="1.6"/>
                        <path d="M9 14l3.5 3.5 6.5-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </div>
                    <p className="font-semibold text-gray-900 dark:text-gray-100 text-[15px]">{file.name}</p>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                      {(file.size / 1024).toFixed(1)} KB — click to change
                    </p>
                  </>
                ) : (
                  <>
                    <div className="w-14 h-14 rounded-full bg-blue-50 flex items-center justify-center mb-3 dark:bg-blue-500/10">
                      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" className="text-blue-500 dark:text-blue-400">
                        <path d="M14 18V6M14 6l-5 5M14 6l5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                        <path d="M5 20h18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
                      </svg>
                    </div>
                    <p className="font-semibold text-gray-800 dark:text-gray-100 text-[15px]">
                      {dragging ? 'Drop your file here' : 'Drag & drop or click to browse'}
                    </p>
                    <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">Supports .xlsx and .csv files</p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Success result */}
          {result && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-4 dark:bg-emerald-500/10 dark:border-emerald-400/20">
              <p className="font-bold text-emerald-800 dark:text-emerald-300 text-[15px] mb-3 flex items-center gap-1.5">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.4"/>
                  <path d="M5 8l2.5 2.5 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                Import complete!
              </p>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: 'Phases Created',        val: result.phases_created },
                  { label: 'Requirements Created',  val: result.requirements_created },
                  { label: 'Questions Imported',    val: result.questions_imported },
                ].map(s => (
                  <div key={s.label} className="bg-white rounded-lg border border-emerald-200 px-4 py-3 text-center dark:bg-gray-800 dark:border-emerald-400/20">
                    <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">{s.val}</p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700 dark:bg-red-400/10 dark:border-red-400/20 dark:text-red-400">
              ⚠ {error}
            </div>
          )}

          {/* Column reference */}
          <details className="group" open={!file}>
            <summary className="cursor-pointer list-none flex items-center justify-between py-2 px-3 rounded-lg bg-gray-100 hover:bg-gray-200 transition-colors dark:bg-gray-700 dark:hover:bg-gray-600">
              <span className="text-[13px] font-semibold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none" className="text-blue-700 dark:text-blue-400">
                  <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" strokeWidth="1.3"/>
                  <path d="M6.5 6v4M6.5 4.5V5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                </svg>
                Expected column layout
              </span>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="text-gray-500 dark:text-gray-400 transition-transform group-open:rotate-180">
                <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </summary>
            <div className="mt-2 rounded-xl border border-gray-200 overflow-hidden dark:border-gray-700">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-700">
                    <th className="text-left px-3 py-2 font-semibold text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-600">Column Header</th>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-600">Description</th>
                    <th className="text-left px-3 py-2 font-semibold text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-600">Example</th>
                    <th className="px-3 py-2 text-center font-semibold text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-600">Req?</th>
                  </tr>
                </thead>
                <tbody>
                  {COLS.map((c, i) => (
                    <tr key={c.col} className={i % 2 === 0 ? 'bg-white dark:bg-gray-800' : 'bg-gray-50/60 dark:bg-gray-800/60'}>
                      <td className="px-3 py-2 font-mono text-blue-700 dark:text-blue-400 whitespace-nowrap">{c.col}</td>
                      <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{c.desc}</td>
                      <td className="px-3 py-2 text-gray-400 dark:text-gray-500 italic">{c.eg}</td>
                      <td className="px-3 py-2 text-center">
                        {c.req
                          ? <span className="text-red-600 font-bold dark:text-red-400">✓</span>
                          : <span className="text-gray-300 dark:text-gray-600">–</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1.5 px-1">
              The first row must be a header row. Rows with the same Summary/Function value will be grouped into one phase.
            </p>
          </details>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-200 dark:border-gray-700 flex-shrink-0">
          {result ? (
            <p className="text-[13px] text-gray-500 dark:text-gray-400">Import saved — you can import another file or close.</p>
          ) : (
            <p className="text-[13px] text-gray-400 dark:text-gray-500">
              Existing phases/questions with the same reference are updated, not duplicated.
            </p>
          )}
          <div className="flex gap-2.5 flex-shrink-0">
            <button className="btn-secondary text-sm" onClick={onClose}>Close</button>
            {!result && (
              <button
                className="btn-primary text-sm flex items-center gap-1.5"
                disabled={!file || importing}
                onClick={handleSubmit}
              >
                {importing ? (
                  <><span className="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" /> Importing…</>
                ) : (
                  <><svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                    <path d="M6.5 9.5V2M6.5 9.5l-3-3M6.5 9.5l3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    <path d="M1.5 11.5h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg> Import</>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────
//  Main TypeBuilder — usable standalone (its own route) or embedded
//  (e.g. directly on the Dashboard) via the `embedded` prop.
// ─────────────────────────────────────────────────────────
export function TypeBuilderPanel({ embedded = false }) {
  const navigate       = useNavigate();
  const [searchParams] = useSearchParams();
  const { show: toast, Toasts } = useToast();

  // ── State ────────────────────────────────────────────────
  const [types,      setTypes]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [fetchErr,   setFetchErr]   = useState('');

  const [selType,    setSelType]    = useState(null);
  const [selSubtype, setSelSubtype] = useState(null);  // always full (with phases+questions)
  const [loadingSub, setLoadingSub] = useState(false);

  const [newType,    setNewType]    = useState('');
  const [creatingT,  setCreatingT]  = useState(false);
  const [typeErr,    setTypeErr]    = useState('');

  const [newSub,     setNewSub]     = useState('');
  const [creatingSub,setCreatingSub]= useState(false);
  const [subErr,     setSubErr]     = useState('');

  const [newPhase,   setNewPhase]   = useState('');
  const [creatingPh, setCreatingPh] = useState(false);
  const [phaseErr,   setPhaseErr]   = useState('');

  const [qModal,       setQModal]       = useState(null);   // null | 'new' | questionObj
  const [selPhase,     setSelPhase]     = useState(null);
  const [importModal,  setImportModal]  = useState(false);  // Excel import
  const createChecklist = useCreateChecklist();

  // Type-to-confirm delete: { kind: 'type' | 'subtype', item } | null
  const [deleteTarget, setDeleteTarget] = useState(null);

  // ── Load types ───────────────────────────────────────────
  const loadTypes = useCallback(() => {
    setLoading(true); setFetchErr('');
    api.get('/types/')
      .then(r => {
        const data = Array.isArray(r.data) ? r.data : [];
        setTypes(data);
        const editId = searchParams.get('edit');
        if (editId) {
          const found = data.find(t => String(t.id) === String(editId));
          if (found) setSelType(found);
        }
      })
      .catch(err => {
        if (classifyError(err) !== 'session') setFetchErr(apiErrMsg(err));
      })
      .finally(() => setLoading(false));
  }, [searchParams]);

  useEffect(() => { loadTypes(); }, [loadTypes]);

  // Clear phase form when subtype changes
  useEffect(() => { setNewPhase(''); setPhaseErr(''); }, [selSubtype?.id]);

  // ── selectSubtype: load full subtype from API (with phases+questions) ──────
  // Uses a ref for the current selSubtype to avoid stale closure in callbacks
  const selSubtypeRef = useRef(null);
  useEffect(() => { selSubtypeRef.current = selSubtype; }, [selSubtype]);

  const selectSubtype = useCallback(async (sub) => {
    const current = selSubtypeRef.current;
    // Already loaded — return cached version
    if (current?.id === sub.id && Array.isArray(current.phases)) {
      return current;
    }
    setLoadingSub(true);
    try {
      const r = await api.get(`/subtypes/${sub.id}/`);
      setSelSubtype(r.data);
      return r.data;
    } catch (err) {
      toast('Failed to load subtype: ' + (err?.response?.data?.detail || err.message), 'error');
      return null;
    } finally {
      setLoadingSub(false);
    }
  }, [toast]);  // stable — uses ref for selSubtype

  // ── openCreateModal: load subtype to get label, then redirect to /create ────
  const openCreateModal = useCallback(async (sub) => {
    const loaded = await selectSubtype(sub);
    if (loaded) createChecklist(loaded, selType?.label || '');
  }, [selectSubtype, createChecklist, selType]);

  // ── Type CRUD ────────────────────────────────────────────
  const handleCreateType = async e => {
    e.preventDefault();
    const label = newType.trim(); if (!label) return;
    setCreatingT(true); setTypeErr('');
    try {
      const r = await api.post('/types/', { label });
      const t = { ...r.data, subtypes: [] };
      setTypes(prev => [...prev, t]);
      setSelType(t);
      setSelSubtype(null);
      setNewType('');
      toast(`✓ Type "${label}" created`);
    } catch (e) { setTypeErr(apiErrMsg(e)); }
    finally { setCreatingT(false); }
  };

  const handleDeleteType = async type => {
    if (type.is_builtin) { toast('Built-in types cannot be deleted.', 'error'); return; }
    await api.delete(`/types/${type.id}/`).catch(() => {});
    setTypes(prev => prev.filter(t => t.id !== type.id));
    if (selType?.id === type.id) { setSelType(null); setSelSubtype(null); }
    toast('Type deleted');
  };

  const requestDeleteType = type => setDeleteTarget({ kind: 'type', item: type });

  const handleRenameType = async (type, label) => {
    await api.patch(`/types/${type.id}/`, { label });
    setTypes(prev => prev.map(t => t.id === type.id ? { ...t, label } : t));
    setSelType(prev => (prev?.id === type.id ? { ...prev, label } : prev));
    toast(`Renamed to "${label}"`);
  };

  // ── Subtype CRUD ─────────────────────────────────────────
  const handleCreateSubtype = async e => {
    e.preventDefault();
    if (!selType) return;
    const label = newSub.trim(); if (!label) return;
    setCreatingSub(true); setSubErr('');
    try {
      const r = await api.post(`/types/${selType.id}/subtypes/`, { label });
      const newSt = r.data;
      // Update types tree
      setTypes(prev => prev.map(t =>
        t.id === selType.id ? { ...t, subtypes: [...(t.subtypes || []), newSt] } : t
      ));
      setSelType(prev => ({
        ...prev,
        subtypes: [...(prev.subtypes || []), newSt],
      }));
      setNewSub('');
      toast(`✓ Subtype "${label}" created`);
      // Auto-select the new subtype (it has no phases yet, so we set it directly)
      setSelSubtype({ ...newSt, phases: [] });
    } catch (e) { setSubErr(apiErrMsg(e)); }
    finally { setCreatingSub(false); }
  };

  const handleDeleteSubtype = async sub => {
    await api.delete(`/subtypes/${sub.id}/`).catch(() => {});
    const updatedSubtypes = (selType?.subtypes || []).filter(s => s.id !== sub.id);
    setTypes(prev => prev.map(t =>
      t.id === selType?.id ? { ...t, subtypes: updatedSubtypes } : t
    ));
    setSelType(prev => prev ? { ...prev, subtypes: updatedSubtypes } : prev);
    if (selSubtype?.id === sub.id) setSelSubtype(null);
    toast('Subtype deleted');
  };

  const requestDeleteSubtype = sub => {
    setDeleteTarget({ kind: 'subtype', item: sub });
  };

  const handleRenameSubtype = async (label) => {
    if (!selSubtype) return;
    const payload = { label };
    await api.patch(`/subtypes/${selSubtype.id}/`, payload);
    setSelSubtype(s => ({ ...s, label }));
    const updatedSubtypes = (selType?.subtypes || []).map(s =>
      s.id === selSubtype.id ? { ...s, label } : s
    );
    setTypes(prev => prev.map(t =>
      t.id === selType?.id ? { ...t, subtypes: updatedSubtypes } : t
    ));
    setSelType(prev => prev ? { ...prev, subtypes: updatedSubtypes } : prev);
    toast(`Renamed to "${label}"`);
  };

  // ── Phase CRUD ───────────────────────────────────────────
  const handleCreatePhase = async e => {
    e.preventDefault();
    if (!selSubtype) return;
    const label = newPhase.trim(); if (!label) return;
    setCreatingPh(true); setPhaseErr('');
    try {
      const r = await api.post(`/subtypes/${selSubtype.id}/phases/`, { label });
      setSelSubtype(s => ({ ...s, phases: [...(s.phases || []), { ...r.data, questions: [] }] }));
      setNewPhase('');
      toast(`✓ Phase "${label}" added`);
    } catch (e) { setPhaseErr(apiErrMsg(e)); }
    finally { setCreatingPh(false); }
  };

  const handleDeletePhase = async phase => {
    if (!window.confirm(`Delete phase "${phase.label}" and all its questions?`)) return;
    await api.delete(`/phases/${phase.id}/`).catch(() => {});
    setSelSubtype(s => ({ ...s, phases: (s.phases || []).filter(p => p.id !== phase.id) }));
    toast('Phase deleted');
  };

  const handleRenamePhase = async (phase, label) => {
    const payload = { label };
    await api.patch(`/phases/${phase.id}/`, payload);
    setSelSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p => p.id === phase.id
        ? { ...p, label }
        : p),
    }));
    toast(`Renamed to "${label}"`);
  };

  // ── Question CRUD ─────────────────────────────────────────
  const handleAddQuestion = async data => {
    const r = await api.post(`/phases/${selPhase.id}/questions/`, data);
    setSelSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p =>
        p.id === selPhase.id
          ? { ...p, questions: [...(p.questions || []), r.data] }
          : p
      ),
    }));
    setQModal(null);
    toast('✓ Question added');
  };

  const handleEditQuestion = async data => {
    const r = await api.patch(`/questions/${qModal.id}/`, data);
    setSelSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p => ({
        ...p,
        questions: (p.questions || []).map(q => q.id === r.data.id ? r.data : q),
      })),
    }));
    setQModal(null);
    toast('✓ Question updated');
  };

  // Retire (soft-delete) / restore. Retired questions are hidden from new audits
  // but kept in audits that already hold answers, so history is never lost.
  const handleRetireQuestion = async (phase, q) => {
    const retiring = q.is_active !== false;
    if (retiring && !window.confirm('Retire this question? It will be hidden from new audits (existing answers are kept). You can restore it later.')) return;
    if (retiring) await api.delete(`/questions/${q.id}/`);
    else await api.patch(`/questions/${q.id}/`, { is_active: true });
    setSelSubtype(s => ({
      ...s,
      phases: (s.phases || []).map(p =>
        p.id === phase.id
          ? { ...p, questions: (p.questions || []).map(x => x.id === q.id
              ? { ...x, is_active: !retiring, retired_at: retiring ? new Date().toISOString() : null } : x) }
          : p
      ),
    }));
    toast(retiring ? 'Question retired' : 'Question restored');
  };

  // ── Excel import ─────────────────────────────────────────
  const handleImportExcel = useCallback(async () => {
    if (!selSubtype) return;
    // Reload full subtype from API after a successful import
    setLoadingSub(true);
    try {
      const r = await api.get(`/subtypes/${selSubtype.id}/`);
      setSelSubtype(r.data);
      toast(`✓ Import complete — subtype reloaded`);
    } catch (err) {
      toast('Could not reload subtype: ' + (err?.response?.data?.detail || err.message), 'error');
    } finally {
      setLoadingSub(false);
    }
  }, [selSubtype, toast]);

  // ── Derived ──────────────────────────────────────────────
  const totalQs = (selSubtype?.phases || []).reduce((n, p) => n + (p.questions?.length || 0), 0);

  // ─────────────────────────────────────────────────────────
  //  RENDER
  // ─────────────────────────────────────────────────────────
  return (
    <>
      <Toasts />

      <div className={embedded
        ? 'flex h-[640px] rounded-xl border border-gray-200 overflow-hidden dark:border-gray-700'
        : 'flex flex-1 h-[calc(100vh-64px)] overflow-hidden'}>

        {/* ══════════════ SIDEBAR ══════════════ */}
        <aside className="w-[300px] sm:w-[220px] lg:w-[300px] flex-shrink-0 bg-white border-r border-gray-200 flex flex-col overflow-hidden dark:bg-gray-800 dark:border-gray-700">
          <div className="flex items-center justify-between px-[18px] pt-[18px] pb-3.5 border-b border-gray-200 flex-shrink-0 dark:border-gray-700">
            <h2 className="text-[15px] font-bold text-gray-900 dark:text-gray-100">Checklist Types</h2>
            {!embedded && (
              <button className="btn-secondary text-xs py-1.5 px-2.5" onClick={() => navigate(-1)}>
                ← Back
              </button>
            )}
          </div>

          {/* New type form */}
          <form className="flex gap-1.5 px-3.5 py-3 border-b border-gray-200 flex-shrink-0 dark:border-gray-700" onSubmit={handleCreateType}>
            <input
              className="flex-1 bg-gray-50 border-[1.5px] text-[13px] py-1.5 px-2.5 dark:bg-gray-900"
              value={newType}
              onChange={e => setNewType(e.target.value)}
              placeholder="New type name…"
            />
            <button
              type="submit"
              className="btn-primary text-lg font-normal py-1.5 px-3 leading-none"
              disabled={creatingT || !newType.trim()}
              title="Create type"
            >
              {creatingT ? '…' : '+'}
            </button>
          </form>
          {typeErr && <p className="text-xs text-red-600 px-3.5 pb-1.5 pt-1 dark:text-red-400">{typeErr}</p>}

          {/* Tree */}
          <div className="flex-1 overflow-y-auto py-2">
            {loading  && <p className="text-[13px] text-gray-400 px-[18px] py-4 italic dark:text-gray-500">Loading…</p>}
            {fetchErr && <p className="text-[13px] text-red-600 px-[18px] py-4 dark:text-red-400">{fetchErr}</p>}
            {!loading && !fetchErr && types.length === 0 && (
              <p className="text-[13px] text-gray-400 px-[18px] py-4 italic dark:text-gray-500">No types yet. Create one above.</p>
            )}

            {types.map(type => (
              <div
                key={type.id}
                className="border-b border-gray-200 dark:border-gray-700"
              >
                {/* Type row */}
                <div
                  className={`group flex items-center gap-1.5 px-3.5 py-2.5 cursor-pointer transition-colors select-none ${
                    selType?.id === type.id ? 'bg-blue-50 dark:bg-blue-500/10' : 'hover:bg-gray-50 dark:hover:bg-gray-700'
                  }`}
                  onClick={() => {
                    setSelType(type);
                    setSelSubtype(null);
                  }}
                >
                  <svg
                    className={`text-gray-400 transition-transform flex-shrink-0 dark:text-gray-500 ${selType?.id === type.id ? 'rotate-0' : '-rotate-90'}`}
                    width="10" height="10" viewBox="0 0 10 10" fill="none"
                  >
                    <path d="M2 3.5l3 3 3-3" stroke="currentColor" strokeWidth="1.4"
                      strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>

                  <span className="flex-1 min-w-0">
                    <Editable
                      value={type.label}
                      onSave={label => handleRenameType(type, label)}
                      className="text-sm font-semibold text-gray-900 dark:text-gray-100"
                    />
                  </span>

                  <span className="text-[11px] text-gray-400 whitespace-nowrap flex-shrink-0 dark:text-gray-500">
                    {(type.subtypes || []).length} subtype{(type.subtypes || []).length === 1 ? '' : 's'}
                  </span>

                  <button
                    className="border-none cursor-pointer text-gray-400 bg-gray-100 p-2 rounded-lg flex items-center transition-all flex-shrink-0 opacity-0 group-hover:opacity-100 hover:text-white hover:bg-red-600 dark:text-gray-400 dark:bg-gray-700 dark:hover:text-white dark:hover:bg-red-500"
                    title="Delete type"
                    onClick={e => { e.stopPropagation(); requestDeleteType(type); }}
                  >
                    <svg width="15" height="15" viewBox="0 0 13 13" fill="none">
                      <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                        stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </button>
                </div>

                {/* Subtypes — shown when this type is selected */}
                {selType?.id === type.id && (
                  <div className="bg-gray-50 py-1 pb-2 dark:bg-gray-900">
                    {(type.subtypes || []).length === 0 && (
                      <p className="text-xs text-gray-400 italic px-3.5 py-1.5 pl-7 dark:text-gray-500">No subtypes yet.</p>
                    )}

                    {(type.subtypes || []).map(sub => (
                      <div
                        key={sub.id}
                        className={`group flex items-center gap-1.5 py-1.5 px-3.5 pl-7 cursor-pointer transition-colors ${
                          selSubtype?.id === sub.id ? 'bg-blue-50 dark:bg-blue-500/10' : 'hover:bg-white dark:hover:bg-gray-800'
                        }`}
                      >
                        {/* Click to edit in main panel */}
                        <div className="flex items-center gap-2 flex-1 min-w-0" onClick={() => selectSubtype(sub)}>
                          <svg width="7" height="7" viewBox="0 0 7 7" fill="none" className="flex-shrink-0 opacity-50">
                            <circle cx="3.5" cy="3.5" r="2.5" stroke="currentColor" strokeWidth="1.2"/>
                          </svg>
                          <span className={`text-[13px] font-medium whitespace-nowrap overflow-hidden text-ellipsis ${
                            selSubtype?.id === sub.id ? 'text-blue-700 font-semibold dark:text-blue-400' : 'text-gray-700 dark:text-gray-300'
                          }`}>{sub.label}</span>
                        </div>

                        <div className="flex items-center gap-1 flex-shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
                          {/* FIX: Use button — waits for load before opening modal */}
                          <button
                            className="inline-flex items-center gap-1 text-[11px] font-semibold py-1 px-2 rounded bg-blue-600 text-white border-none cursor-pointer whitespace-nowrap transition-all hover:brightness-110 dark:bg-blue-500"
                            title="Create a checklist using this subtype"
                            onClick={e => {
                              e.stopPropagation();
                              openCreateModal(sub);
                            }}
                          >
                            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                              <rect x="1" y="1" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.2"/>
                              <path d="M3.5 5.5l1.5 1.5 3-3" stroke="currentColor" strokeWidth="1.3"
                                strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                            Use
                          </button>
                          <button
                            className="border-none cursor-pointer text-gray-400 bg-gray-100 p-2 rounded-lg flex items-center transition-all hover:text-white hover:bg-red-600 dark:text-gray-400 dark:bg-gray-700 dark:hover:text-white dark:hover:bg-red-500"
                            title="Delete subtype"
                            onClick={e => { e.stopPropagation(); requestDeleteSubtype(sub); }}
                          >
                            <svg width="15" height="15" viewBox="0 0 13 13" fill="none">
                              <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                                stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          </button>
                        </div>
                      </div>
                    ))}

                    {/* Add subtype */}
                    <form className="flex gap-1.5 py-1.5 px-3.5 pl-7" onSubmit={handleCreateSubtype}>
                      <input
                        className="flex-1 bg-white border text-xs py-1 px-2 dark:bg-gray-800"
                        value={newSub}
                        onChange={e => setNewSub(e.target.value)}
                        placeholder="Add subtype…"
                      />
                      <button
                        type="submit"
                        className="bg-blue-50 border border-blue-600 rounded text-blue-700 font-bold text-base leading-none py-1 px-2.5 cursor-pointer transition-all hover:bg-blue-600 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed dark:bg-blue-500/10 dark:border-blue-500 dark:text-blue-400 dark:hover:bg-blue-500"
                        disabled={creatingSub || !newSub.trim()}
                        title="Add subtype"
                      >
                        {creatingSub ? '…' : '+'}
                      </button>
                    </form>
                    {subErr && <p className="text-xs text-red-600 px-3.5 pb-1.5 pt-1 dark:text-red-400">{subErr}</p>}
                  </div>
                )}
              </div>
            ))}
          </div>
        </aside>

        {/* ══════════════ MAIN PANEL ══════════════ */}
        <main className="flex-1 overflow-y-auto bg-gray-50 dark:bg-gray-900">

          {/* Nothing selected */}
          {!selType && (
            <div className="flex flex-col items-center justify-center gap-3.5 h-full py-[60px] px-8 text-center text-gray-600 dark:text-gray-300">
              <div className="text-[52px] opacity-[0.18] leading-none">◈</div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">Select or create a type</h3>
              <p className="text-[15px] leading-relaxed max-w-[380px]">
                Pick a type from the sidebar, or type a name above and press <strong>+</strong> to create one.
                Then add subtypes, phases, and questions.
              </p>
            </div>
          )}

          {/* Type selected, no subtype */}
          {selType && !selSubtype && !loadingSub && (
            <div className="p-5 sm:px-8 pt-7 pb-16 max-w-[1200px]">
              <div className="flex items-start justify-between gap-4 mb-7 pb-5 border-b border-gray-200 dark:border-gray-700">
                <div>
                  <h2 className="text-[22px] font-bold text-gray-900 mb-1 dark:text-gray-100">{selType.label}</h2>
                  <p className="text-sm text-gray-600 dark:text-gray-300">
                    {(selType.subtypes || []).length} subtype{(selType.subtypes || []).length !== 1 ? 's' : ''}
                    {' · '}Click a subtype in the sidebar to edit its phases and questions
                  </p>
                </div>
              </div>
              <div className="mb-5 max-w-[520px]">
                <StandardFeatureToggle type={selType} onUpdated={(t) => {
                  setSelType(prev => ({ ...prev, features: t.features }));
                  setTypes(prev => prev.map(x => x.id === t.id ? { ...x, features: t.features } : x));
                }} />
              </div>

              {(selType.subtypes || []).length === 0 ? (
                <div className="flex items-start gap-2.5 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3.5 text-sm text-gray-600 leading-relaxed mb-6 dark:bg-blue-500/10 dark:border-blue-400/20 dark:text-gray-300">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="text-blue-600 flex-shrink-0 mt-0.5 dark:text-blue-400">
                    <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.3"/>
                    <path d="M8 7v5M8 5v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                  Use the <strong className="text-gray-900 dark:text-gray-100">+ Add subtype</strong> field in the sidebar to add your first subtype.
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {(selType.subtypes || []).map(sub => (
                    <div key={sub.id} className="flex items-center justify-between gap-4 bg-white border border-gray-200 rounded-lg px-5 py-4 cursor-pointer transition-all shadow-sm hover:border-blue-600 hover:bg-blue-50 dark:bg-gray-800 dark:border-gray-700 dark:shadow-none dark:hover:border-blue-500 dark:hover:bg-blue-500/10" onClick={() => selectSubtype(sub)}>
                      <div className="text-base font-semibold text-gray-900 dark:text-gray-100">{sub.label}</div>
                      <div className="flex gap-2 flex-shrink-0">
                        {/* FIX: load full data before opening modal */}
                        <button
                          className="btn-primary text-[13px] py-2 px-3.5"
                          onClick={e => { e.stopPropagation(); openCreateModal(sub); }}
                        >
                          Create Checklist →
                        </button>
                        <button
                          className="btn-secondary text-[13px] py-1.5 px-3"
                          onClick={e => { e.stopPropagation(); selectSubtype(sub); }}
                        >
                          Edit →
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Loading subtype */}
          {loadingSub && (
            <div className="flex flex-col items-center justify-center gap-3.5 h-full py-[60px] px-8 text-center text-gray-600 dark:text-gray-300">
              <div className="spinner w-7 h-7 border-[3px]" />
              <p>Loading subtype…</p>
            </div>
          )}

          {/* Subtype selected — phases & questions */}
          {selSubtype && !loadingSub && (
            <div className="p-5 sm:px-8 pt-7 pb-16 max-w-[1200px]">

              {/* Header */}
              <div className="flex items-start justify-between gap-4 mb-7 pb-5 border-b border-gray-200 dark:border-gray-700">
                <div>
                  <p className="flex items-center gap-1.5 text-[13px] text-gray-400 mb-1.5 dark:text-gray-500">
                    <span className="text-gray-600 font-medium dark:text-gray-300">{selType?.label}</span>
                    <span className="text-gray-400 dark:text-gray-500">›</span>
                    <Editable
                      value={selSubtype.label}
                      onSave={handleRenameSubtype}
                      className="text-[15px] font-bold text-gray-900 dark:text-gray-100"
                    />
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-gray-400 tracking-wide dark:text-gray-500">
                      {(selSubtype.phases || []).length} phase{(selSubtype.phases || []).length !== 1 ? 's' : ''}
                    </span>
                    <span className="text-gray-300 dark:text-gray-700">·</span>
                    <span className="font-mono text-xs text-gray-400 tracking-wide dark:text-gray-500">{totalQs} question{totalQs !== 1 ? 's' : ''}</span>
                    {totalQs > 0 && <span className="font-mono text-xs tracking-wide text-emerald-600 font-semibold dark:text-emerald-400">● Ready to use</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {/* Import Excel / CSV */}
                  <button
                    className="inline-flex items-center gap-1.5 text-sm py-2.5 px-[14px] whitespace-nowrap bg-emerald-600 hover:bg-emerald-700 text-white border-none rounded-lg font-semibold cursor-pointer transition-colors dark:bg-emerald-600 dark:hover:bg-emerald-700"
                    title="Bulk-import phases, requirements & questions from an Excel or CSV file"
                    onClick={() => setImportModal(true)}
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                      <rect x="1" y="1" width="11" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3"/>
                      <path d="M4 6.5h5M6.5 4v5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                    </svg>
                    Import Excel
                  </button>
                  {/* Create Checklist */}
                  <button
                    className="btn-primary text-sm py-2.5 px-[18px] whitespace-nowrap inline-flex items-center gap-1.5"
                    onClick={() => selSubtype && createChecklist(selSubtype, selType?.label || '')}
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                      <rect x="1.5" y="1.5" width="10" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.4"/>
                      <path d="M4 6.5l2 2 3.5-3.5" stroke="currentColor" strokeWidth="1.5"
                        strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    Create Checklist
                  </button>
                </div>
              </div>

              {/* Empty hint */}
              {(selSubtype.phases || []).length === 0 && (
                <div className="flex items-start gap-2.5 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3.5 text-sm text-gray-600 leading-relaxed mb-6 dark:bg-blue-500/10 dark:border-blue-400/20 dark:text-gray-300">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="text-blue-600 flex-shrink-0 mt-0.5 dark:text-blue-400">
                    <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.3"/>
                    <path d="M8 7v5M8 5v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  </svg>
                  Add a phase below, then add questions to each phase.
                </div>
              )}

              {/* Phases */}
              {(selSubtype.phases || []).map((phase, pi) => (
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
                      <div key={q.id} className={`flex items-start justify-between gap-3 px-3.5 py-3 border border-gray-200 rounded mb-1.5 bg-gray-50 transition-colors hover:border-gray-300 dark:border-gray-700 dark:bg-gray-900 dark:hover:border-gray-600 ${q.is_active === false ? 'opacity-60' : ''}`}>
                        <div className="flex gap-2.5 flex-1 min-w-0 items-start">
                          <span className="font-mono text-[10px] font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded flex-shrink-0 mt-0.5 dark:text-blue-400 dark:bg-blue-500/10">{q.ref || `${pi + 1}.${qi + 1}`}</span>
                          <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                            <span className="text-[15px] font-bold text-gray-900 dark:text-gray-100">{q.title}
                              {q.is_active === false && <span className="ml-2 align-middle text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400" data-testid="retired-badge">Retired</span>}
                            </span>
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
                            title={q.is_active === false ? 'Restore question' : 'Retire question'}
                            onClick={() => handleRetireQuestion(phase, q)}
                          >
                            {q.is_active === false ? <span className="text-[11px] font-semibold">Restore</span> : (
                            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                              <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                                stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>)}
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
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={creatingPh || !newPhase.trim()}
                >
                  {creatingPh ? 'Adding…' : 'Add Phase'}
                </button>
              </form>
              {phaseErr && <p className="text-xs text-red-600 px-3.5 pb-1.5 pt-1 dark:text-red-400">{phaseErr}</p>}
            </div>
          )}
        </main>
      </div>

      {/* ── Modals ────────────────────────────────────────── */}

      {/* Excel import modal */}
      {importModal && selSubtype && (
        <ExcelImportModal
          subtype={selSubtype}
          onClose={() => setImportModal(false)}
          onImported={handleImportExcel}
        />
      )}

      {/* Question modal */}
      {qModal && (
        <QuestionModal
          question={qModal === 'new' ? null : qModal}
          phaseLabel={selPhase?.label}
          onSave={qModal === 'new' ? handleAddQuestion : handleEditQuestion}
          onClose={() => setQModal(null)}
        />
      )}

      {/* Type-to-confirm delete modal — header or subheader */}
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

      {/* Checklist creation handled via /create route */}
    </>
  );
}

// ─────────────────────────────────────────────────────────
//  Standalone page — full-viewport layout, used by the /type-builder route
// ─────────────────────────────────────────────────────────
export default function TypeBuilder() {
  return (
    <div className="page">
      <Navbar title="Type Builder" />
      <TypeBuilderPanel />
    </div>
  );
}
