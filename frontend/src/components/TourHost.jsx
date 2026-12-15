/**
 * TourHost.jsx — optional first-time walkthrough.
 * • Opens once automatically on the Dashboard for users who have not seen/skipped it (stored per user in this browser).
 * • Never forced: Skip / Esc / "Don't show again" always available.  • Replay any time: Help (?) → "Take the tour"
 *   (dispatches the `icat:start-tour` event).  • Focus is kept in the dialog and restored on close.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { TOUR_STEPS } from '../content/guidance';
import { useAuth } from '../context/AuthContext';

export const TOUR_EVENT = 'icat:start-tour';
export const tourKey = uid => `icat.tour.done.${uid || 'anon'}`;

export default function TourHost() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const box = useRef(null);
  const opener = useRef(null);

  const finish = useCallback((remember = true) => {
    setOpen(false);
    if (remember) { try { localStorage.setItem(tourKey(user?.id), '1'); } catch { /* storage blocked: tour may show again */ } }
  }, [user]);

  // auto-open once, on the dashboard only
  useEffect(() => {
    if (!user || user.must_change_password || location.pathname !== '/') return;
    let seen = '1';
    try { seen = localStorage.getItem(tourKey(user.id)); } catch { /* ignore */ }
    if (!seen) { const t = setTimeout(() => { setI(0); setOpen(true); }, 600); return () => clearTimeout(t); }
    return undefined;
  }, [user, location.pathname]);

  // manual replay
  useEffect(() => {
    const h = () => { setI(0); setOpen(true); };
    window.addEventListener(TOUR_EVENT, h);
    return () => window.removeEventListener(TOUR_EVENT, h);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    opener.current = document.activeElement;
    box.current?.focus();
    const onKey = e => {
      if (e.key === 'Escape') finish(true);
      if (e.key === 'Tab' && box.current) {
        const f = box.current.querySelectorAll('button, a[href]');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); opener.current?.focus?.(); };
  }, [open, finish]);

  if (!open) return null;
  const step = TOUR_STEPS[i];
  const last = i === TOUR_STEPS.length - 1;
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-title" data-testid="tour"
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-gray-800 p-5 shadow-2xl focus:outline-none">
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-300">Step {i + 1} of {TOUR_STEPS.length}</p>
        <h2 id="tour-title" className="mt-1 text-lg font-semibold text-gray-900 dark:text-gray-100">{step.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-700 dark:text-gray-300">{step.body}</p>
        <div className="mt-3 flex gap-1" aria-hidden="true">
          {TOUR_STEPS.map((_, k) => <span key={k} className={`h-1.5 flex-1 rounded-full ${k <= i ? 'bg-blue-600' : 'bg-gray-200 dark:bg-gray-600'}`} />)}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => finish(true)} className="text-sm text-gray-500 dark:text-gray-400 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">Skip tour</button>
          <span className="flex-1" />
          {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="btn">Back</button>}
          {!last && <button type="button" onClick={() => setI(i + 1)} className="btn btn-primary">Next</button>}
          {last && <>
            <button type="button" onClick={() => { finish(true); navigate('/guide'); }} className="btn">Open the Audit Guide</button>
            <button type="button" onClick={() => finish(true)} className="btn btn-primary">Done</button>
          </>}
        </div>
      </div>
    </div>
  );
}
