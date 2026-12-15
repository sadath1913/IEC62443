/**
 * Guide.jsx — /guide : the Audit Guide (how to conduct an audit with Maturity and Security Level).
 * Content comes from content/guidance.js. Every section has an anchor (#step-5, #maturity-levels …) so
 * the ⓘ help buttons can deep-link here.
 */
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { LevelReference } from '../components/LevelGuide';
import { TOUR_EVENT } from '../components/TourHost';
import {
  AUDIT_STEPS, EVIDENCE_EXAMPLES, EVIDENCE_KINDS, EVIDENCE_NOTE, EXAMPLES_DISCLAIMER, GLOSSARY,
  NOT_YET_SUPPORTED, WORKED_EXAMPLES,
} from '../content/guidance';

const TOC = [
  ['overview', 'What ICAT does'],
  ['steps', 'The 10 steps of an audit'],
  ['maturity-levels', 'Maturity Level guide'],
  ['security-levels', 'Security Level guide'],
  ['compare', 'Maturity vs Security Level'],
  ['evidence', 'Evidence'],
  ['examples', 'Worked examples'],
  ['glossary', 'Glossary'],
];

export default function Guide() {
  const { hash } = useLocation();
  const [tocOpen, setTocOpen] = useState(false);
  const [active, setActive] = useState('overview');

  // Highlight the section currently in view in the contents list (visual only).
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const els = TOC.map(([id]) => document.getElementById(id)).filter(Boolean);
    const io = new IntersectionObserver(entries => {
      const vis = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis) setActive(vis.target.id);
    }, { rootMargin: '-80px 0px -65% 0px' });
    els.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (el) { el.scrollIntoView({ block: 'start' }); el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); }
  }, [hash]);

  const H2 = ({ id, children }) => <h2 id={id} className="scroll-mt-20 text-2xl font-bold tracking-tight text-slate-900 dark:text-white mb-4 pb-2 border-b border-slate-200 dark:border-slate-700 flex items-center gap-3"><span className="h-6 w-1.5 rounded-full bg-gradient-to-b from-blue-600 to-indigo-600" aria-hidden="true" />{children}</h2>;

  return (
    <div className="page">
      <Navbar title="Audit Guide" />
      <div className="content animate-fade-up">
        <div className="page-header pb-4 border-b border-slate-200/80 dark:border-slate-700/70">
          <div><p className="page-label">Help</p><h1 className="page-title">How to conduct an audit</h1></div>
          <button type="button" className="btn" onClick={() => window.dispatchEvent(new Event(TOUR_EVENT))}>Take the 1-minute tour</button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[17rem_1fr] gap-8">
          <nav aria-label="Guide contents" className="lg:sticky lg:top-20 self-start lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
            <button type="button" className="lg:hidden btn w-full mb-2" aria-expanded={tocOpen} onClick={() => setTocOpen(o => !o)}>Contents {tocOpen ? '▴' : '▾'}</button>
            <ul className={`${tocOpen ? 'flex' : 'hidden'} lg:flex flex-col gap-0.5 rounded-2xl border border-slate-200/80 bg-white/90 p-3 text-sm shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:bg-slate-800/80 dark:shadow-none`}>
              <li className="px-3 pt-1 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400" aria-hidden="true">Contents</li>
              {TOC.map(([id, label]) => <li key={id}><a aria-current={active === id ? 'true' : undefined}
                className={`block rounded-lg border-l-[3px] px-3 py-2 font-medium transition-colors ${active === id
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-500/15 dark:text-blue-200'
                  : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700/40 dark:hover:text-white'}`}
                href={`#${id}`} onClick={() => setTocOpen(false)}>{label}</a></li>)}
              <li className="pt-3 mt-2 border-t border-slate-200 dark:border-slate-700">
                <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Audit steps</p>
                <ol className="flex flex-col gap-0.5">
                  {AUDIT_STEPS.map(s => (
                    <li key={s.id}>
                      <a href={`#step-${s.n}`} aria-label={`Step ${s.n}: ${s.title}`}
                        className="group flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700/40 dark:hover:text-white">
                        <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-slate-50 text-[10px] font-bold text-slate-600 transition-colors group-hover:border-blue-600 group-hover:bg-blue-600 group-hover:text-white dark:border-slate-600 dark:bg-slate-700/40 dark:text-slate-200">{s.n}</span>
                        <span className="leading-snug">{s.title}</span>
                      </a>
                    </li>))}
                </ol>
              </li>
            </ul>
          </nav>

          <div className="flex flex-col gap-10 min-w-0">
            <section aria-labelledby="overview">
              <H2 id="overview">What ICAT does</H2>
              <p className="text-sm leading-relaxed text-gray-700 dark:text-gray-300">
                ICAT guides an assessment against IEC 62443. You answer each requirement, attach evidence, record how mature the process is
                (<strong>Maturity Level</strong>) and how strong the technical protection of each zone is (<strong>Security Level</strong>),
                write down findings, and track the fixes. Three results are produced and kept <em>separate</em>:
                the <strong>compliance %</strong> (how many requirements are met), the <strong>Maturity Level</strong> (how well processes are established)
                and the <strong>Security Level</strong> (target vs achieved protection per zone).
              </p>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <div className="rounded-2xl border border-slate-200/80 border-t-[3px] border-t-blue-600 bg-white/90 p-4 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:border-t-blue-400 dark:bg-slate-800/80"><strong className="text-slate-900 dark:text-white">Compliance %</strong><p className="text-gray-600 dark:text-gray-300">Are requirements met? Yes / Partially / No / N/A.</p></div>
                <div className="rounded-2xl border border-slate-200/80 border-t-[3px] border-t-blue-600 bg-white/90 p-4 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:border-t-blue-400 dark:bg-slate-800/80"><strong className="text-slate-900 dark:text-white">Maturity Level 0–4</strong><p className="text-gray-600 dark:text-gray-300">How well is the process established? Per requirement, from evidence.</p></div>
                <div className="rounded-2xl border border-slate-200/80 border-t-[3px] border-t-blue-600 bg-white/90 p-4 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:border-t-blue-400 dark:bg-slate-800/80"><strong className="text-slate-900 dark:text-white">Security Level 0–4</strong><p className="text-gray-600 dark:text-gray-300">How strong is the technical protection? Per zone, FR1–FR7.</p></div>
              </div>
            </section>

            <section aria-labelledby="steps">
              <H2 id="steps">The 10 steps of an audit</H2>
              <ol className="flex flex-col gap-4">
                {AUDIT_STEPS.map(s => (
                  <li key={s.id} id={`step-${s.n}`} className="scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] transition-shadow hover:shadow-[0_10px_24px_-10px_rgba(15,23,42,0.22)] dark:border-slate-700/70 dark:bg-slate-800/80 dark:shadow-none" data-testid="guide-step">
                    <div className="flex items-start gap-3">
                      <span className="shrink-0 w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-bold shadow-md shadow-blue-600/30 flex items-center justify-center" aria-hidden="true">{s.n}</span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-semibold text-slate-900 dark:text-white"><span className="sr-only">Step {s.n}: </span>{s.title}</h3>
                        <p className="text-sm text-gray-700 dark:text-gray-300 mb-2">{s.summary}</p>
                        <ul className="list-disc pl-5 text-sm text-gray-700 dark:text-gray-300 flex flex-col gap-1">{s.details.map(d => <li key={d}>{d}</li>)}</ul>
                        <p className="mt-3 text-xs rounded-lg border-l-4 border-blue-500 bg-blue-50 dark:bg-blue-500/10 text-blue-900 dark:text-blue-200 px-3 py-2"><strong>Tip:</strong> {s.tip}</p>
                        {s.link && <Link to={s.link.to} className="btn btn-sm mt-2 inline-block">{s.link.label} →</Link>}
                      </div>
                    </div>
                  </li>))}
              </ol>
              <div className="mt-3 text-xs text-gray-500 dark:text-gray-400"><strong>Not available yet:</strong> {NOT_YET_SUPPORTED.join(' · ')}</div>
            </section>

            <section aria-labelledby="maturity-levels"><H2 id="maturity-levels">Maturity Level guide</H2><LevelReference tab="ml" /></section>
            <section aria-labelledby="security-levels"><H2 id="security-levels">Security Level guide</H2><LevelReference tab="sl" /></section>
            <section aria-labelledby="compare"><H2 id="compare">Maturity vs Security Level</H2><LevelReference tab="compare" /></section>

            <section aria-labelledby="evidence">
              <H2 id="evidence">Evidence</H2>
              <p className="text-sm text-gray-700 dark:text-gray-300 mb-2">A level should be backed by evidence, not opinion. ICAT asks you to mark each file with a type:</p>
              <ul className="list-disc pl-5 text-sm text-gray-700 dark:text-gray-300 mb-3">
                {Object.values(EVIDENCE_KINDS).map(k => <li key={k.label}><strong>{k.label}</strong> — {k.help}</li>)}
              </ul>
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <caption className="sr-only">Examples of evidence</caption>
                <thead><tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-slate-100 bg-slate-800 dark:bg-slate-950/70"><th scope="col" className="py-2.5 px-3 rounded-tl-lg">Kind of evidence</th><th scope="col" className="px-3 rounded-tr-lg">Example</th></tr></thead>
                <tbody>{EVIDENCE_EXAMPLES.map(([k, e]) => <tr key={k} className="border-t border-slate-100 odd:bg-slate-50/60 dark:border-slate-700/60 dark:odd:bg-slate-700/10"><th scope="row" className="py-2 px-3 font-semibold text-left">{k}</th><td className="px-3">{e}</td></tr>)}</tbody>
              </table></div>
              <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{EVIDENCE_NOTE}</p>
            </section>

            <section aria-labelledby="examples">
              <H2 id="examples">Worked examples</H2>
              <p role="note" className="text-xs rounded-lg border-l-4 border-amber-500 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 px-3 py-2 mb-3"><strong>Illustrative only.</strong> {EXAMPLES_DISCLAIMER}</p>
              <div className="flex flex-col gap-4">
                {WORKED_EXAMPLES.map(ex => (
                  <article key={ex.id} className="rounded-2xl border border-slate-200/80 border-l-4 border-l-indigo-500 bg-white/90 p-5 text-sm shadow-[0_2px_10px_-2px_rgba(15,23,42,0.10)] dark:border-slate-700/70 dark:border-l-indigo-400 dark:bg-slate-800/80 dark:shadow-none" data-testid="worked-example">
                    <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-1">{ex.title}</h3>
                    <dl className="flex flex-col gap-1.5">
                      <div><dt className="font-semibold inline">Requirement: </dt><dd className="inline">{ex.requirement}</dd></div>
                      <div><dt className="font-semibold">Evidence reviewed</dt><dd><ul className="list-disc pl-5">{ex.evidence.map(e => <li key={e}>{e}</li>)}</ul></dd></div>
                      <div><dt className="font-semibold inline">Selection: </dt><dd className="inline">{ex.selected}</dd></div>
                      <div><dt className="font-semibold inline">Why: </dt><dd className="inline">{ex.why}</dd></div>
                      <div><dt className="font-semibold">Gaps identified</dt><dd><ul className="list-disc pl-5">{ex.gaps.map(g => <li key={g}>{g}</li>)}</ul></dd></div>
                      <div><dt className="font-semibold inline">Next action: </dt><dd className="inline">{ex.next}</dd></div>
                    </dl>
                  </article>))}
              </div>
            </section>

            <section aria-labelledby="glossary">
              <H2 id="glossary">Glossary</H2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                {GLOSSARY.map(([t, d]) => <div key={t} className="rounded-xl border border-slate-200/70 bg-white/80 px-4 py-3 dark:border-slate-700/60 dark:bg-slate-800/60"><dt className="font-semibold text-blue-700 dark:text-blue-300">{t}</dt><dd className="text-gray-700 dark:text-gray-300">{d}</dd></div>)}
              </dl>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
