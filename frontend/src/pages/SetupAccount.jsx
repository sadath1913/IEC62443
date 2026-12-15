/**
 * SetupAccount.jsx — /setup-account#token=…
 * An admin-activated user opens the e-mailed link and chooses their first password.
 * The one-time token is read from the URL FRAGMENT and removed from the address bar immediately, so it is never
 * sent to a server in a URL, logged, or leaked through the Referer header.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Logo from '../components/Logo';
import api, { apiErrMsg } from '../api/axios';

const RULES = 'At least 12 characters, using at least three of: lowercase, uppercase, numbers, symbols. Do not include your name, username or email.';

export default function SetupAccount() {
  const navigate = useNavigate();
  // read the token once, then scrub it from the address bar
  const token = useMemo(() => {
    const m = /(?:^#|&)token=([^&]+)/.exec(window.location.hash || '');
    return m ? decodeURIComponent(m[1]) : '';
  }, []);
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, []);

  const [state, setState] = useState(token ? 'checking' : 'invalid');   // checking | ready | invalid | done
  const [info, setInfo] = useState(null);
  const [msg, setMsg] = useState(token ? '' : 'This page needs the secure link from your activation email. Open the link in that email again.');
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!token) return;
    api.post('/auth/setup-account/check/', { token })
      .then(r => { setInfo(r.data); setState('ready'); })
      .catch(e => { setMsg(apiErrMsg(e)); setState('invalid'); });
  }, [token]);

  const submit = async e => {
    e.preventDefault();
    setErr('');
    if (pw.length < 12) { setErr('Your password must be at least 12 characters long.'); return; }
    if (pw !== pw2) { setErr('The two passwords do not match.'); return; }
    setBusy(true);
    try {
      const r = await api.post('/auth/setup-account/', { token, new_password: pw, confirm_password: pw2 });
      setMsg(r.data.detail); setPw(''); setPw2(''); setState('done');
    } catch (ex) { setErr(apiErrMsg(ex)); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50 dark:bg-gray-900">
      <main className="w-full max-w-md card flex flex-col gap-4" data-testid="setup-account">
        <div className="flex justify-center"><Logo /></div>
        <h1 className="text-xl font-semibold text-center text-gray-900 dark:text-gray-100">Complete your account setup</h1>

        {state === 'checking' && <p role="status" className="text-sm text-center text-gray-500 dark:text-gray-400">Checking your link…</p>}

        {state === 'invalid' && (
          <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">
            <p>{msg}</p>
            <p className="mt-2 text-gray-500 dark:text-gray-400">If your link has expired, ask your administrator to resend the setup email.</p>
          </div>
        )}

        {state === 'ready' && (
          <form onSubmit={submit} noValidate className="flex flex-col gap-3">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Hello {info?.first_name || info?.username}. Choose a password for <strong>{info?.username}</strong> ({info?.email}).
            </p>
            {err && <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-sm text-red-700 dark:text-red-400">{err}</div>}
            <div className="field">
              <label className="field-label" htmlFor="setup-pw">New password</label>
              <input id="setup-pw" type={show ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)}
                autoComplete="new-password" autoFocus disabled={busy} aria-describedby="setup-rules" />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="setup-pw2">Confirm password</label>
              <input id="setup-pw2" type={show ? 'text' : 'password'} value={pw2} onChange={e => setPw2(e.target.value)}
                autoComplete="new-password" disabled={busy} />
            </div>
            <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Show passwords</label>
            <p id="setup-rules" className="text-xs text-gray-500 dark:text-gray-400">{RULES}</p>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
          </form>
        )}

        {state === 'done' && (
          <div role="status" className="flex flex-col gap-3">
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">✓ {msg}</div>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/login')}>Go to sign in</button>
          </div>
        )}
        <p className="text-center text-xs text-gray-500 dark:text-gray-400"><Link to="/login" className="underline">Back to sign in</Link></p>
      </main>
    </div>
  );
}
