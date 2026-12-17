import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Logo from './Logo';
import '../styles/sidebar.css';

/* Event listened to by AssistantWidget. */
const OPEN_ASSISTANT_EVENT = 'icat:open-assistant';

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const ICONS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
    </>
  ),
  plus: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  list: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  building: (
    <path d="M4 21V6a1 1 0 011-1h7a1 1 0 011 1v15M13 21v-9a1 1 0 011-1h5a1 1 0 011 1v9M2 21h20M8 9h1M8 13h1M8 17h1" />
  ),
  alert: <path d="M12 3.5l9.5 16.5h-19L12 3.5zM12 10v4.5M12 17.2h.01" />,
  checklist: (
    <path d="M9 6h11M9 12h11M9 18h11M3.5 6.5L5 8l2.5-3M3.5 12.5L5 14l2.5-3M3.5 18.5L5 20l2.5-3" />
  ),
  server: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01" />
    </>
  ),
  folder: (
    <path d="M3 7a2 2 0 012-2h4l2 2.5h8a2 2 0 012 2V18a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
  ),
  chart: (
    <>
      <path d="M3 21h18" />
      <rect x="5" y="11" width="3.5" height="7" rx="1" />
      <rect x="10.5" y="5" width="3.5" height="13" rx="1" />
      <rect x="16" y="9" width="3.5" height="9" rx="1" />
    </>
  ),
  sparkles: (
    <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM18.5 15l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1z" />
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0113 0M16 4.8a3.5 3.5 0 010 6.4M18 14.3A6.5 6.5 0 0121.5 20" />
    </>
  ),
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  settings: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </>
  ),
  createChecklist: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M8 8h5M8 12h5M8 16h3" />
      <path d="M17 11v6M14 14h6" />
    </>
  ),

  editChecklist: (
    <>
      <rect x="3" y="3" width="14" height="18" rx="2.5" />
      <path d="M7 8h6M7 12h4" />
      <path d="M14.5 16.5l5.5-5.5 2 2-5.5 5.5-2.5.5z" />
    </>
  ),
};

function NavIcon({ name, size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Navigation structure                                                */
/* ------------------------------------------------------------------ */

const sections = [
  {
    heading: 'Overview',
    items: [{ label: 'Dashboard', path: '/', icon: 'dashboard' }],
  },
  {
    heading: 'Audits',
    items: [
      { label: 'Conduct Audit', path: '/audit/new', icon: 'plus' },
      { label: 'View Audits', path: '/audits', icon: 'list' },
      { label: 'Company Wise Audits', path: '/companies', icon: 'building' },
      { label: 'Findings', path: '/tracker', icon: 'alert' },
    ],
  },
  {
    heading: 'Library',
    items: [
      { label: 'Create Checklist', path: '/checklist-type/new', icon: 'createChecklist' },
      {
        label: 'Edit Checklist',
        path: '/checklist-type/edit',
        icon: 'editChecklist',
        adminOnly: true,
      },
      { label: 'Assets', path: null, icon: 'server' },
      { label: 'Evidence Repository', path: null, icon: 'folder' },
      { label: 'Reports', path: null, icon: 'chart' },
    ],
  },
  {
    heading: 'Help',
    items: [
      { label: 'AI Assistant', action: 'assistant', icon: 'sparkles', badge: 'AI' },
    ],
  },
];

const adminItems = [
  { label: 'Users & Roles', path: '/users', icon: 'users' },
  { label: 'Activity Log', path: '/activity', icon: 'activity' },
  { label: 'System Settings', path: '/security-policy', icon: 'settings' },
];

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function Sidebar({ open, onClose }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const {
    user,
    role,
    logout,
    isAdmin,
    isSuperAdmin,
  } = useAuth();

  const displayName =
    user?.full_name ||
    user?.name ||
    user?.username ||
    user?.email ||
    'Logged-in User';

  const roleLabel = isSuperAdmin
    ? 'SuperAdmin'
    : role === 'admin'
      ? 'Admin'
      : role === 'auditor'
        ? 'Auditor'
        : role || 'User';

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(word => word[0])
    .join('')
    .toUpperCase() || '?';

  // Close with Escape while the drawer is open.
  useEffect(() => {
    if (!open) return undefined;

    const onKey = event => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleNavigate = path => {
    if (!path) return;
    navigate(path);
    onClose();
  };

  const handleItem = item => {
    if (item.action === 'assistant') {
      onClose();
      window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT));
      return;
    }

    handleNavigate(item.path);
  };

  const handleLogout = async () => {
    onClose();
    await logout();
  };

  const isActive = path => {
    if (!path) return false;
    if (path === '/') return location.pathname === '/';

    return location.pathname === path ||
      location.pathname.startsWith(`${path}/`);
  };

  const renderItem = item => {
    const enabled = Boolean(item.path || item.action);
    const active = isActive(item.path);

    return (
      <button
        key={item.label}
        type="button"
        onClick={() => handleItem(item)}
        disabled={!enabled}
        aria-current={active ? 'page' : undefined}
        title={enabled ? undefined : 'Coming soon'}
        className={[
          'sb-item',
          active ? 'sb-active' : '',
          enabled ? '' : 'sb-disabled',
          item.action ? 'sb-assistant' : '',
        ].join(' ').trim()}
      >
        <span className="sb-icon"><NavIcon name={item.icon} /></span>
        <span className="sb-label">{item.label}</span>
        {item.badge && <span className="sb-badge">{item.badge}</span>}
        {!enabled && <span className="sb-soon">Soon</span>}
      </button>
    );
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className={`sb-backdrop ${open ? 'sb-backdrop-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Sidebar */}
      <aside
        className={`sb ${isDark ? 'sb-dark' : ''} ${open ? 'sb-open' : ''}`}
        aria-label="Main navigation"
        aria-hidden={!open}
      >
        {/* Header */}
        <div className="sb-header">
          <span className="sb-logo"><Logo size={30} /></span>

          <div className="sb-brand">
            <h2>OT CyberGuard</h2>
            <p>IEC 62443 Compliance Audit</p>
          </div>

          <button
            type="button"
            className="sb-close"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Navigation */}
        <nav className="sb-nav sidebar-scrollbar">
          {sections.map(section => {
            const visibleItems = section.items.filter(
              item => !item.adminOnly || isAdmin || isSuperAdmin
            );

            return (
              <div key={section.heading} className="sb-group">
                <p className="sb-heading">{section.heading}</p>
                {visibleItems.map(renderItem)}
              </div>
            );
          })}

          {(isAdmin || isSuperAdmin) && (
            <div className="sb-group">
              <p className="sb-heading">Administration</p>
              {adminItems.map(renderItem)}
            </div>
          )}
        </nav>

        {/* Logged-in user */}
        <div className="sb-footer">
          <div className="sb-user">
            <span className="sb-avatar">{initials}</span>

            <div className="sb-user-text">
              <p title={displayName}>{displayName}</p>
              <span className="sb-role">{roleLabel}</span>
            </div>

            <button
              type="button"
              className="sb-logout"
              onClick={handleLogout}
              title="Logout"
              aria-label="Logout"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}