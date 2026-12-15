/**
 * HelpTip.jsx — small ⓘ button that opens a short, accessible explanation.
 *
 * • Mouse: hover or click.  • Keyboard: Tab to it, Enter/Space toggles, Esc closes.
 * • Touch: tap toggles (no hover needed).  • Screen readers: aria-expanded/aria-controls + role="note".
 * Keeps content short; `more` links to the matching Audit Guide section, `onMore` opens a richer panel.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

export default function HelpTip({ title, children, body, more, onMore, label, align = 'left', className = '' }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const id = useId();
  const text = children || body;

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = e => { if (e.key === 'Escape') { close(); wrap.current?.querySelector('button')?.focus(); } };
    const onDown = e => { if (wrap.current && !wrap.current.contains(e.target)) close(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open, close]);

  return (
    <span ref={wrap} className={`relative inline-flex align-middle ${className}`}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-expanded={open} aria-controls={id}
        aria-label={label || `Help: ${title || 'more information'}`}
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(o => !o); }}
        className="inline-flex items-center justify-center w-5 h-5 rounded-full border border-current text-[11px] font-bold leading-none
                   text-blue-600 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500
                   dark:text-blue-300 dark:hover:bg-blue-500/10">
        <span aria-hidden="true">i</span>
      </button>
      {open && (
        <span id={id} role="note" data-testid="helptip-panel"
          className={`absolute z-40 top-full mt-1.5 ${align === 'right' ? 'right-0' : 'left-0'} w-72 max-w-[85vw] rounded-lg border border-gray-200
                      bg-white p-3 text-left text-xs font-normal normal-case tracking-normal leading-relaxed text-gray-700 shadow-lg
                      dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200`}>
          {title && <strong className="block mb-1 text-gray-900 dark:text-gray-100">{title}</strong>}
          <span className="block">{text}</span>
          {(more || onMore) && (
            <span className="mt-2 flex gap-3">
              {onMore && <button type="button" onClick={() => { close(); onMore(); }} className="text-blue-600 underline dark:text-blue-300">Show levels</button>}
              {more && <Link to={more} onClick={close} className="text-blue-600 underline dark:text-blue-300">Read more in the guide</Link>}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
