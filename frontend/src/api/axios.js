import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
});

// ── CSRF cookie ───────────────────────────────────────────────────────────────
function getCsrfCookie() {
  const match = document.cookie
    .split(';')
    .map(c => c.trim())
    .find(c => c.startsWith('csrftoken='));
  return match ? decodeURIComponent(match.split('=')[1]) : null;
}

let _csrfPromise = null;
async function refreshCsrf() {
  if (!_csrfPromise) {
    _csrfPromise = axios
      .get('/api/csrf/', { withCredentials: true })
      .finally(() => { _csrfPromise = null; });
  }
  try { await _csrfPromise; } catch { /* backend down — proceed anyway */ }
  return getCsrfCookie();
}

// ── Error classification ──────────────────────────────────────────────────────
export function classifyError(err) {
  if (!err?.response || err.message === 'Network Error') return 'network';
  const status = err.response.status;
  const detail = (err?.response?.data?.detail || '').toLowerCase();

  if (status === 401) return 'session';

  if (status === 403) {
    // DRF returns 403 (not 401) when session cookie is absent/expired
    if (detail === 'authentication credentials were not provided.') return 'session';
    if (detail.includes('csrf') ||
        detail.includes('token missing') ||
        detail.includes('token mismatch')) return 'csrf';
    return 'permission';
  }

  if (status === 400) return 'validation';
  if (status >= 500)  return 'server';
  return 'other';
}

// ── Human-readable error message ─────────────────────────────────────────────
export function apiErrMsg(err) {
  if (!err) return 'Unknown error.';
  // Errors thrown by our own code (e.g. new Error('Report generation failed.'))
  // are not HTTP/network errors. Show their own text instead of mislabelling
  // them as "Cannot reach the API".
  if (!err.response && !err.isAxiosError && err.message) return err.message;
  const type   = classifyError(err);
  const data   = err?.response?.data;
  const detail = data?.detail;
  const status = err?.response?.status;

  switch (type) {
    case 'network':
      return 'Cannot reach the API. Start the backend, then tap refresh to try again.';
    case 'session':
      return 'Your session has expired. Please log in again.';
    case 'csrf':
      return 'Request failed (security token). Please refresh the page and try again.';
    case 'permission':
      return detail || 'You do not have permission to perform this action.';
    case 'validation':
      if (detail) return detail;
      if (typeof data === 'string') return data;
      if (data && typeof data === 'object')
        return Object.entries(data)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
          .join(' · ');
      return 'Validation error. Please check your input.';
    case 'server':
      return `Server error (${status}). Please try again.`;
    default:
      return detail || `Request failed (${status}).`;
  }
}

// ── Request interceptor: attach CSRF token on every mutating request ──────────
api.interceptors.request.use(async config => {
  if (['post','put','patch','delete'].includes(config.method?.toLowerCase())) {
    let token = getCsrfCookie();
    if (!token) token = await refreshCsrf();
    if (token) config.headers['X-CSRFToken'] = token;
  }
  return config;
});

// ── Response interceptor: retry once on CSRF errors ──────────────────────────
api.interceptors.response.use(
  res => res,
  async err => {
    const type   = classifyError(err);
    const config = err?.config;
    if (type === 'csrf' && config && !config._csrfRetried) {
      config._csrfRetried = true;
      try {
        const token = await refreshCsrf();
        if (token) config.headers['X-CSRFToken'] = token;
        return await api(config);
      } catch (retryErr) {
        return Promise.reject(retryErr);
      }
    }

    // A logged-in user can occasionally see a single spurious 401/403
    // "Authentication credentials were not provided" on the very first
    // request right after login (e.g. the session cookie landing a beat
    // late in some browsers). Before treating that as a real sign-out,
    // confirm with /me/ — if the session is in fact valid, retry the
    // original request once instead of showing a dead-end error.
    if (type === 'session' && config && !config._sessionRetried && config.url !== '/me/') {
      config._sessionRetried = true;
      try {
        await api.get('/me/');
        return await api(config);
      } catch {
        // Session really is gone — fall through and surface the original error.
      }
    }

    return Promise.reject(err);
  }
);

// ── Boot: always fetch a fresh CSRF token before any request fires ────────────
export async function initCsrf() {
  await refreshCsrf();
}

export default api;
