/**
 * SecurityPolicy.jsx — Admin only (backend enforces super-admin for writes/reads).
 * Site-wide password expiry policy: force every user to change their
 * password after N days. 0 = disabled.
 */
import { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';

/** NFR-15: rolling 30-day backup success rate + last run. */
function BackupCard() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.get('/admin/backups/').then(r => setD(r.data)).catch(e => setErr(apiErrMsg(e))); }, []);
  const ok = d && (d.success_rate_pct == null || d.success_rate_pct >= d.target_pct);
  return (
    <div className="card flex flex-col gap-3 mb-6" data-testid="backup-card">
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Backups</h2>
      {err && <div className="text-sm text-red-700 dark:text-red-400">{err}</div>}
      {!d ? <div className="text-sm text-gray-500 dark:text-gray-400">Loading…</div> : (
        <>
          <div className="flex flex-wrap gap-6 text-sm">
            <div><div className={`text-2xl font-bold ${ok ? 'text-emerald-400' : 'text-red-400'}`}>
              {d.success_rate_pct == null ? '—' : `${d.success_rate_pct}%`}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">success, last {d.window_days} days (target {d.target_pct}%)</div></div>
            <div><div className="text-2xl font-bold text-gray-900 dark:text-gray-100">{d.runs}</div><div className="text-xs text-gray-500 dark:text-gray-400">runs</div></div>
            <div><div className="text-sm text-gray-900 dark:text-gray-200">{d.last ? `${d.last.status.toUpperCase()} · ${new Date(d.last.started_at).toLocaleString()}` : 'No backup yet'}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">last run{d.last?.error ? ` — ${d.last.error}` : ''}</div></div>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">Nightly backup runs automatically (BACKUP_CRON). Restore with <code>python manage.py restore &lt;backup-folder&gt; --confirm</code>.</p>
        </>
      )}
    </div>
  );
}

