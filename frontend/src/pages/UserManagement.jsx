import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import { ConfirmDeleteModal } from './TypeBuilder';

const ROLES = ['admin', 'auditor', 'viewer'];
const ROLE_META = {
  admin:   { label: 'Admin',   desc: 'Full access — create, edit, delete, manage users' },
  auditor: { label: 'Auditor', desc: 'Create & edit own checklists only' },
  viewer:  { label: 'Client / Viewer',  desc: 'Read-only access to the audits shared with them' },
};
const ROLE_CLS = {
  admin:   'bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20',
  auditor: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20',
  viewer:  'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-600',
};

const EMPTY_FORM = { username: '', email: '', first_name: '', last_name: '', role: 'viewer', password: '', is_active: true };

// Status shown in the user list: approval + password-setup progress, never colour alone (text label always shown).
function statusInfo(u) {
  const amber = { cls: 'bg-amber-400/10 text-amber-700 dark:text-amber-400', dot: 'bg-amber-400' };
  const red = { cls: 'bg-red-400/10 text-red-700 dark:text-red-400', dot: 'bg-red-400' };
  if (u.approval_status === 'pending') return { ...amber, label: 'Pending approval' };
  if (u.approval_status === 'rejected') return { ...red, label: 'Rejected' };
  const st = u.setup?.state;
  if (u.approval_status === 'approved' && st === 'email_failed') return { ...red, label: 'Setup email failed' };
  if (u.approval_status === 'approved' && st === 'expired') return { ...amber, label: 'Setup link expired' };
  if (u.approval_status === 'approved' && (st === 'awaiting_setup' || st === 'no_setup_email')) return { ...amber, label: 'Awaiting password setup' };
  return u.is_active ? { cls: 'bg-emerald-400/10 text-emerald-700 dark:text-emerald-400', dot: 'bg-emerald-400', label: 'Active' } : { ...amber, label: 'Inactive' };
}

