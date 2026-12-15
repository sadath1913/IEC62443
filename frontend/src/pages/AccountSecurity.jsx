/** AccountSecurity.jsx — /account/security : optional two-factor authentication (TOTP). */
import { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';

export default function AccountSecurity() {
  const [status, setStatus] = useState(null);
  const [enrol, setEnrol] = useState(null);       // { secret, otpauth_uri }
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.get('/mfa/status/').then(r => setStatus(r.data)).catch(e => setErr(apiErrMsg(e)));
  useEffect(() => { load(); }, []);

  const run = async (fn, ok) => {
    setErr(''); setMsg(''); setBusy(true);
    try { await fn(); setMsg(ok); setCode(''); setPassword(''); await load(); }
    catch (e) { setErr(apiErrMsg(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="page">
      <Navbar title="Account security" />
      <div className="content narrow animate-fade-up">
        <div className="page-header"><div><p className="page-label">Account</p><h1 className="page-title">Two-factor authentication</h1></div></div>
        <div className="card flex flex-col gap-4" data-testid="mfa-card">
          <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
            Add a second sign-in step using an authenticator app (Google/Microsoft Authenticator, FreeOTP, …).
            After you enable it, sign-in needs your password <strong>and</strong> a 6-digit code.
          </p>
          {err && <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-sm text-red-700 dark:text-red-400">{err}</div>}
          {msg && <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">{msg}</div>}
          {!status ? <div className="text-gray-500 dark:text-gray-400 text-sm">Loading…</div> : status.enabled ? (
            <>
              <div className="text-sm text-emerald-700 dark:text-emerald-400 font-semibold">✓ Two-factor authentication is ON.</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="field"><label className="field-label">Current password</label>
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" /></div>
                <div className="field"><label className="field-label">Authenticator code</label>
                  <input value={code} onChange={e => setCode(e.target.value)} maxLength={6} inputMode="numeric" /></div>
              </div>
              <div><button className="btn text-red-700 dark:text-red-400" disabled={busy || !password || code.length !== 6}
                onClick={() => run(() => api.post('/mfa/disable/', { password, code }), 'Two-factor authentication disabled.')}>
                Disable two-factor authentication</button></div>
            </>
          ) : enrol ? (
            <>
              <p className="text-sm text-gray-700 dark:text-gray-300">1. In your authenticator app choose <em>Add account → Enter a setup key</em> and enter:</p>
              <code className="block px-3 py-2 rounded bg-white dark:bg-gray-900 text-emerald-700 dark:text-emerald-300 tracking-widest break-all select-all" data-testid="mfa-secret">{enrol.secret}</code>
              <p className="text-xs text-gray-500 dark:text-gray-400 break-all">Or open this link on a device with an authenticator: {enrol.otpauth_uri}</p>
              <p className="text-sm text-gray-700 dark:text-gray-300">2. Enter the 6-digit code it shows to confirm:</p>
              <div className="flex gap-2 items-center">
                <input className="w-40" value={code} onChange={e => setCode(e.target.value)} maxLength={6} inputMode="numeric" placeholder="123456" />
                <button className="btn btn-primary" disabled={busy || code.length !== 6}
                  onClick={() => run(async () => { await api.post('/mfa/confirm/', { code }); setEnrol(null); }, 'Two-factor authentication enabled.')}>
                  Confirm &amp; enable</button>
              </div>
            </>
          ) : (
            <div><button className="btn btn-primary" disabled={busy}
              onClick={async () => { setErr(''); try { const r = await api.post('/mfa/enroll/'); setEnrol(r.data); } catch (e) { setErr(apiErrMsg(e)); } }}>
              Set up two-factor authentication</button></div>
          )}
        </div>
      </div>
    </div>
  );
}
