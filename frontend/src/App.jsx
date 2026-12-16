import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ThemeProvider }          from './context/ThemeContext';
import { AuthProvider, useAuth }  from './context/AuthContext';
import { initCsrf }               from './api/axios';

import Login           from './pages/Login';
import Dashboard       from './pages/Dashboard';
import Create          from './pages/Create';
import SelectType      from './pages/SelectType';
import Questions       from './pages/Questions';
import ViewAudits      from './pages/ViewAudits';
import UserManagement  from './pages/UserManagement';
import TypeBuilder     from './pages/TypeBuilder';
import NewChecklistType from './pages/NewChecklistType';
import EditChecklistType from './pages/EditChecklistType';
import ChecklistDetail from './pages/ChecklistDetail';
import AuditSummary    from './pages/AuditSummary';
import SelectCompany   from './pages/SelectCompany';
import Companies       from './pages/Companies';
import CompanyAudits   from './pages/CompanyAudits';
import ActivityLog     from './pages/ActivityLog';
import SecurityPolicy  from './pages/SecurityPolicy';
import ForcePasswordChange from './pages/ForcePasswordChange';
import Findings        from './pages/Findings';
import Tracker         from './pages/Tracker';
import Search          from './pages/Search';
import Guide           from './pages/Guide';
import SetupAccount    from './pages/SetupAccount';
import TourHost        from './components/TourHost';
import AccountSecurity from './pages/AccountSecurity';
import CompanyAssets   from './pages/CompanyAssets';
import AssistantWidget from './components/AssistantWidget';

function AuthErrorScreen() {
  const { authError, retryAuth } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm glass-strong p-8 text-center">
        <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-2">Cannot reach the server</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">{authError}</p>
        <button type="button" onClick={retryAuth}
          className="w-full py-2.5 rounded-lg bg-blue-600 text-white text-sm font-semibold shadow-sm
                     hover:bg-blue-700 transition-colors dark:hover:bg-blue-500">
          Retry
        </button>
      </div>
    </div>
  );
}

function PrivateRoute({ children }) {
  const { user, loading, authError } = useAuth();
  const location = useLocation();
  if (loading) return <div className="app-loading">Loading…</div>;
  // API unreachable (network/TLS/proxy/5xx) is not a logout — offer a retry
  // instead of bouncing to /login, which looked like "refresh logs me out".
  if (!user && authError) return <AuthErrorScreen />;
  if (!user)   return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (user.must_change_password) return <ForcePasswordChange />;
  return children;
}

function RoleRoute({ children, allowed }) {
  const { user, loading, role, authError } = useAuth();
  const location = useLocation();
  if (loading) return <div className="app-loading">Loading…</div>;
  if (!user && authError) return <AuthErrorScreen />;
  if (!user)               return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (user.must_change_password) return <ForcePasswordChange />;
  if (!allowed.includes(role)) return <Navigate to="/" replace />;
  return children;
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="app-loading">Loading…</div>;
  return !user ? children : <Navigate to="/" replace />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
      <Route path="/setup-account" element={<SetupAccount />} />
      <Route path="/"      element={<PrivateRoute><Dashboard /></PrivateRoute>} />

      {/* ── Conduct Audit flow ─────────────────────────────────────────── */}
      {/* Step 1: Select / create company */}
      <Route path="/audit/new"
        element={<RoleRoute allowed={['admin','auditor']}><SelectCompany /></RoleRoute>} />
      {/* Step 2: Select one or more checklists */}
      <Route path="/audit/checklists"
        element={<RoleRoute allowed={['admin','auditor']}><SelectType /></RoleRoute>} />
      {/* Step 2: Enter details (also used by TypeBuilder shortcut) */}
      <Route path="/audit/details"
        element={<RoleRoute allowed={['admin','auditor']}><Create /></RoleRoute>} />
      {/* Legacy redirect — TypeBuilder shortcut uses /create?subtype_id=... */}
      <Route path="/create"
        element={<RoleRoute allowed={['admin','auditor']}><Create /></RoleRoute>} />

      {/* ── Audit questionnaire ────────────────────────────────────────── */}
      <Route path="/questions/:id"
        element={<PrivateRoute><Questions /></PrivateRoute>} />

      {/* ── View Audits (renamed from /checklists) ─────────────────────── */}
      <Route path="/audits"      element={<PrivateRoute><ViewAudits /></PrivateRoute>} />
      <Route path="/audits/by-company"
        element={<PrivateRoute><CompanyAudits /></PrivateRoute>} />
      {/* Keep /checklists as redirect for backward compatibility */}
      <Route path="/checklists"  element={<Navigate to="/audits" replace />} />
      <Route path="/checklists/:id/detail"
        element={<PrivateRoute><ChecklistDetail /></PrivateRoute>} />
      <Route path="/audits/:id/summary"
        element={<PrivateRoute><AuditSummary /></PrivateRoute>} />
      <Route path="/audits/:id/findings"
        element={<PrivateRoute><Findings /></PrivateRoute>} />
      <Route path="/guide"   element={<PrivateRoute><Guide /></PrivateRoute>} />
      <Route path="/tracker" element={<PrivateRoute><Tracker /></PrivateRoute>} />
      <Route path="/search"  element={<PrivateRoute><Search /></PrivateRoute>} />
      <Route path="/account/security" element={<PrivateRoute><AccountSecurity /></PrivateRoute>} />
      <Route path="/companies/:id/assets"
        element={<RoleRoute allowed={['admin','auditor','viewer']}><CompanyAssets /></RoleRoute>} />

      {/* ── Admin ──────────────────────────────────────────────────────── */}
      <Route path="/users"
        element={<RoleRoute allowed={['admin']}><UserManagement /></RoleRoute>} />
      <Route path="/companies"
        element={<RoleRoute allowed={['admin','auditor']}><Companies /></RoleRoute>} />
      <Route path="/type-builder"
        element={<RoleRoute allowed={['admin']}><TypeBuilder /></RoleRoute>} />
      <Route path="/checklist-type/new"
        element={<RoleRoute allowed={['admin']}><NewChecklistType /></RoleRoute>} />
      <Route path="/checklist-type/edit"
        element={<RoleRoute allowed={['admin']}><EditChecklistType /></RoleRoute>} />
      <Route path="/activity"
        element={<RoleRoute allowed={['admin']}><ActivityLog /></RoleRoute>} />
      <Route path="/security-policy"
        element={<RoleRoute allowed={['admin']}><SecurityPolicy /></RoleRoute>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  const [csrfReady, setCsrfReady] = useState(false);

  useEffect(() => {
    initCsrf()
      .catch(() => {})
      .finally(() => setCsrfReady(true));
  }, []);

  if (!csrfReady) {
    return (
      <ThemeProvider>
        <div className="app-loading">Loading…</div>
      </ThemeProvider>
    );
  }

  // BrowserRouter must wrap AuthProvider so AuthContext can use useNavigate
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
          <TourHost />
          <AssistantWidget />
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