/** Admin-configurable sign-in lockout duration + session idle timeout. */
function SessionSettingsCard() {
  const [form, setForm]     = useState({ lockout_minutes: '30', idle_timeout_minutes: '30' });
  const [meta, setMeta]     = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');
  const [saved, setSaved]   = useState(false);

  useEffect(() => {
    api.get('/settings/security/')
      .then(r => {
        setForm({ lockout_minutes: String(r.data.lockout_minutes), idle_timeout_minutes: String(r.data.idle_timeout_minutes) });
        setMeta({ by: r.data.updated_by_name, at: r.data.updated_at });
      })
      .catch(err => setError(apiErrMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setError(''); setSaved(false);
    const lock = Number(form.lockout_minutes), idle = Number(form.idle_timeout_minutes);
    if (!Number.isInteger(lock) || lock < 1 || lock > 1440) { setError('Lockout duration must be a whole number of minutes from 1 to 1440.'); return; }
    if (!Number.isInteger(idle) || idle < 1 || idle > 480)  { setError('Idle timeout must be a whole number of minutes from 1 to 480.'); return; }
    setSaving(true);
    try {
      const r = await api.put('/settings/security/', { lockout_minutes: lock, idle_timeout_minutes: idle });
      setMeta({ by: r.data.updated_by_name, at: r.data.updated_at });
      setSaved(true); setTimeout(() => setSaved(false), 2500);
    } catch (err) { setError(apiErrMsg(err)); }
    finally { setSaving(false); }
  };

  return (
    <div className="card flex flex-col gap-4 mb-6" data-testid="session-settings">
      <div>
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Sign-in lockout &amp; session timeout</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
          An account is locked after <strong>5 consecutive failed sign-ins</strong> for the duration below.
          Signed-in users are logged out after the idle timeout; any activity resets the timer.
          Changes apply to new lockouts and to every request from now on.
        </p>
      </div>
      {error && <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">{error}</div>}
      {saved && <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">✓ Settings saved.</div>}
      {loading ? <div className="text-sm text-gray-500 dark:text-gray-400">Loading…</div> : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="field">
              <label className="field-label">Account lockout duration</label>
              <div className="flex items-center gap-2">
                <input type="number" min="1" max="1440" className="w-28" value={form.lockout_minutes}
                  onChange={e => setForm(f => ({ ...f, lockout_minutes: e.target.value }))} />
                <span className="text-sm text-gray-500 dark:text-gray-400">minutes</span>
              </div>
              <span className="field-hint">1–1440. Default 30.</span>
            </div>
            <div className="field">
              <label className="field-label">Session idle timeout</label>
              <div className="flex items-center gap-2">
                <input type="number" min="1" max="480" className="w-28" value={form.idle_timeout_minutes}
                  onChange={e => setForm(f => ({ ...f, idle_timeout_minutes: e.target.value }))} />
                <span className="text-sm text-gray-500 dark:text-gray-400">minutes</span>
              </div>
              <span className="field-hint">1–480. Default 30.</span>
            </div>
          </div>
          {meta?.by && <p className="text-xs text-gray-500 dark:text-gray-400">Last changed by <strong className="text-gray-700 dark:text-gray-300">{meta.by}</strong></p>}
          <div className="flex justify-end pt-2 border-t border-gray-200 dark:border-gray-800">
            <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save Settings'}</button>
          </div>
        </>
      )}
    </div>
  );
}

export default function SecurityPolicy() {
  const [days,      setDays]      = useState('0');
  const [loading,    setLoading]    = useState(true);
  const [saving,     setSaving]     = useState(false);
  const [error,      setError]      = useState('');
  const [saved,      setSaved]      = useState(false);
  const [meta,       setMeta]       = useState(null); // { updated_by_name, updated_at }

  useEffect(() => {
    api.get('/security/password-policy/')
      .then(r => {
        setDays(String(r.data.expiry_days ?? 0));
        setMeta({ updated_by_name: r.data.updated_by_name, updated_at: r.data.updated_at });
      })
      .catch(err => setError(apiErrMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  const enabled = Number(days) > 0;

  const handleSave = async () => {
    setError(''); setSaved(false);
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 365) {
      setError('Enter 0 (disabled) or a whole number of days from 1 to 365.');
      return;
    }
    setSaving(true);
    try {
      const r = await api.patch('/security/password-policy/', { expiry_days: n });
      setMeta({ updated_by_name: r.data.updated_by_name, updated_at: r.data.updated_at });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const fmtDate = iso => {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch { return '—'; }
  };

  return (
    <div className="page">
      <Navbar title="Security Policy" />
      <div className="content narrow animate-fade-up">
        <div className="page-header">
          <div>
            <p className="page-label">Admin</p>
            <h1 className="page-title">Security Policy</h1>
          </div>
        </div>

        <SessionSettingsCard />
        <BackupCard />

        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100 mb-3">Password expiry</h2>

        <div className="flex items-start gap-2.5 bg-blue-500/5 border border-blue-500/10 rounded-lg px-4 py-3.5 text-sm text-gray-500 dark:text-gray-400 leading-relaxed mb-6">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="text-blue-700 dark:text-blue-400 flex-shrink-0 mt-0.5">
            <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.3"/>
            <path d="M8 7v5M8 5v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
          Every user — including admins and auditors — is forced to set a new password once
          this many days have passed since their last change. They'll be redirected to the
          change-password screen on their next action. Set to 0 to disable this policy.
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400 text-sm">
            <span className="spinner" /> Loading policy…
          </div>
        ) : (
          <div className="card flex flex-col gap-4">
            {error && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">
                {error}
              </div>
            )}
            {saved && (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">
                ✓ Policy saved.
              </div>
            )}

            <div className="field">
              <label className="field-label">Force password change every…</label>
              <div className="flex items-center gap-3">
                <input type="number" min="0" max="365" step="1"
                  className="w-32" value={days}
                  onChange={e => setDays(e.target.value)} />
                <span className="text-sm text-gray-500 dark:text-gray-400">days</span>
                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                  enabled ? 'bg-emerald-400/10 text-emerald-400' : 'bg-gray-700 text-gray-400'
                }`}>
                  {enabled ? `Enabled — every ${days} days` : 'Disabled'}
                </span>
              </div>
              <span className="field-hint">0 disables the policy. Otherwise 1–365 days.</span>
            </div>

            {meta?.updated_by_name && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Last changed by <strong className="text-gray-700 dark:text-gray-300">{meta.updated_by_name}</strong> on {fmtDate(meta.updated_at)}
              </p>
            )}

            <div className="flex justify-end pt-2 border-t border-gray-200 dark:border-gray-800">
              <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save Policy'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
