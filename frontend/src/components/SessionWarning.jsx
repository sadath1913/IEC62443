/**
 * SessionWarning.jsx
 *
 * Modal shown when the session is about to expire.
 * Displays a countdown and two actions:
 *   "Stay Logged In" → resets the idle timer
 *   "Log Out Now"    → immediate logout
 */

function fmtTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m > 0) return `${m}:${String(s).padStart(2, '0')}`;
  return `${s}s`;
}

export default function SessionWarning({ secondsLeft, onStay, onLogout }) {
  const pct = Math.min(100, (secondsLeft / 120) * 100); // 120 = WARN_MS / 1000
  const isUrgent = pct < 25;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center
                 bg-black/60 backdrop-blur-sm"
      role="dialog" aria-modal="true" aria-label="Session expiry warning"
    >
      <div className="w-full max-w-sm mx-4 rounded-2xl border border-gray-200
                      bg-white shadow-2xl p-6 animate-fade-up
                      dark:border-gray-700 dark:bg-gray-900 dark:shadow-none">

        {/* Icon */}
        <div className="flex justify-center mb-4">
          <div className="w-14 h-14 rounded-full bg-amber-50 border border-amber-200
                          flex items-center justify-center text-amber-600
                          dark:bg-amber-400/10 dark:border-amber-400/20 dark:text-amber-400">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <circle cx="14" cy="14" r="12" stroke="currentColor" strokeWidth="1.8"/>
              <path d="M14 8v7l4 3" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
        </div>

        <h2 className="text-center text-lg font-semibold text-gray-900 mb-2 dark:text-gray-100">
          Your session is about to expire
        </h2>
        <p className="text-center text-sm text-gray-500 mb-6 dark:text-gray-400">
          You have been inactive for a while. For your security,
          you will be logged out automatically in:
        </p>

        {/* Countdown */}
        <div className="flex flex-col items-center gap-3 mb-6">
          <span className={`text-4xl font-mono font-bold tabular-nums ${
            isUrgent ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
          }`}>
            {fmtTime(secondsLeft)}
          </span>
          <div className="w-full h-1.5 rounded-full bg-gray-100 overflow-hidden dark:bg-gray-800">
            <div
              className={`h-full rounded-full transition-all duration-1000 ${
                isUrgent ? 'bg-red-500' : 'bg-amber-500'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5
                       rounded-lg bg-blue-600 text-white text-sm font-medium shadow-sm
                       hover:bg-blue-700 transition-colors dark:hover:bg-blue-500"
            onClick={onStay}
            autoFocus
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 2v5l3 3" stroke="currentColor" strokeWidth="1.5"
                strokeLinecap="round" strokeLinejoin="round"/>
              <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.3"/>
            </svg>
            Stay Logged In
          </button>
          <button
            className="flex items-center justify-center gap-2 px-4 py-2.5
                       rounded-lg bg-gray-100 text-gray-500 text-sm font-medium
                       hover:bg-gray-200 hover:text-gray-900 transition-colors
                       dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100"
            onClick={onLogout}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M5 2H3a1 1 0 00-1 1v8a1 1 0 001 1h2M9 10l3-3-3-3M12 7H5"
                stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Log Out
          </button>
        </div>
      </div>
    </div>
  );
}
