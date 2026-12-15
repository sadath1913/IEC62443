/**
 * AuditSummary.jsx — Comprehensive audit analytics + backend report export
 *
 * Features:
 *  • Overall KPIs, weighted score, rating
 *  • Compliance distribution (donut), bar chart, gauge
 *  • Phase-wise score comparison + compliance breakdown
 *  • Question-wise table with score contribution
 *  • Top risk / lowest scoring questions
 *  • Export PDF / Excel via the backend report service (job queue + download)
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';

import Navbar from '../components/Navbar';
import HelpTip from '../components/HelpTip';
import AuditProgress from '../components/AuditProgress';
import { HELP } from '../content/guidance';
import api, { apiErrMsg } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import {
  computeAuditSummary,
  complianceColor,
  ratingFromScore,
  fmt,
} from '../utils/scoring';

// ─── Small SVG chart primitives (no extra deps) ───────────────────────────
function Donut({ data, size = 180, thickness = 28 }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <g transform={`translate(${size/2},${size/2}) rotate(-90)`}>
        <circle r={r} fill="none" stroke="rgba(148,163,184,.18)" strokeWidth={thickness} />
        {data.map((d, i) => {
          const frac = d.value / total;
          const dash = frac * c;
          const el = (
            <circle key={i} r={r} fill="none" stroke={d.color}
              strokeWidth={thickness}
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={-offset}
              strokeLinecap="butt" />
          );
          offset += dash;
          return el;
        })}
      </g>
      <text x="50%" y="48%" textAnchor="middle" className="text-[26px] font-extrabold fill-slate-900">
        {data.reduce((s,d)=>s+d.value,0)}
      </text>
      <text x="50%" y="62%" textAnchor="middle" className="text-[10px] font-semibold tracking-[.08em] fill-slate-500">Questions</text>
    </svg>
  );
}

function Gauge({ pct, size = 200, label = 'Audit Score' }) {
  const r = size / 2 - 18;
  const cx = size / 2, cy = size / 2 + 14;
  const start = Math.PI, end = 0;
  const arc = (p) => {
    const clamped = Math.max(0, Math.min(100, Number(p) || 0));
    const ang = start + (end - start) * (clamped / 100);
    // SVG y grows downward, so subtract to keep the arc on the upper half
    return { x: cx + r * Math.cos(ang), y: cy - r * Math.sin(ang) };
  };
  const b = arc(pct);
  const rating = ratingFromScore(pct);
  return (
    <svg style={{ display: 'block', margin: '0 auto' }} width={size} height={size * 0.72} viewBox={`0 0 ${size} ${size * 0.72}`}>
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none" stroke="rgba(148,163,184,.18)" strokeWidth="18" strokeLinecap="round" />
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${b.x} ${b.y}`}
        fill="none" stroke={rating.color} strokeWidth="18" strokeLinecap="round" />
      <text x={cx} y={cy - 4} textAnchor="middle" fontSize="28" fontWeight="800" fill="#0f172a">{fmt(pct, 1)}%</text>
      <text x={cx} y={cy + 18} textAnchor="middle" fontSize="12" fontWeight="700" letterSpacing="0.7" fill={rating.color}>
        {rating.label}
      </text>
    </svg>
  );
}

// Points per phase on one shared scale: light track = points available, fill = points earned.
function PointsBar({ items }) {
  const m = Math.max(1e-9, ...items.map(i => i.total || 0));
  return (
    <div className="flex flex-col gap-2">
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-[130px_1fr_96px] gap-2.5 items-center text-xs">
          <div className="text-slate-800 whitespace-nowrap overflow-hidden text-ellipsis" title={it.label}>{it.label}</div>
          <div className="h-2.5 rounded-md overflow-hidden">
            <div className="h-full bg-slate-200 rounded-md overflow-hidden" style={{ width: `${(it.total / m) * 100}%` }}
              title={`${fmt(it.earned, 1)} of ${fmt(it.total, 1)} points`}>
              <div className="h-full rounded-md transition-[width] duration-400 ease-out"
                style={{ width: it.total > 0 ? `${(it.earned / it.total) * 100}%` : '0%', background: it.color }} />
            </div>
          </div>
          <div className="font-bold text-slate-900 text-right whitespace-nowrap">
            {it.total > 0 ? <>{fmt(it.earned, 1)} <span className="font-medium text-slate-500">/ {fmt(it.total, 1)} pts</span></> : '—'}
          </div>
        </div>
      ))}
    </div>
  );
}

function HBar({ items, max, fmtVal = v => `${fmt(v,1)}%` }) {
  const nums = items.map(i => i.value).filter(v => v != null);
  const m = max || Math.max(1, ...nums);
  return (
    <div className="flex flex-col gap-2">
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-[130px_1fr_60px] gap-2.5 items-center text-xs">
          <div className="text-slate-800 whitespace-nowrap overflow-hidden text-ellipsis" title={it.label}>{it.label}</div>
          <div className="h-2.5 bg-slate-100 rounded-md overflow-hidden">
            <div className="h-full rounded-md transition-[width] duration-400 ease-out"
              style={{ width: `${((it.value ?? 0) / m) * 100}%`, background: it.color || '#3B82F6' }} />
          </div>
          <div className="font-bold text-slate-900 text-right">{it.value == null ? '—' : fmtVal(it.value)}</div>
        </div>
      ))}
    </div>
  );
}

// Compliance trend across audits of the same company / site / standard (oldest → newest).
// `points` = [{audit_id, cycle, date, compliance_pct}], `currentId` highlights this audit.
function TrendChart({ points, currentId }) {
  const W = 520, H = 220, L = 44, R = 24, T = 20, B = 40;
  const vals = points.map(p => p.compliance_pct);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 15) / 10) * 10);
  const hi = 100;
  const x = i => (points.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (points.length - 1));
  const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [];
  for (let v = lo; v <= hi; v += 20) ticks.push(v);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
      aria-label={`Compliance trend: ${points.map(p => `${p.cycle} ${fmt(p.compliance_pct, 1)}%`).join(', ')}`}>
      {ticks.map(v => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#E2E8F0" />
          <text x={L - 8} y={y(v) + 4} fontSize="11" fill="#94A3B8" textAnchor="end">{v}%</text>
        </g>
      ))}
      <polyline fill="none" stroke="#2563EB" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"
        points={points.map((p, i) => `${x(i)},${y(p.compliance_pct)}`).join(' ')} />
      {points.map((p, i) => {
        const cur = String(p.audit_id) === String(currentId);
        return (
          <g key={p.audit_id}>
            <circle cx={x(i)} cy={y(p.compliance_pct)} r={cur ? 8 : 6} fill={cur ? '#fff' : '#2563EB'} stroke="#2563EB" strokeWidth={cur ? 4 : 0} />
            <text x={x(i)} y={y(p.compliance_pct) - 14} fontSize="12" fontWeight="700" fill="#0F172A" textAnchor="middle">{fmt(p.compliance_pct, 1)}%</text>
            <text x={x(i)} y={H - 14} fontSize="11" fill="#64748B" textAnchor="middle">{p.cycle}</text>
          </g>
        );
      })}
    </svg>
  );
}

// ─── Maturity panel (Phase 1 ML) ───────────────────────────────────────────
// Colour-blind-safe palette (Okabe–Ito inspired) — numbers always shown,
// never colour alone.
const ML_COLORS = { 0: '#999999', 1: '#56B4E9', 2: '#009E73', 3: '#E69F00', 4: '#0072B2' };

function MaturityPanel({ maturity }) {
  const total = maturity.total || {};
  const headline = maturity.complete && maturity.overall_ml_weakest_link != null
    ? `Overall ML (weakest link): ML${maturity.overall_ml_weakest_link}`
    : `Incomplete — ${total.assessed ?? 0} of ${total.applicable ?? 0} applicable requirements assessed`;
  const gaps = [...(maturity.gaps || [])].sort((a, b) => (a.gap - b.gap) || String(a.requirement_label || '').localeCompare(String(b.requirement_label || '')));
  const counts = total.counts || {};
  const maxCount = Math.max(1, ...[0, 1, 2, 3, 4].map(l => counts[String(l)] || 0));
  return (
    <section className="mt-7">
      <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
        <span className="w-1 h-[18px] bg-violet-500 rounded-sm flex-shrink-0" />Maturity (ML)
        <HelpTip title={HELP.ml.title} body={HELP.ml.body} more={HELP.ml.more} />
        <HelpTip title={HELP.weakestLink.title} body={HELP.weakestLink.body} more={HELP.weakestLink.more} label="Help: weakest link" />
      </h3>
      <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
        <div className="text-sm font-bold text-slate-900">{headline}</div>
        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
          Per-requirement ML0–ML4, evidence-gated (ML2 procedure · ML3 record · ML4 metric). N/A excluded.
          {total.na ? ` ${total.na} N/A excluded.` : ''} ML never feeds into Compliance %.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">
          {[0, 1, 2, 3, 4].map(l => (
            <div key={l} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center">
              <div className="text-xl font-extrabold" style={{ color: ML_COLORS[l] }}>{counts[String(l)] ?? 0}</div>
              <div className="text-[10px] font-semibold tracking-[.06em] uppercase text-slate-500">ML{l}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 mt-3" role="img" aria-label="ML distribution">
          {[0, 1, 2, 3, 4].map(l => (
            <div key={l} className="grid grid-cols-[44px_1fr_44px] gap-2 items-center text-xs">
              <div className="font-bold text-slate-700">ML{l}</div>
              <div className="h-2.5 bg-slate-100 rounded-md overflow-hidden">
                <div className="h-full rounded-md" style={{ width: `${((counts[String(l)] || 0) / maxCount) * 100}%`, background: ML_COLORS[l] }} />
              </div>
              <div className="font-bold text-slate-900 text-right">{counts[String(l)] || 0}</div>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto mt-4">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                {['Phase', 'Mean', 'Min', 'Assessed', '% at/above target'].map(h => (
                  <th key={h} className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(maturity.per_phase || []).map(p => (
                <tr key={p.phase_id} className="hover:bg-slate-50">
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{p.phase_label}</td>
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{p.mean ?? '—'}</td>
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{p.min ?? '—'}</td>
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{p.assessed}/{p.applicable}</td>
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{p.pct_at_or_above_target == null ? '—' : `${p.pct_at_or_above_target}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {gaps.length > 0 && (
          <>
            <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mt-4 mb-2">Gap table (largest gap first)</h4>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    {['Requirement', 'Phase', 'ML', 'Target', 'Gap'].map(h => (
                      <th key={h} className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {gaps.slice(0, 25).map((g, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="p-2.5 border-b border-slate-100 text-slate-800">{g.requirement_label}</td>
                      <td className="p-2.5 border-b border-slate-100 text-slate-800">{g.phase_label}</td>
                      <td className="p-2.5 border-b border-slate-100 font-bold" style={{ color: ML_COLORS[g.achieved] }}>{g.achieved}</td>
                      <td className="p-2.5 border-b border-slate-100 text-slate-800">{g.target}</td>
                      <td className={`p-2.5 border-b border-slate-100 font-bold ${g.gap < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{g.gap > 0 ? `+${g.gap}` : g.gap}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

// ─── Security Level panel (Phase 2 SL) ─────────────────────────────────────
// Hand-rolled SVG radar (7 axes, 0–4), no chart deps. The per-FR table
// below carries the same numbers so the chart is accessible (never colour
// or shape alone).
const SL_T_COLOR = '#3B82F6';
const SL_A_COLOR = '#009E73';
const SL_C_COLOR = '#E69F00';

function SlRadar({ slT, slA, slC, size = 260 }) {
  const cx = size / 2, cy = size / 2;
  const R = size / 2 - 34;
  const pt = (i, v) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 7;
    const r = (Math.max(0, v || 0) / 4) * R;
    return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
  };
  const poly = (vec) => vec.map((v, i) => pt(i, v == null ? 0 : v).join(',')).join(' ');
  const hasC = (slC || []).some(v => v != null);
  const t = [1, 2, 3, 4, 5, 6, 7].map(fr => (slT || {})[`FR${fr}`]);
  const a = [1, 2, 3, 4, 5, 6, 7].map(fr => (slA || {})[`FR${fr}`]);
  const c = [1, 2, 3, 4, 5, 6, 7].map(fr => (slC || {})[`FR${fr}`]);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
      aria-label="Radar chart comparing SL target, achieved and capability across FR1 to FR7">
      {[1, 2, 3, 4].map(level => (
        <polygon key={level} points={poly([level, level, level, level, level, level, level])}
          fill="none" stroke="#CBD5E1" strokeWidth="1" />
      ))}
      {[1, 2, 3, 4, 5, 6, 7].map(fr => {
        const [x, y] = pt(fr - 1, 4);
        const [lx, ly] = pt(fr - 1, 4.9);
        return (
          <g key={fr}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="#E2E8F0" strokeWidth="1" />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
              className="fill-slate-700" fontSize="10" fontWeight="700">FR{fr}</text>
          </g>
        );
      })}
      <polygon points={poly(t)} fill={`${SL_T_COLOR}22`} stroke={SL_T_COLOR} strokeWidth="2" />
      {hasC && (
        <polygon points={poly(c)} fill="none" stroke={SL_C_COLOR} strokeWidth="1.5" strokeDasharray="5 3" />
      )}
      <polygon points={poly(a)} fill={`${SL_A_COLOR}30`} stroke={SL_A_COLOR} strokeWidth="2" />
      {[1, 2, 3, 4, 5, 6, 7].map(fr => {
        const v = a[fr - 1];
        if (v == null) return null;
        const [x, y] = pt(fr - 1, v);
        return <circle key={fr} cx={x} cy={y} r="3" fill={SL_A_COLOR} />;
      })}
    </svg>
  );
}

function SlPanel({ securityLevel }) {
  const sl = securityLevel;
  const zone = sl.zone || {};
  const perFr = sl.per_fr || [];
  const verdict = sl.meets_target;
  const hasC = perFr.some(e => e.sl_c != null);
  return (
    <section className="mt-7">
      <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
        <span className="w-1 h-[18px] bg-teal-500 rounded-sm flex-shrink-0" />Security Level (SL)
        <HelpTip title={HELP.sl.title} body={HELP.sl.body} more={HELP.sl.more} />
        <HelpTip title={HELP.gap.title} body={HELP.gap.body} more={HELP.gap.more} label="Help: gap" />
      </h3>
      <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="text-sm font-bold text-slate-900">
            {zone.name || 'Zone'} {zone.kind ? <span className="font-normal text-slate-500">({zone.kind})</span> : null}
          </div>
          <span className={`inline-block py-1 px-3 rounded-full text-white text-[11px] font-bold tracking-[.04em] uppercase`}
            style={{ background: verdict ? '#009E73' : '#DC2626' }}>
            {verdict ? 'Meets SL-T' : 'Does not meet SL-T'}
          </span>
          {sl.lowest_fr_sl_a != null && (
            <span className="text-xs text-slate-500">Lowest achieved FR (SL-A): <strong className="text-slate-900">SL{sl.lowest_fr_sl_a}</strong> (convenience scalar only)</span>
          )}
        </div>
        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
          SL-T (target, 3-2 risk assessment) vs SL-A (achieved){hasC ? ' vs SL-C (declared capability)' : ''} per
          Foundational Requirement. Level s holds iff every SR/RE with Min SL ≤ s is fully met (Yes; Partially/unanswered = not met; N/A excluded).
        </p>
        <div className="flex flex-col md:flex-row gap-5 items-center mt-3">
          <SlRadar slT={sl.sl_t} slA={sl.sl_a} slC={sl.sl_c} />
          <ul className="list-none p-0 m-0 flex flex-col gap-1.5 text-xs">
            <li className="flex items-center gap-2 text-slate-800">
              <i className="w-3 h-2.5 rounded-sm inline-block" style={{ background: SL_T_COLOR }} />
              SL-T target {Object.entries(sl.sl_t || {}).filter(([, v]) => v != null).map(([k, v]) => `${k}:${v}`).join(' ') || '—'}
            </li>
            <li className="flex items-center gap-2 text-slate-800">
              <i className="w-3 h-2.5 rounded-sm inline-block" style={{ background: SL_A_COLOR }} />
              SL-A achieved {Object.entries(sl.sl_a || {}).filter(([, v]) => v != null).map(([k, v]) => `${k}:${v}`).join(' ') || '—'}
            </li>
            {hasC && (
              <li className="flex items-center gap-2 text-slate-800">
                <i className="w-3 h-2.5 rounded-sm inline-block border border-dashed" style={{ borderColor: SL_C_COLOR, background: '#FEF3C7' }} />
                SL-C capability {Object.entries(sl.sl_c || {}).filter(([, v]) => v != null).map(([k, v]) => `${k}:${v}`).join(' ')}
              </li>
            )}
          </ul>
        </div>
        <div className="overflow-x-auto mt-4">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                {['FR', 'SL-T', 'SL-A', 'Gap', 'Blocking requirements'].map(h => (
                  <th key={h} className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {perFr.map(e => (
                <tr key={e.fr} className="hover:bg-slate-50">
                  <td className="p-2.5 border-b border-slate-100 text-slate-800" title={e.name}>
                    <strong>{e.short}</strong>
                  </td>
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{e.sl_t ?? '—'}</td>
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{e.sl_a ?? '—'}</td>
                  <td className={`p-2.5 border-b border-slate-100 font-bold ${
                    typeof e.gap === 'number' ? (e.gap > 0 ? 'text-red-600' : 'text-emerald-600') : 'text-slate-500'}`}>
                    {typeof e.gap === 'number' ? (e.gap > 0 ? `+${e.gap} shortfall` : e.gap === 0 ? '0 met' : `${e.gap}`) : (e.gap || '—')}
                  </td>
                  <td className="p-2.5 border-b border-slate-100 text-slate-600 max-w-[280px]">
                    {(e.blocking || []).length ? e.blocking.join(', ') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(sl.warnings || []).length > 0 && (
          <ul className="mt-3 flex flex-col gap-1 text-[11px] text-amber-700">
            {(sl.warnings || []).map((w, i) => <li key={i}>⚠ {w}</li>)}
          </ul>
        )}
      </div>
    </section>
  );
}

function gapCellStyle(gap) {
  if (typeof gap !== 'number') return 'bg-slate-100 text-slate-400';
  if (gap > 0) return 'bg-red-500/15 text-red-700';
  if (gap === 0) return 'bg-emerald-500/15 text-emerald-700';
  return 'bg-emerald-500/25 text-emerald-800';
}

function SlHeatGrid({ checklist, assessment }) {
  const group = checklist?.audit_group;
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!group || !assessment?.security_level) { setRows(null); return; }
    let alive = true;
    (async () => {
      try {
        const list = (await api.get('/checklists/', { params: { audit_group: group } })).data;
        const items = Array.isArray(list) ? list : (list?.results || []);
        const out = [];
        for (const item of items) {
          try {
            // eslint-disable-next-line no-await-in-loop
            const a = (await api.get(`/checklists/${item.id}/assessment/`)).data;
            if (!alive) return;
            if (a?.security_level) {
              out.push({
                id: item.id,
                title: item.title,
                zone: a.security_level.zone || {},
                gap: a.security_level.gap || {},
              });
            }
          } catch { /* sibling unreadable — skip */ }
        }
        if (alive) setRows(out);
      } catch {
        if (alive) setRows([]);
      }
    })();
    return () => { alive = false; };
  }, [group, assessment]);
  if (!assessment?.security_level || !group) return null;
  if (rows === null) {
    return (
      <section className="mt-7">
        <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
          <span className="w-1 h-[18px] bg-teal-500 rounded-sm flex-shrink-0" />Zones × FR gap overview
        </h3>
        <div className="bg-white border border-slate-200 rounded-xl p-[18px] text-xs text-slate-500">Loading zone overview…</div>
      </section>
    );
  }
  if (rows.length <= 1) return null;
  const frs = [1, 2, 3, 4, 5, 6, 7];
  return (
    <section className="mt-7">
      <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
        <span className="w-1 h-[18px] bg-teal-500 rounded-sm flex-shrink-0" />Zones × FR gap overview
      </h3>
      <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
        <p className="text-[11px] text-slate-500 mb-3">Gap = SL-T − SL-A per zone/conduit (positive = shortfall). One row per SL checklist in this audit group.</p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Zone / conduit</th>
                {frs.map(fr => (
                  <th key={fr} className="bg-slate-50 text-center font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">FR{fr}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="p-2.5 border-b border-slate-100 text-slate-800">{r.zone.name || r.title}</td>
                  {frs.map(fr => {
                    const g = r.gap[`FR${fr}`];
                    return (
                      <td key={fr} className="p-1.5 border-b border-slate-100 text-center">
                        <span className={`inline-block min-w-[38px] px-1.5 py-1 rounded font-bold ${gapCellStyle(g)}`}
                          title={typeof g === 'number' ? `Gap ${g > 0 ? '+' : ''}${g}` : (g || 'no target')}>
                          {typeof g === 'number' ? `${g > 0 ? '+' : ''}${g}` : '—'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ─── Structured PDF report (jsPDF) ────────────────────────────────────────

// ─── Executive Summary PDF (KPIs, distributions, phase comparison) ────────
// Used by the "Download PDF" button on the Audit Summary page (see summary.pdf).



export default function AuditSummary() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAdmin, isSuperAdmin, isAuditor } = useAuth();
  // Export is role-based: superadmin, admin and auditor may export;
  // viewers never (backend enforces the same rule + per-audit visibility).
  const canExportReport = isAdmin || isSuperAdmin || isAuditor;
  const [searchParams] = useSearchParams();
  // download=pdf|xlsx auto-exports the backend report (from ViewAudits "Report" button)
  const downloadMode = searchParams.get('download');           // 'pdf' | 'xlsx' | 'detailed' | null
  const autoDownload = !!downloadMode;

  const [checklist, setChecklist] = useState(null);
  const [subtype,   setSubtype]   = useState(null);
  const [assessment, setAssessment] = useState(null);
  const [findingsCount, setFindingsCount] = useState(null);
  useEffect(() => {
    api.get(`/checklists/${id}/findings/`).then(r => setFindingsCount((r.data || []).length)).catch(() => setFindingsCount(null));
  }, [id]);
  // Compliance trend across audits (reuses the dashboard's per-company/site/standard series).
  const [trend, setTrend] = useState(undefined);   // undefined = loading, null = none, object = series
  useEffect(() => {
    let alive = true;
    api.get('/dashboard/')
      .then(r => {
        if (!alive) return;
        const series = (r.data?.trend || []).find(t => (t.points || []).some(pt => String(pt.audit_id) === String(id)));
        setTrend(series || null);
      })
      .catch(() => { if (alive) setTrend(null); });
    return () => { alive = false; };
  }, [id]);
  const [loading,   setLoading]   = useState(true);
  const [err,       setErr]       = useState('');
  const [exporting, setExporting] = useState('');
  const [exportErr, setExportErr] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const cl = (await api.get(`/checklists/${id}/`)).data;
        if (!alive) return;
        setChecklist(cl);
        if (cl.subtype_obj) {
          const st = (await api.get(`/subtypes/${cl.subtype_obj}/`)).data;
          if (!alive) return;
          setSubtype(st);
        } else {
          setSubtype({ phases: [] });
        }
        // Phase 1 (ML): backend assessment carries the additive `maturity` key
        // when the standard has ml_enabled. Fail-open: summary works without it.
        try {
          const a = (await api.get(`/checklists/${id}/assessment/`)).data;
          if (alive) setAssessment(a);
        } catch { /* keep compliance-only view */ }
      } catch (e) {
        if (alive) setErr(apiErrMsg(e));
      } finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [id]);

  // Phase 2 (SL): live refresh when the zone or answers change elsewhere.
  useEffect(() => {
    const onChanged = (e) => {
      const cid = e?.detail?.checklist_id;
      if (cid != null && String(cid) !== String(id)) {
        const ids = e?.detail?.checklist_ids;
        if (!Array.isArray(ids) || !ids.map(String).includes(String(id))) return;
      }
      api.get(`/checklists/${id}/assessment/`)
        .then(r => setAssessment(r.data))
        .catch(() => {});
    };
    window.addEventListener('icat:audit-changed', onChanged);
    return () => window.removeEventListener('icat:audit-changed', onChanged);
  }, [id]);

  const summary = useMemo(
    () => subtype ? computeAuditSummary(subtype, checklist?.responses || {}) : null,
    [subtype, checklist]
  );

  const triggeredRef = useRef(false);
  const summaryRef = useRef(null);
  useEffect(() => {
    if (autoDownload && checklist && !triggeredRef.current && canExportReport) {
      triggeredRef.current = true;
      // Auto-export from ViewAudits → backend PDF (legacy modes map to PDF).
      setTimeout(() => exportReport(downloadMode === 'xlsx' ? 'xlsx' : 'pdf'), 800);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoDownload, checklist, downloadMode]);

  // Export via the backend report service: queue job → poll → download file.
  // PDF = the Audit Summary page itself: the on-screen report card is captured and paginated into an A4 PDF,
  // so the download looks exactly like what is shown (gauge, charts, tables).
  const exportSummaryPdf = async () => {
    const el = summaryRef.current;
    if (!el) throw new Error('Summary is not ready yet.');
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
    const scale = 2;
    // Page breaks are preferred just before a <section> so headings/tables are not cut in half.
    const elTop = el.getBoundingClientRect().top;
    const breaks = [...el.querySelectorAll('section')].map(s => Math.round((s.getBoundingClientRect().top - elTop) * scale));
    // Inline SVG charts (gauge, donut) are rasterised to PNG first and swapped in as <img> in the capture clone,
    // because html2canvas does not draw every inline SVG reliably.
    const origSvgs = [...el.querySelectorAll('svg')];
    const pngs = await Promise.all(origSvgs.map(o => new Promise(resolve => {
      try {
        const r = o.getBoundingClientRect();
        const copy = o.cloneNode(true);
        copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        copy.setAttribute('width', String(r.width)); copy.setAttribute('height', String(r.height));
        copy.setAttribute('font-family', 'Helvetica, Arial, sans-serif');
        const im = new Image();
        im.onload = () => {
          const c = document.createElement('canvas');
          c.width = Math.round(r.width * 3); c.height = Math.round(r.height * 3);
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          resolve({ url: c.toDataURL('image/png'), w: r.width, h: r.height });
        };
        im.onerror = () => resolve(null);
        im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
      } catch { resolve(null); }
    })));
    const canvas = await html2canvas(el, {
      scale, backgroundColor: '#ffffff', useCORS: true, logging: false,
      onclone: (doc) => {
        const cloneRoot = doc.querySelector('[data-summary-root]');
        if (!cloneRoot) return;
        // html2canvas mis-positions letter-spaced text; drop tracking in the capture only.
        const st = doc.createElement('style');
        st.textContent = '[data-summary-root] *{letter-spacing:normal !important}';
        doc.head.appendChild(st);
        [...cloneRoot.querySelectorAll('svg')].forEach((svg, k) => {
          const png = pngs[k]; if (!png) return;
          const img = doc.createElement('img');
          img.src = png.url;
          img.style.cssText = `display:block;margin:0 auto;width:${png.w}px;height:${png.h}px`;
          svg.parentNode.replaceChild(img, svg);
        });
      },
    });
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 24;
    const drawW = pageW - margin * 2;
    const ratio = drawW / canvas.width;                       // canvas px → pt
    const sliceH = Math.floor((pageH - margin * 2) / ratio);  // canvas px per page
    let y = 0, page = 0;
    while (y < canvas.height - 2) {
      let end = Math.min(y + sliceH, canvas.height);
      if (end < canvas.height) {
        const cand = breaks.filter(b => b > y + sliceH * 0.35 && b <= end).pop();
        if (cand) end = cand;
      }
      const slice = document.createElement('canvas');
      slice.width = canvas.width; slice.height = end - y;
      const ctx = slice.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, y, canvas.width, end - y, 0, 0, canvas.width, end - y);
      if (page > 0) pdf.addPage();
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, drawW, (end - y) * ratio);
      y = end; page += 1;
    }
    const safe = String(checklist.title || 'audit').replace(/[^a-z0-9\-_]+/gi, '_');
    pdf.save(`${safe}_audit_summary.pdf`);
  };

  const exportReport = async (fmt = 'pdf') => {
    if (!checklist || exporting) return;
    setExporting(fmt); setExportErr('');
    try {
      if (fmt === 'pdf') { await exportSummaryPdf(); return; }
      const q = await api.post('/reports/generate/', { checklist_id: Number(id), format: fmt });
      const jobId = q.data.id;
      const ext = fmt === 'xlsx' ? 'xlsx' : 'pdf';
      const safe = String(checklist.title || 'audit').replace(/[^a-z0-9\-_]+/gi, '_');
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 2000));
        const j = (await api.get(`/jobs/${jobId}/`)).data;
        if (j.status === 'SUCCESS') {
          const res = await api.get(`/jobs/${jobId}/download/`, { responseType: 'blob' });
          const url = window.URL.createObjectURL(new Blob([res.data]));
          const a = document.createElement('a');
          a.href = url;
          a.download = `${safe}_audit_report.${ext}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.URL.revokeObjectURL(url);
          return;
        }
        if (j.status === 'FAILED') throw new Error(j.error_message || j.progress_note || 'Report generation failed.');
      }
      throw new Error('Report is taking too long — check Jobs and retry.');
    } catch (e) {
      setExportErr(apiErrMsg(e) || 'Report export failed.');
    } finally {
      setExporting('');
    }
  };


  if (loading) {
    return (
      <div className="page">
        <Navbar title="Audit Summary" />
        <div className="content"><div className="p-10 text-center text-gray-400 dark:text-gray-500">Loading audit summary…</div></div>
      </div>
    );
  }
  if (err) {
    return (
      <div className="page">
        <Navbar title="Audit Summary" />
        <div className="content"><div className="p-10 text-center text-red-600 dark:text-red-400">{err}</div></div>
      </div>
    );
  }
  if (!summary) return null;

  const { stats } = summary;
  const donutData = [
    { label: 'Compliant',          value: stats.compliant,     color: '#10B981' },
    { label: 'Partially Compliant',value: stats.partial,       color: '#F59E0B' },
    { label: 'Non-Compliant',      value: stats.noncompliant,  color: '#EF4444' },
    { label: 'Not Applicable',     value: stats.notApplicable, color: '#6B7280' },
    { label: 'Not Answered',       value: stats.notAnswered,   color: '#CBD5E1' },
  ].filter(d => d.value > 0);

  const phaseScoreItems = summary.phases.map(p => ({
    label: p.label, earned: p.achieved, total: p.possible, color: ratingFromScore(p.scorePct).color,
  }));

  const phaseComplianceItems = summary.phases.map(p => ({
    label: p.label, value: p.compliancePct, color: '#3B82F6',
  }));

  const topRisk = [...summary.questions]
    .filter(q => q.status === 'noncompliant' || q.status === 'partial')
    .sort((a, b) => b.weightage - a.weightage)
    .slice(0, 8);

  const lowest = [...summary.questions]
    .filter(q => q.complianceValue !== null && q.complianceValue !== undefined)
    .sort((a, b) => (a.scoreContribution / Math.max(a.maxContribution, 1e-9)) - (b.scoreContribution / Math.max(b.maxContribution, 1e-9)))
    .slice(0, 8);

  const critical = summary.questions.filter(q => q.status === 'noncompliant');

  return (
    <div className="page">
      <Navbar title="Audit Summary" />
      <div className="content fade-up">
        <div className="page-header">
          <span className="page-label">Analytics</span>
          <h1 className="page-title">Audit Summary</h1>
          <div className="flex-1" />
          <button className="btn-ghost" onClick={() => navigate('/audits')}>← Back</button>
          <button className="btn-secondary" onClick={() => navigate(`/audits/${id}/findings`)}
            title="Findings and remediation tracking for this audit">Findings &amp; Remediation</button>
          {canExportReport && (
            <>
              <button className="btn-secondary" onClick={() => exportReport('xlsx')} disabled={!!exporting}
                title="Full audit workbook: info, summary, requirements, questions, evidence, mappings, activity">
                {exporting === 'xlsx' ? 'Generating Excel…' : 'Export Excel'}
              </button>
              <button className="btn-primary" onClick={() => exportReport('pdf')} disabled={!!exporting}
                title="Download this Audit Summary page as a PDF">
                {exporting === 'pdf' ? 'Generating PDF…' : 'Export PDF'}
              </button>
            </>
          )}
        </div>
        {exportErr && (
          <div className="mt-3 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-600
                          dark:bg-red-500/10 dark:border-red-500/20 dark:text-red-400">{exportErr}</div>
        )}

        <div ref={summaryRef} data-summary-root="" className="bg-white text-slate-900 rounded-[18px] border border-slate-900/10 shadow-[0_14px_40px_-20px_rgba(15,23,42,0.18)] pt-9 px-6 sm:px-10 pb-12 mt-4">
          {/* Cover */}
          <section className="grid grid-cols-1 md:grid-cols-[1fr_220px] gap-7 pb-7 border-b-2 border-slate-200 mb-7">
            <div>
              <div className="inline-block text-[11px] font-bold tracking-[.14em] uppercase text-blue-500 bg-blue-500/10 py-1.5 px-3 rounded-full">OT Security Audit Report</div>
              <h2 className="text-[34px] leading-tight font-extrabold mt-3 tracking-[-.02em] text-blue-700" data-testid="summary-audit-type">{checklist?.checklist_type || '—'}{checklist?.subtype ? ` / ${checklist.subtype}` : ''}</h2>
              <h3 className="text-[24px] leading-snug font-bold mt-1.5 mb-5 tracking-[-.01em] text-slate-900" data-testid="summary-audit-title">{checklist?.title}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-4 pt-4 border-t border-slate-200">
                <div className="flex flex-col gap-1"><span className="text-xs font-semibold tracking-[.08em] uppercase text-slate-500">Client / Organization</span><strong className="text-[17px] leading-snug text-slate-900 font-semibold break-words">{checklist?.client || '—'}</strong></div>
                <div className="flex flex-col gap-1"><span className="text-xs font-semibold tracking-[.08em] uppercase text-slate-500">Auditor</span><strong className="text-[17px] leading-snug text-slate-900 font-semibold break-words">{checklist?.author_name || '—'}</strong></div>
                <div className="flex flex-col gap-1"><span className="text-xs font-semibold tracking-[.08em] uppercase text-slate-500">Audit Date</span><strong className="text-[17px] leading-snug text-slate-900 font-semibold break-words">{checklist?.date || '—'}</strong></div>
              </div>
            </div>
            <div className="border-2 rounded-[14px] py-[18px] px-3.5 text-center bg-slate-50 flex flex-col items-center justify-center" style={{ borderColor: summary.rating.color }}>
              <div className="text-[38px] font-extrabold tracking-[-.02em] leading-none" style={{ color: summary.rating.color }}>
                {fmt(summary.scorePct, 1)}%
              </div>
              <div className="mt-2.5 text-white font-bold text-xs tracking-[.06em] py-[5px] px-3 rounded-full uppercase" style={{ background: summary.rating.color }}>
                {summary.rating.label}
              </div>
              <div className="mt-2.5 text-[11px] text-slate-500 font-medium">Overall Weighted Audit Score</div>
            </div>
          </section>

          {/* KPI cards */}
          <section className="mt-7">
            <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
              <span className="w-1 h-[18px] bg-blue-500 rounded-sm flex-shrink-0" />Overall Snapshot
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              <div className="bg-slate-50 border border-slate-200 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-slate-900 leading-none">{summary.totalPhases}</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">Phases</div></div>
              <div className="bg-slate-50 border border-slate-200 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-slate-900 leading-none">{summary.totalQuestions}</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">Questions</div></div>
              <div className="bg-emerald-500/[0.08] border border-emerald-500/30 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-emerald-700 leading-none">{stats.compliant}</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">Compliant</div></div>
              <div className="bg-amber-500/[0.08] border border-amber-500/30 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-amber-700 leading-none">{stats.partial}</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">Partial</div></div>
              <div className="bg-red-500/[0.08] border border-red-500/30 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-red-700 leading-none">{stats.noncompliant}</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">Non-Compliant</div></div>
              <div className="bg-gray-500/[0.08] border border-gray-500/30 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-slate-900 leading-none">{stats.notApplicable}</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">N/A</div></div>
              <div className="bg-blue-500/[0.08] border border-blue-500/30 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-blue-700 leading-none">{summary.compliancePct == null ? '—' : `${fmt(summary.compliancePct,1)}%`}</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">Compliance</div></div>
              <div className="bg-blue-500/[0.14] border border-blue-500/45 rounded-[10px] py-3.5 px-2.5 text-center"><div className="text-[22px] font-extrabold text-blue-700 leading-none">{fmt(summary.scorePct,1)}%</div><div className="text-[10px] font-semibold tracking-[.08em] uppercase text-slate-500 mt-2">Score</div></div>
            </div>
          </section>

          {/* Overall analytics */}
          <section className="mt-7">
            <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
              <span className="w-1 h-[18px] bg-blue-500 rounded-sm flex-shrink-0" />Overall Analytics
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Compliance Distribution</h4>
                <div className="flex gap-5 items-center">
                  <Donut data={donutData} />
                  <ul className="list-none p-0 m-0 flex flex-col gap-2 text-xs">
                    {donutData.map((d, i) => (
                      <li key={i} className="flex items-center gap-2 text-slate-800">
                        <i className="w-2.5 h-2.5 rounded-[3px] inline-block" style={{ background: d.color }} />{d.label} <b className="ml-auto font-bold text-slate-900">{d.value}</b>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Audit Score</h4>
                <Gauge pct={summary.scorePct} />
                <div className="mt-1.5 text-xs text-slate-500 text-center">
                  Weighted achieved <strong>{fmt(summary.achieved, 2)}</strong> /
                  <strong> {fmt(summary.possible, 2)}</strong> max possible.
                </div>
              </div>
            </div>
            <div className="mt-4" data-testid="compliance-trend">
              <div className="grid grid-cols-1 md:grid-cols-[3fr_2fr] gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                  <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-1 flex items-center gap-2.5">Compliance Trend Across Audits</h4>
                  {trend ? (
                    <>
                      <div className="text-xs text-slate-500 mb-2">{[trend.company, trend.site, trend.standard].filter(Boolean).join(' · ')}</div>
                      <TrendChart points={trend.points} currentId={id} />
                    </>
                  ) : (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      {trend === undefined ? 'Loading trend…' : 'A trend appears once this company and site have two or more audits on the same standard.'}
                    </p>
                  )}
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                  <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Cycle-by-Cycle</h4>
                  {trend ? (
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-[.08em] text-slate-500">
                          <th className="py-1.5 font-semibold">Cycle</th><th className="py-1.5 font-semibold">Compliance</th><th className="py-1.5 font-semibold">Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {trend.points.map((pt, i) => {
                          const prev = i > 0 ? trend.points[i - 1].compliance_pct : null;
                          const d = prev == null ? null : pt.compliance_pct - prev;
                          const cur = String(pt.audit_id) === String(id);
                          return (
                            <tr key={pt.audit_id} className={`border-t border-slate-100 ${cur ? 'bg-blue-50' : ''}`}>
                              <td className="py-2 text-slate-800">{pt.cycle}{cur && <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-blue-700">this audit</span>}</td>
                              <td className="py-2 font-bold text-slate-900">{fmt(pt.compliance_pct, 1)}%</td>
                              <td className={`py-2 font-bold ${d == null ? 'text-slate-400' : d >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                {d == null ? '—' : `${d >= 0 ? '▲ +' : '▼ '}${fmt(d, 1)} pts`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-sm text-slate-500">No earlier audit to compare with.</p>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Phase analytics */}
          <section className="mt-7">
            <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
              <span className="w-1 h-[18px] bg-blue-500 rounded-sm flex-shrink-0" />Phase-Wise Analysis
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Phase Score Comparison <span className="normal-case tracking-normal font-medium text-slate-400">· points earned / available</span></h4>
                <PointsBar items={phaseScoreItems} />
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Phase Compliance %</h4>
                <HBar items={phaseComplianceItems} max={100} />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4 mt-4">
              <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Risk Heatmap by Phase</h4>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2">
                {summary.phases.map(p => (
                  <div key={p.id} className="text-white rounded-[10px] py-3.5 px-3 flex flex-col gap-1 min-h-[70px] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)]" style={{ background: ratingFromScore(p.scorePct).color }}>
                    <div className="text-xs font-semibold opacity-95 leading-[1.3]">{p.label}</div>
                    <div className="text-xl font-extrabold mt-auto">{fmt(p.scorePct, 0)}%</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4 mt-4">
              <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Phase Compliance Breakdown</h4>
              <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Phase</th>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Total</th>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Compliant</th>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Partial</th>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Non-Comp</th>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">N/A</th>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Score</th>
                    <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 p-2.5 border-b border-slate-200">Rating</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.phases.map(p => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="p-2.5 border-b border-slate-100 text-slate-800 align-top">{p.label}</td>
                      <td className="p-2.5 border-b border-slate-100 text-slate-800 align-top">{p.total}</td>
                      <td className="p-2.5 border-b border-slate-100 align-top text-emerald-500">{p.stats.compliant}</td>
                      <td className="p-2.5 border-b border-slate-100 align-top text-amber-500">{p.stats.partial}</td>
                      <td className="p-2.5 border-b border-slate-100 align-top text-red-500">{p.stats.noncompliant}</td>
                      <td className="p-2.5 border-b border-slate-100 align-top text-gray-500">{p.stats.notApplicable}</td>
                      <td className="p-2.5 border-b border-slate-100 text-slate-800 align-top"><strong>{fmt(p.scorePct, 1)}%</strong></td>
                      <td className="p-2.5 border-b border-slate-100 align-top">
                        <span className="inline-block py-[3px] px-2.5 rounded-full text-white text-[10px] font-bold tracking-[.04em] uppercase" style={{ background: p.rating.color }}>
                          {p.rating.label}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          </section>

          <div data-html2canvas-ignore="true">
            <AuditProgress checklistId={id} assessment={assessment} checklist={checklist} findingsCount={findingsCount} />
          </div>

          {/* ── Maturity (Phase 1, only when the standard enables ML) ── */}
          {assessment?.maturity && (
            <MaturityPanel maturity={assessment.maturity} />
          )}

          {/* ── Security Level (Phase 2, only when SL applies) ── */}
          {assessment?.security_level && (
            <SlPanel securityLevel={assessment.security_level} />
          )}
          {assessment?.security_level && (
            <SlHeatGrid checklist={checklist} assessment={assessment} />
          )}

          {/* Critical findings */}
          {critical.length > 0 && (
            <section className="mt-7">
              <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
                <span className="w-1 h-[18px] bg-blue-500 rounded-sm flex-shrink-0" />Critical Findings ({critical.length})
              </h3>
              <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                <ul className="list-none p-0 m-0">
                  {critical.slice(0, 20).map(q => (
                    <li key={q.id} className="grid grid-cols-[60px_1fr_auto] gap-3 items-center py-2.5 border-b border-slate-100 last:border-b-0">
                      <div className="font-bold text-blue-500 text-xs">{q.ref || '—'}</div>
                      <div>
                        <div className="font-semibold text-slate-900 text-sm">{q.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Phase: {q.phaseLabel} • Weightage: {fmt(q.weightage, 1)}
                          {q.observations && <> • Obs: {q.observations}</>}
                        </div>
                      </div>
                      <span className="inline-block py-[3px] px-2.5 rounded-full text-white text-[10px] font-bold tracking-[.04em] uppercase" style={{ background: '#EF4444' }}>Non-Compliant</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {/* Top risk + lowest scoring */}
          <section className="mt-7">
            <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
              <span className="w-1 h-[18px] bg-blue-500 rounded-sm flex-shrink-0" />Risk & Score Insights
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Highest Risk (high weight × low compliance)</h4>
                <ol className="list-none p-0 m-0">
                  {topRisk.length === 0 && <li className="text-slate-500 italic py-2 block">No risks detected.</li>}
                  {topRisk.map(q => (
                    <li key={q.id} className="grid grid-cols-[50px_1fr_auto] gap-2.5 items-baseline py-2 border-b border-slate-100 last:border-b-0 text-xs">
                      <span className="font-bold text-blue-500">{q.ref || '—'}</span>
                      <span className="text-slate-800 leading-[1.35]">{q.title}</span>
                      <span className="text-slate-500 text-[11px] font-semibold">w {fmt(q.weightage, 1)} • {q.complianceLabel}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
                <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">Lowest Scoring Questions</h4>
                <ol className="list-none p-0 m-0">
                  {lowest.length === 0 && <li className="text-slate-500 italic py-2 block">No data.</li>}
                  {lowest.map(q => (
                    <li key={q.id} className="grid grid-cols-[50px_1fr_auto] gap-2.5 items-baseline py-2 border-b border-slate-100 last:border-b-0 text-xs">
                      <span className="font-bold text-blue-500">{q.ref || '—'}</span>
                      <span className="text-slate-800 leading-[1.35]">{q.title}</span>
                      <span className="text-slate-500 text-[11px] font-semibold">
                        {fmt(q.scoreContribution, 2)} / {fmt(q.maxContribution, 2)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </section>

          {/* Per-phase question detail */}
          <section className="mt-7">
            <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
              <span className="w-1 h-[18px] bg-blue-500 rounded-sm flex-shrink-0" />Question-Wise Results
            </h3>
            {summary.phases.map(p => {
              const qs = summary.questions.filter(q => q.phaseId === p.id);
              return (
                <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4 mb-3.5">
                  <h4 className="text-[13px] font-bold tracking-[.04em] uppercase text-slate-600 mb-3.5 flex items-center gap-2.5">
                    {p.label}
                    <span className="ml-auto py-[3px] px-2.5 rounded-full text-white text-[11px] font-bold tracking-[.04em]" style={{ background: p.rating.color }}>
                      {fmt(p.scorePct, 1)}% • {p.rating.label}
                    </span>
                  </h4>
                  <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 py-2 px-2.5 border-b border-slate-200" style={{ width: 60 }}>Ref</th>
                        <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 py-2 px-2.5 border-b border-slate-200">Question</th>
                        <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 py-2 px-2.5 border-b border-slate-200" style={{ width: 130 }}>Status</th>
                        <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 py-2 px-2.5 border-b border-slate-200" style={{ width: 70 }}>Weight</th>
                        <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 py-2 px-2.5 border-b border-slate-200" style={{ width: 90 }}>Score</th>
                        <th className="bg-slate-50 text-left font-bold tracking-[.04em] uppercase text-[10px] text-slate-600 py-2 px-2.5 border-b border-slate-200">Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {qs.map(q => (
                        <tr key={q.id} className="hover:bg-slate-50">
                          <td className="py-2 px-2.5 border-b border-slate-100 text-slate-800 align-top">{q.ref || '—'}</td>
                          <td className="py-2 px-2.5 border-b border-slate-100 align-top">
                            <div className="font-semibold text-slate-900 leading-[1.3]">{q.title}</div>
                            {q.text && q.text !== q.title && (
                              <div className="text-[11px] text-slate-500 mt-[3px] leading-[1.4]">{q.text}</div>
                            )}
                          </td>
                          <td className="py-2 px-2.5 border-b border-slate-100 text-slate-800 align-top">
                            <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: complianceColor(q.complianceRaw) }} />
                            {q.complianceLabel}
                          </td>
                          <td className="py-2 px-2.5 border-b border-slate-100 text-slate-800 align-top">{fmt(q.weightage, 1)}</td>
                          <td className="py-2 px-2.5 border-b border-slate-100 text-slate-800 align-top">{fmt(q.scoreContribution, 2)} / {fmt(q.maxContribution, 2)}</td>
                          <td className="py-2 px-2.5 border-b border-slate-100 align-top text-[11px] text-slate-600 max-w-[220px]">{q.observations || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Conclusion */}
          <section className="mt-7">
            <h3 className="text-lg font-bold text-slate-900 mb-3.5 pb-2 border-b border-slate-200 flex items-center gap-2.5">
              <span className="w-1 h-[18px] bg-blue-500 rounded-sm flex-shrink-0" />Conclusion
            </h3>
            <div className="bg-white border border-slate-200 rounded-xl p-[18px] pb-4">
              <p className="text-[13px] leading-[1.6] text-slate-800 mb-2.5 last:mb-0">
                The audit "<strong>{checklist?.title}</strong>" achieved an overall weighted
                score of <strong style={{ color: summary.rating.color }}>{fmt(summary.scorePct, 1)}%</strong>,
                placing it in the <strong style={{ color: summary.rating.color }}>{summary.rating.label}</strong> band.
              </p>
              <p className="text-[13px] leading-[1.6] text-slate-800 mb-2.5 last:mb-0">
                Out of <strong>{summary.totalQuestions}</strong> questions across {summary.totalPhases} phase(s),
                {' '}<strong>{stats.compliant}</strong> were fully compliant,
                {' '}<strong>{stats.partial}</strong> partially compliant, and
                {' '}<strong>{stats.noncompliant}</strong> non-compliant
                ({stats.notApplicable} marked N/A).
              </p>
              <p className="text-[13px] leading-[1.6] text-slate-800 mb-2.5 last:mb-0">
                Recommended focus areas: address the {critical.length} critical finding(s) first, then
                the highest-weight partially-compliant items to maximise score uplift.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