export default function UserManagement() {
  const { user: me } = useAuth();

  const [users,    setUsers]    = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [modal,    setModal]    = useState(null);
  const [selected, setSelected] = useState(null);
  const [form,     setForm]     = useState(EMPTY_FORM);
  const [saving,   setSaving]   = useState(false);
  const [error,    setError]    = useState('');
  const [deleting, setDeleting] = useState(null);
  const [query,    setQuery]    = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null); // user obj | null
  const [credential, setCredential] = useState(null); // { username, password } | null
  const [notice, setNotice] = useState(null);           // { ok, text, warnings } — result of activate / resend
  const [busyId, setBusyId] = useState(null);

  // Activation = approve a pending registration → the user gets a secure e-mail link to choose their own password.
  const showResult = (data, okText) => setNotice({
    ok: data.emailed !== false, text: data.detail || okText, warnings: data.link_warnings || [] });
  const activate = async u => {
    if (busyId) return;
    if (!window.confirm(`Activate ${u.username} as ${ROLE_META[u.role]?.label || u.role}?\n\nA setup link will be emailed to ${u.email}.`)) return;
    setBusyId(u.id); setError('');
    try { const r = await api.post(`/registrations/${u.id}/approve/`, { role: u.role }); showResult(r.data, 'Activated.'); await loadUsers(false); }
    catch (err) { setNotice({ ok: false, text: apiErrMsg(err), warnings: [] }); }
    finally { setBusyId(null); }
  };
  const resend = async u => {
    if (busyId) return;
    setBusyId(u.id); setError('');
    try { const r = await api.post(`/users/${u.id}/resend-setup/`); showResult(r.data, 'Setup email sent.'); await loadUsers(false); }
    catch (err) { setNotice({ ok: false, text: apiErrMsg(err), warnings: [] }); await loadUsers(false); }
    finally { setBusyId(null); }
  };
  const [showPassword, setShowPassword] = useState(false);

  const loadUsers = useCallback((showSpinner = true) => {
    if (showSpinner) setLoading(true);
    api.get('/users/')
      .then(res => { if (Array.isArray(res.data)) setUsers(res.data); })
      .catch(() => {})
      .finally(() => { if (showSpinner) setLoading(false); });
  }, []);

  useEffect(() => { loadUsers(); }, [loadUsers]);

  const filtered = users.filter(u => {
    const q = query.toLowerCase();
    return u.username.toLowerCase().includes(q) ||
           (u.email || '').toLowerCase().includes(q) ||
           (u.role  || '').toLowerCase().includes(q);
  });

  const openCreate = () => { setForm(EMPTY_FORM); setError(''); setSelected(null); setShowPassword(false); setModal('create'); };
  const openEdit   = (u) => {
    setForm({ username: u.username, email: u.email || '', first_name: u.first_name || '',
      last_name: u.last_name || '', role: u.role || 'viewer', password: '', is_active: u.is_active ?? true });
    setError(''); setSelected(u); setShowPassword(false); setModal('edit');
  };
  const closeModal = () => { setModal(null); setSelected(null); setError(''); setShowPassword(false); };
  const setField   = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSave = async () => {
    setError('');
    if (!form.username.trim()) { setError('Username is required.'); return; }
    if (!form.first_name.trim()) { setError('First name is required.'); return; }
    if (!form.email.trim()) { setError('Email is required.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError('Enter a valid email address.'); return; }
    if (modal === 'create' && !form.password) { setError('Password is required for new users.'); return; }
    setSaving(true);
    try {
      const payload = { ...form };
      if (modal === 'edit' && !payload.password) delete payload.password;
      if (modal === 'create') {
        const r = await api.post('/users/', payload);
        if (r.data) setUsers(prev => [r.data, ...prev]);
        closeModal(); loadUsers(false);
      } else {
        const r = await api.patch(`/users/${selected.id}/`, payload);
        if (r.data) setUsers(prev => prev.map(u => u.id === r.data.id ? r.data : u));
        closeModal(); loadUsers(false);
        if (r.data && 'emailed' in r.data) showResult(r.data, 'Account activated.');
        if (r.data?.default_password) {
          setCredential({ username: r.data.username, password: r.data.default_password });
        }
      }
    } catch (err) { setError(apiErrMsg(err)); } finally { setSaving(false); }
  };

  const requestDelete = (u) => {
    if (u.id === me?.id || u.is_superuser) return;
    setDeleteTarget(u);
  };

  const performDelete = async (u) => {
    setDeleting(u.id);
    try { await api.delete(`/users/${u.id}/`); setUsers(us => us.filter(x => x.id !== u.id)); }
    catch (err) { setError(apiErrMsg(err)); } finally { setDeleting(null); }
  };

  const fmtDate = iso => {
    try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch { return '—'; }
  };

  return (
    <div className="page">
      <Navbar title="User Management" />
      <div className="content animate-fade-up">
        <div className="page-header">
          <div>
            <p className="page-label">Admin</p>
            <h1 className="page-title">User Management</h1>
          </div>
          <button className="btn btn-primary ml-auto" onClick={openCreate}>
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path d="M6.5 1.5v10M1.5 6.5h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
            New User
          </button>
        </div>

        {/* Role legend */}
        <div className="flex flex-wrap gap-3 mb-6">
          {ROLES.map(r => (
            <div key={r} className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_CLS[r]}`}>
                {ROLE_META[r].label}
              </span>
              <span className="text-xs text-gray-500 dark:text-gray-400">{ROLE_META[r].desc}</span>
            </div>
          ))}
        </div>

        {/* Search */}
        <div className="flex items-center gap-3 mb-4">
          <div className="relative flex-1">
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 pointer-events-none"
              width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4"/>
              <path d="M9.5 9.5l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
            </svg>
            <input type="text" placeholder="Search by username, email, or role…"
              className="pl-9 pr-8" value={query} onChange={e => setQuery(e.target.value)} />
            {query && (
              <button className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300"
                onClick={() => setQuery('')}>×</button>
            )}
          </div>
          {query && (
            <span className="text-sm text-gray-500 dark:text-gray-400 flex-shrink-0">
              {filtered.length} result{filtered.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        {notice && (
          <div role={notice.ok ? 'status' : 'alert'} data-testid="activation-notice"
            className={`mb-4 rounded-lg border px-4 py-3 text-sm flex items-start gap-3 ${notice.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500' : 'bg-red-500/10 border-red-500/30 text-red-500'}`}>
            <div className="flex-1">
              <p>{notice.ok ? '✓ ' : '✕ '}{notice.text}</p>
              {notice.warnings.map(w => <p key={w} className="mt-1 text-amber-700 dark:text-amber-400">⚠ {w}</p>)}
            </div>
            <button type="button" className="underline text-xs" onClick={() => setNotice(null)}>Dismiss</button>
          </div>
        )}

        {/* Table */}
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-gray-500 dark:text-gray-400 text-sm">
            <span className="spinner" /> Loading users…
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-4">
            <span className="text-5xl opacity-20">◎</span>
            <p className="text-gray-500 dark:text-gray-400">{query ? 'No users match your search.' : 'No users yet.'}</p>
          </div>
        ) : (
          <div className="card overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="table min-w-full">
                <thead>
                  <tr>
                    <th>#</th><th>Username</th><th>Name</th><th>Email</th>
                    <th>Role</th><th>Status</th><th>Joined</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((u, i) => (
                    <tr key={u.id} className="cursor-pointer" onClick={() => openEdit(u)}>
                      <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{i + 1}</td>
                      <td>
                        <span className="flex items-center gap-2 font-medium text-gray-900 dark:text-gray-100">
                          {u.username}
                          {u.is_superuser && (
                            <span className="px-1.5 py-0.5 rounded-full text-xs bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20"
                              title="Super admin — cannot be deleted">Super Admin</span>
                          )}
                          {u.id === me?.id && (
                            <span className="px-1.5 py-0.5 rounded-full text-xs bg-blue-500/10 text-blue-700 dark:text-blue-400">you</span>
                          )}
                        </span>
                      </td>
                      <td>{[u.first_name, u.last_name].filter(Boolean).join(' ') || '—'}</td>
                      <td>{u.email || '—'}</td>
                      <td>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_CLS[u.role] || 'bg-gray-700 text-gray-400'}`}>
                          {ROLE_META[u.role]?.label || u.role}
                        </span>
                      </td>
                      <td>
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                          statusInfo(u).cls
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${statusInfo(u).dot}`} />
                          {statusInfo(u).label}
                        </span>
                        {u.setup?.state === 'email_failed' && u.setup?.error && (
                          <span className="block text-[11px] text-red-700 dark:text-red-400 mt-0.5 max-w-[220px] truncate" title={u.setup.error}>{u.setup.error}</span>)}
                      </td>
                      <td className="font-mono text-xs text-gray-500 dark:text-gray-400">{fmtDate(u.date_joined)}</td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-1">
                          {['pending', 'rejected'].includes(u.approval_status) && (
                            <button className="btn btn-primary px-2 py-1 text-xs" disabled={busyId === u.id}
                              onClick={e => { e.stopPropagation(); activate(u); }}
                              title="Approve this registration and email the user a secure link to set their password">
                              {busyId === u.id ? 'Activating…' : 'Activate account'}</button>)}
                          {['awaiting_setup', 'email_failed', 'expired', 'no_setup_email'].includes(u.setup?.state) && (
                            <button className="btn px-2 py-1 text-xs" disabled={busyId === u.id}
                              onClick={e => { e.stopPropagation(); resend(u); }}
                              title="Send a new single-use setup link (older links stop working)">
                              {busyId === u.id ? 'Sending…' : 'Resend setup email'}</button>)}
                          <button className="btn btn-ghost px-2 py-1 text-xs"
                            onClick={e => { e.stopPropagation(); openEdit(u); }}>Edit →</button>
                          <button className="btn btn-ghost px-2 py-1 text-xs" title="Remove this user's two-factor authentication (lost device)"
                            onClick={async e => {
                              e.stopPropagation();
                              if (!window.confirm(`Reset two-factor authentication for ${u.username}?`)) return;
                              try { await api.post(`/users/${u.id}/mfa/reset/`); window.alert('Two-factor authentication reset.'); }
                              catch (err) { window.alert(apiErrMsg(err)); }
                            }}>Reset 2FA</button>
                          {u.id !== me?.id && !u.is_superuser && (
                            <button
                              className="flex items-center justify-center bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 p-2 rounded-lg transition-colors hover:bg-red-600 hover:text-white dark:hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed"
                              onClick={e => { e.stopPropagation(); requestDelete(u); }}
                              disabled={deleting === u.id} title="Delete user">
                              {deleting === u.id ? (
                                <span className="spinner w-3.5 h-3.5 border-2" />
                              ) : (
                                <svg width="15" height="15" viewBox="0 0 13 13" fill="none">
                                  <path d="M2 3h9M5 3V2h3v1M4.5 5.5v4M8.5 5.5v4M3 3l.5 7.5h6L10 3"
                                    stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
                                </svg>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={closeModal}>
          <div className="w-full max-w-lg mx-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-2xl overflow-hidden animate-fade-up"
            onClick={e => e.stopPropagation()}>

            {/* Modal header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                {modal === 'create' ? 'Create User' : `Edit — ${selected?.username}`}
              </h2>
              <button className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
                onClick={closeModal}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              </button>
            </div>

            <div className="p-6 flex flex-col gap-4 overflow-y-auto max-h-[70vh]">
              {error && (
                <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="field">
                  <label className="field-label">Username <span className="text-red-700 dark:text-red-400">*</span></label>
                  <input type="text" value={form.username}
                    onChange={e => setField('username', e.target.value)}
                    placeholder="username" autoFocus />
                </div>
                <div className="field">
                  <label className="field-label">
                    Password{' '}
                    {modal === 'edit'
                      ? <span className="text-gray-600 dark:text-gray-300 normal-case">(blank = keep current)</span>
                      : <span className="text-red-700 dark:text-red-400">*</span>}
                  </label>
                  <div className="relative">
                    <input type={showPassword ? 'text' : 'password'} value={form.password}
                      onChange={e => setField('password', e.target.value)}
                      placeholder={modal === 'edit' ? '••••••••' : 'New password'}
                      autoComplete="new-password" className="pr-10" />
                    <button type="button"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-300 transition-colors"
                      onClick={() => setShowPassword(!showPassword)}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      aria-label="Toggle password visibility"
                      tabIndex={-1}
                    >
                      {showPassword ? (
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
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="field">
                  <label className="field-label">First Name <span className="text-red-700 dark:text-red-400">*</span></label>
                  <input type="text" value={form.first_name}
                    onChange={e => setField('first_name', e.target.value)} placeholder="First" />
                </div>
                <div className="field">
                  <label className="field-label">Last Name</label>
                  <input type="text" value={form.last_name}
                    onChange={e => setField('last_name', e.target.value)} placeholder="Last" />
                </div>
              </div>

              <div className="field">
                <label className="field-label">Email <span className="text-red-700 dark:text-red-400">*</span></label>
                <input type="email" value={form.email}
                  onChange={e => setField('email', e.target.value)} placeholder="user@example.com" />
              </div>

              {/* Role */}
              <div className="field">
                <label className="field-label">Role <span className="text-red-700 dark:text-red-400">*</span></label>
                <div className="grid grid-cols-3 gap-2">
                  {ROLES.map(r => (
                    <label key={r}
                      className={`flex flex-col gap-1.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                        form.role === r
                          ? 'border-blue-500/40 bg-blue-500/5'
                          : 'border-gray-700 hover:border-gray-600'
                      }`}>
                      <input type="radio" name="um-role" value={r}
                        checked={form.role === r} onChange={() => setField('role', r)}
                        className="sr-only" />
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium self-start ${ROLE_CLS[r]}`}>
                        {ROLE_META[r].label}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-gray-400 leading-snug">{ROLE_META[r].desc}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Active toggle */}
              <div className="flex items-center justify-between py-2">
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Account Active</span>
                <button
                  type="button"
                  className={`relative w-11 h-6 rounded-full transition-colors ${
                    form.is_active ? 'bg-blue-600' : 'bg-gray-700'
                  }`}
                  onClick={() => setField('is_active', !form.is_active)}
                  role="switch" aria-checked={form.is_active}
                >
                  <div className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                    form.is_active ? 'translate-x-6' : 'translate-x-1'
                  }`} />
                </button>
              </div>

              <div className="border-t border-gray-200 dark:border-gray-800 pt-4 flex items-center justify-end gap-3">
                <button className="btn btn-secondary" onClick={closeModal}>Cancel</button>
                <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                  {saving ? (
                    <span className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Saving…
                    </span>
                  ) : modal === 'create' ? 'Create User' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Default password issued when enabling a self-registered account */}
      {credential && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setCredential(null)}>
          <div className="w-full max-w-md mx-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-2xl p-6"
            onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-1">Account enabled</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              This account had no password set (self-registered). A default password was
              generated — share it securely. The user must change it at first login.
            </p>
            <div className="flex flex-col gap-2 mb-4">
              <div className="field">
                <label className="field-label">Username</label>
                <input type="text" readOnly value={credential.username}
                  onClick={e => e.target.select()} />
              </div>
              <div className="field">
                <label className="field-label">Default Password</label>
                <input type="text" readOnly value={credential.password}
                  className="font-mono" onClick={e => e.target.select()} />
              </div>
            </div>
            <div className="flex justify-end">
              <button className="btn btn-primary" onClick={() => setCredential(null)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Type-to-confirm delete modal */}
      {deleteTarget && (
        <ConfirmDeleteModal
          kind="user"
          name={deleteTarget.username}
          warning={`This permanently deletes the user "${deleteTarget.username}" and revokes their access. This cannot be undone.`}
          onConfirm={async () => { await performDelete(deleteTarget); setDeleteTarget(null); }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
