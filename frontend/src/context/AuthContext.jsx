import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { apiErrMsg } from '../api/axios';
import useSessionTimeout from '../hooks/useSessionTimeout';
import SessionWarning    from '../components/SessionWarning';

const AuthContext = createContext();

// Inner component — needs to be inside BrowserRouter to use useNavigate
export function AuthProviderInner({ children }) {
  const [user,    setUser]    = useState(null);
  const [loading, setLoading] = useState(true);
  // Non-auth failure of the initial session check (network error, proxy down,
  // 5xx, …). This is NOT a logout — redirecting to /login would masquerade a
  // connectivity problem as an expired session (e.g. a refresh that briefly
  // cannot reach the API). Routes show an error + Retry screen instead.
  const [authError, setAuthError] = useState('');
  // One-shot success notice (e.g. after a password change) shown as a toast.
  // Needed because a successful forced password change immediately unmounts
  // the change-password screen, leaving nowhere inline to show the message.
  const [flash,   setFlash]   = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => setFlash(''), 5000);
    return () => clearTimeout(t);
  }, [flash]);

  // Distinguish "not logged in" from "API unreachable":
  //   • HTTP response with status < 500 (401/403/…) → genuinely unauthenticated → logout flow.
  //   • No response (network/DNS/TLS error, proxy down) or 5xx → keep the
  //     logged-out redirect away; surface authError with a Retry button.
  const checkAuth = useCallback(async () => {
    setLoading(true);
    setAuthError('');
    try {
      const res = await api.get('/me/');
      setUser(res.data);
    } catch (err) {
      const status = err?.response?.status;
      if (!err?.response || (typeof status === 'number' && status >= 500)) {
        setUser(null);
        setAuthError(apiErrMsg(err) || 'Cannot reach the API. Check your connection and try again.');
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { checkAuth(); }, [checkAuth]);

  // ── Real-time forced logout ──────────────────────────────────────────────────
  // Pushed by the backend the instant an admin disables this account, resets
  // its password, or the account signs in elsewhere (single active session).
  useEffect(() => {
    if (!user?.id) return undefined;

    const source = new EventSource('/api/events/', { withCredentials: true });
    const handleForceLogout = () => {
      source.close();
      setUser(null);
      navigate('/login', {
        replace: true,
        state: { notice: 'You were signed out because your account or session was changed by an administrator.' },
      });
    };
    // Phase 1 (ML): forward audit-change notices so open pages refresh.
    const forward = (ev) => (e) => {
      try {
        const data = e?.data ? JSON.parse(e.data) : {};
        window.dispatchEvent(new CustomEvent('icat:audit-changed', { detail: { event: ev, ...data } }));
      } catch { /* ignore malformed SSE payloads */ }
    };
    const fwdMaturity = forward('maturity.updated');
    const fwdEvidence = forward('evidence.updated');
    const fwdZone = forward('zone.updated');
    source.addEventListener('force_logout', handleForceLogout);
    source.addEventListener('maturity.updated', fwdMaturity);
    source.addEventListener('evidence.updated', fwdEvidence);
    source.addEventListener('zone.updated', fwdZone);

    return () => {
      source.removeEventListener('force_logout', handleForceLogout);
      source.removeEventListener('maturity.updated', fwdMaturity);
      source.removeEventListener('evidence.updated', fwdEvidence);
      source.removeEventListener('zone.updated', fwdZone);
      source.close();
    };
  }, [user?.id, navigate]);

  const login = async (username, password, extra = {}) => {
    const res = await api.post('/login/', { username, password, ...extra });
    setUser(res.data);
    setAuthError('');
    return res.data;
  };

  const changePassword = async (currentPassword, newPassword) => {
    const res = await api.post('/password/change/', {
      current_password: currentPassword,
      new_password: newPassword,
    });
    const me = await api.get('/me/');
    setUser(me.data);
    setFlash(res.data?.detail || 'Password updated successfully.');
    return res.data;
  };

  const logout = useCallback(async () => {
    try { await api.post('/logout/'); } catch { /* ignore */ }
    setUser(null);
    setAuthError('');
    navigate('/login', { replace: true });
  }, [navigate]);

  // ── Session timeout ──────────────────────────────────────────────────────────
  const { showWarning, secondsLeft, stayLoggedIn } = useSessionTimeout({
    enabled:  Boolean(user),   // only track when logged in
    onLogout: logout,
    idleMinutes: user?.idle_timeout_minutes,           // Admin-configured (default 30)
    onKeepAlive: () => api.get('/me/'),                // refreshes the server idle timer
  });

  const role         = user?.role ?? null;
  const isAdmin      = role === 'admin';
  const isAuditor    = role === 'auditor';
  const isViewer     = role === 'viewer';
  const isSuperAdmin = Boolean(user?.is_superuser);
  const canCreate = isAdmin || isAuditor;
  const canDelete = isAdmin;
  const canEdit   = (checklist) => {
    if (!checklist) return false;
    if (isAdmin) return true;
    // Backend-computed effective access takes precedence (handles shared audits).
    if (checklist.my_access === 'edit') return true;
    if (checklist.my_access === 'view') return false;
    // Fallback for legacy payloads without my_access.
    return isAuditor && String(checklist.author) === String(user?.id);
  };

  return (
    <AuthContext.Provider value={{
      user, loading, login, logout, changePassword,
      authError, retryAuth: checkAuth,
      mustChangePassword: Boolean(user?.must_change_password),
      role, isAdmin, isAuditor, isViewer, isSuperAdmin,
      canCreate, canEdit, canDelete,
      flash, dismissFlash: () => setFlash(''),
    }}>
      {children}

      {/* One-shot success toast — rendered at root so it overlays everything */}
      {flash && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] max-w-md w-[calc(100%-2rem)]
                        rounded-lg bg-emerald-500/95 border border-emerald-400/40
                        px-4 py-3 text-sm text-white shadow-lg">
          <div className="flex items-start gap-2">
            <span aria-hidden="true">✓</span>
            <span className="flex-1">{flash}</span>
            <button type="button" aria-label="Dismiss"
              className="opacity-80 hover:opacity-100 transition-opacity"
              onClick={() => setFlash('')}>✕</button>
          </div>
        </div>
      )}

      {/* Session expiry warning — rendered at root so it overlays everything */}
      {showWarning && (
        <SessionWarning
          secondsLeft={secondsLeft}
          onStay={stayLoggedIn}
          onLogout={logout}
        />
      )}
    </AuthContext.Provider>
  );
}

// Thin wrapper — BrowserRouter must be the outer ancestor
export function AuthProvider({ children }) {
  return <AuthProviderInner>{children}</AuthProviderInner>;
}

export const useAuth = () => useContext(AuthContext);
