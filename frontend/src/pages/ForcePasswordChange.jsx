import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import Logo from '../components/Logo';
import { apiErrMsg, classifyError } from '../api/axios';

/**
 * Shown when the account is flagged must_change_password — i.e. right after an
 * administrator approves a registration and issues a default password. The
 * backend blocks every other /api/ route until this succeeds.
 */
export default function ForcePasswordChange() {
  const { user, changePassword, logout } = useAuth();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [show, setShow] = useState({ current: false, next: false, confirm: false });
  const toggleShow = name => setShow(s => ({ ...s, [name]: !s[name] }));
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const change = e => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  const submit = async e => {
    e.preventDefault();
    setError('');
    if (form.next !== form.confirm) { setError('The two passwords do not match.'); return; }
    setLoading(true);
    try {
      await changePassword(form.current, form.next);
    } catch (err) {
      if (classifyError(err) === 'session') {
        // The axios interceptor already retried this once against a
        // freshly-confirmed session — a second failure means the session
        // really is gone, so send the user back to sign in instead of
        // leaving them stuck on a dead-end error.
        logout();
        return;
      }
      setError(apiErrMsg(err) || 'Could not change the password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm animate-fade-up">
        {/* Brand */}
        <div className="flex items-center gap-3 mb-8">
          <Logo size={40} wordmarkClass="text-gray-900 dark:text-gray-100" />
        </div>

        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 mb-1">Change your password</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          Signed in as <strong className="text-gray-700 dark:text-gray-300">{user?.username}</strong>. You must replace the
          default password before using the system.
        </p>

        {error && (
          <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">{error}</div>
        )}

        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"
              htmlFor="current">Current (default) password</label>
            <div className="relative">
              <input id="current" name="current" type={show.current ? 'text' : 'password'} value={form.current}
                onChange={change} autoComplete="current-password" autoFocus disabled={loading} className="pr-10" />
              <button type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
                onClick={() => toggleShow('current')}
                title={show.current ? 'Hide password' : 'Show password'}
                aria-label="Toggle password visibility"
                tabIndex={-1}
              >
                {show.current ? (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                )}
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"
              htmlFor="next">New password</label>
            <div className="relative">
              <input id="next" name="next" type={show.next ? 'text' : 'password'} value={form.next}
                onChange={change} autoComplete="new-password" disabled={loading} className="pr-10" />
              <button type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
                onClick={() => toggleShow('next')}
                title={show.next ? 'Hide password' : 'Show password'}
                aria-label="Toggle password visibility"
                tabIndex={-1}
              >
                {show.next ? (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                )}
              </button>
            </div>
            <span className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              12–128 characters with at least 3 of uppercase, lowercase, number, special character.
              Must not contain your username, email, employee ID or the application name, and cannot
              repeat any of your last 10 passwords.
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"
              htmlFor="confirm">Confirm new password</label>
            <div className="relative">
              <input id="confirm" name="confirm" type={show.confirm ? 'text' : 'password'} value={form.confirm}
                onChange={change} autoComplete="new-password" disabled={loading} className="pr-10" />
              <button type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
                onClick={() => toggleShow('confirm')}
                title={show.confirm ? 'Hide password' : 'Show password'}
                aria-label="Toggle password visibility"
                tabIndex={-1}
              >
                {show.confirm ? (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <button type="submit"
            className="w-full flex items-center justify-center py-2.5 rounded-lg
                       bg-blue-600 text-white text-sm font-semibold
                       hover:bg-blue-500 transition-colors disabled:opacity-50
                       disabled:cursor-not-allowed mt-1"
            disabled={loading}
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Updating…
              </span>
            ) : 'Update password'}
          </button>
        </form>

        <div className="flex justify-center mt-5">
          <button type="button"
            className="text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
            onClick={logout}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
