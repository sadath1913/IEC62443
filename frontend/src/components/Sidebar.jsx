
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Logo from './Logo';

const menuItems = [
  { label: 'Dashboard', path: '/', icon: '▦' },
  { label: 'Conduct Audit', path: '/audit/new', icon: '＋' },
  { label: 'View Audits', path: '/audits', icon: '▤' },
  { label: 'Findings', path: '/tracker', icon: '⚠' },
  { label: 'Company Wise Audits', path: '/companies', icon: '▣' },
  { label: 'Assets', path: null, icon: '⌘' },
  { label: 'Reports', path: null, icon: '▧' },
  { label: 'Checklist Builder', path: '/type-builder', icon: '☷' },
  { label: 'Evidence Repository', path: null, icon: '▤' },
  { label: 'AI Assistant', path: null, icon: '✧' },
];

const adminItems = [
  { label: 'Users & Roles', path: '/users' },
  { label: 'Activity Log', path: '/activity' },
  { label: 'System Settings', path: '/security-policy' },
];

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
    .map((word) => word[0])
    .join('')
    .toUpperCase() || '?';

  const handleNavigate = (path) => {
    if (!path) return;
    navigate(path);
    onClose();
  };

  const handleLogout = async () => {
    onClose();
    await logout();
  };

  const isActive = (path) => {
    if (!path) return false;
    if (path === '/') return location.pathname === '/';

    return location.pathname === path ||
      location.pathname.startsWith(`${path}/`);
  };

  const menuHeadingClass = isDark
    ? 'text-blue-300/70'
    : 'text-gray-400';

  const menuNormalClass = isDark
    ? 'text-blue-100/90 hover:bg-white/10 hover:text-white'
    : 'text-gray-700 hover:bg-blue-50 hover:text-blue-700';

  const menuDisabledClass = isDark
    ? 'text-blue-100/40 cursor-not-allowed'
    : 'text-gray-400 cursor-not-allowed';

  const borderClass = isDark
    ? 'border-white/10'
    : 'border-gray-200';

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 z-[60] bg-slate-950/40
          backdrop-blur-sm transition-opacity duration-300
          ${open
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
          }`}
      />

      {/* Sidebar */}
      <aside
        className={`fixed top-0 left-0 z-[70] h-screen w-[285px]
          flex flex-col overflow-hidden
          transform transition-transform duration-300 ease-in-out
          ${isDark
            ? 'bg-gradient-to-b from-[#101D45] via-[#142653] to-[#0B1738] text-white shadow-2xl border-r border-white/10'
            : 'bg-white text-gray-800 shadow-2xl border-r border-gray-200'
          }
          ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >

        {/* Header */}
        <div
          className={`flex items-center justify-between px-5 h-[76px]
            shrink-0 border-b ${borderClass}`}
        >
          <div className="flex items-center gap-3 min-w-0">

            <div
              className={`flex items-center justify-center
                w-10 h-10 rounded-xl border
                ${isDark
                  ? 'bg-white/10 border-white/10'
                  : 'bg-blue-50 border-blue-100'
                }`}
            >
              <Logo size={32} />
            </div>

            <div className="min-w-0">
              <h2 className={`font-bold text-[15px] tracking-wide
                ${isDark ? 'text-white' : 'text-gray-900'}`}>
                OT CyberGuard
              </h2>

              <p className={`text-[10px] mt-0.5
                ${isDark ? 'text-blue-200/80' : 'text-gray-500'}`}>
                IEC 62443 Compliance Audit
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`w-8 h-8 flex items-center justify-center
              rounded-lg transition-all text-xl
              ${isDark
                ? 'text-blue-200 hover:text-white hover:bg-white/10'
                : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'
              }`}
            aria-label="Close navigation"
          >
            ×
          </button>
        </div>

        {/* Navigation */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-4
          sidebar-scrollbar">

          <p className={`px-3 py-2 mb-2 text-[10px] font-semibold
            uppercase tracking-[2px] ${menuHeadingClass}`}>
            Main Menu
          </p>

          <div className="space-y-1">
            {menuItems.map((item) => {
              const active = isActive(item.path);

              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => handleNavigate(item.path)}
                  disabled={!item.path}
                  className={`group w-full flex items-center gap-3
                    px-3 py-3 rounded-xl text-sm text-left
                    transition-all duration-200
                    ${active
                      ? 'bg-blue-600 text-white shadow-lg shadow-blue-950/20'
                      : item.path
                        ? menuNormalClass
                        : menuDisabledClass
                    }`}
                >
                  <span
                    className={`w-6 text-center text-lg
                      transition-transform duration-200
                      ${active
                        ? 'scale-110'
                        : 'group-hover:scale-110'
                      }`}
                  >
                    {item.icon}
                  </span>

                  <span className="flex-1 font-medium">
                    {item.label}
                  </span>

                  {!item.path && (
                    <span
                      className={`text-[9px] px-2 py-1 rounded-md
                        ${isDark
                          ? 'text-blue-300/60 bg-white/5'
                          : 'text-gray-400 bg-gray-100'
                        }`}
                    >
                      Soon
                    </span>
                  )}

                  {active && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Administration */}
          {(isAdmin || isSuperAdmin) && (
            <>
              <div className="flex items-center gap-2 px-3 mt-7 mb-3">
                <p className={`text-[10px] font-semibold uppercase
                  tracking-[2px] ${menuHeadingClass}`}>
                  Administration
                </p>

                <div
                  className={`flex-1 h-px ${
                    isDark ? 'bg-white/10' : 'bg-gray-200'
                  }`}
                />
              </div>

              <div className="space-y-1">
                {adminItems.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => handleNavigate(item.path)}
                    className={`w-full flex items-center gap-3
                      px-3 py-3 rounded-xl text-sm text-left
                      transition-all duration-200
                      ${isActive(item.path)
                        ? 'bg-blue-600 text-white shadow-lg'
                        : menuNormalClass
                      }`}
                  >
                    <span className="w-6 text-center text-base">›</span>

                    <span className="font-medium">
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Logged-in User Footer */}
        <div
          className={`shrink-0 p-4 border-t
            ${borderClass}
            ${isDark ? 'bg-black/10' : 'bg-gray-50'}`}
        >
          <div
            className={`flex items-center gap-3 p-3 rounded-xl
              border
              ${isDark
                ? 'bg-white/[0.07] border-white/10'
                : 'bg-white border-gray-200 shadow-sm'
              }`}
          >

            {/* User Avatar */}
            <div
              className="w-10 h-10 shrink-0 rounded-full
                bg-gradient-to-br from-blue-400 to-indigo-600
                flex items-center justify-center
                text-white font-bold text-sm shadow-md"
            >
              {initials}
            </div>

            {/* User Details */}
            <div className="flex-1 min-w-0">
              <p
                className={`text-sm font-semibold truncate
                  ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                {displayName}
              </p>

              <span
                className={`inline-flex mt-1 px-2 py-0.5
                  rounded-md text-[10px] font-semibold
                  uppercase tracking-wide border
                  ${isDark
                    ? 'text-blue-200 bg-blue-400/15 border-blue-300/10'
                    : 'text-blue-700 bg-blue-50 border-blue-100'
                  }`}
              >
                {roleLabel}
              </span>
            </div>

            {/* Logout */}
            <button
              type="button"
              onClick={handleLogout}
              title="Logout"
              aria-label="Logout"
              className={`w-9 h-9 shrink-0 rounded-lg
                flex items-center justify-center
                transition-all duration-200
                ${isDark
                  ? 'text-red-300 hover:text-white hover:bg-red-500/80'
                  : 'text-red-500 hover:text-white hover:bg-red-500'
                }`}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          </div>

          <p
            className={`text-center text-[9px] mt-3
              ${isDark ? 'text-blue-200/40' : 'text-gray-400'}`}
          >
            OT CyberGuard
          </p>
        </div>
      </aside>
    </>
  );
}
