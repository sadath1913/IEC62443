
import { TOUR_EVENT } from './TourHost';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Logo from './Logo';
import { useState, useEffect, useRef } from 'react';
import Sidebar from './Sidebar';

const ROLE_META = {
  admin: {
    label: 'Admin',
    ring: 'ring-blue-500/40',
    avatar: 'bg-gradient-to-br from-blue-500 to-blue-700'
  },
  auditor: {
    label: 'Auditor',
    ring: 'ring-emerald-500/40',
    avatar: 'bg-gradient-to-br from-emerald-500 to-emerald-700'
  },
  viewer: {
    label: 'Client / Viewer',
    ring: 'ring-gray-500/40',
    avatar: 'bg-gradient-to-br from-gray-500 to-gray-700'
  },
};

const SUPER_ADMIN_META = {
  label: 'Super Admin',
  ring: 'ring-amber-500/40',
  avatar: 'bg-gradient-to-br from-amber-500 to-rose-600'
};

export default function Navbar({ title, showBack = true }) {
  const navigate = useNavigate();
  const location = useLocation();

  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const searchRef = useRef(null);
  const profileRef = useRef(null);

  const isDashboard = location.pathname === '/';
  const isDark = theme === 'dark';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const roleMeta = user?.is_superuser
    ? SUPER_ADMIN_META
    : (ROLE_META[user?.role] || {});

  const initials = (user?.username || '?')
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || '?';

  // Keyboard shortcuts and Escape
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        setProfileOpen(false);
      }

      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close sidebar and dropdown after navigation
  useEffect(() => {
    setSidebarOpen(false);
    setProfileOpen(false);
  }, [location.pathname]);

  // Close profile dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target)
      ) {
        setProfileOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSearch = (event) => {
    event.preventDefault();
    navigate('/search');
  };

  const iconButtonClass = `w-9 h-9 flex items-center justify-center
    rounded-xl transition-colors
    ${isDark
      ? 'text-gray-400 hover:bg-gray-800 hover:text-white'
      : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
    }`;

  return (
    <>
      {/* Sidebar */}
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <header className={`sticky top-0 z-40 flex items-center gap-4
        px-5 h-16 border-b backdrop-blur-2xl transition-colors
        ${isDark
          ? 'bg-[#0a0f1e]/90 border-white/10 shadow-lg'
          : 'bg-white/95 border-gray-200 shadow-sm'
        }`}>

        {/* Left Section */}
        <div className="flex items-center gap-3 flex-1 min-w-0">

          {/* Sidebar Toggle + Logo */}
          <div className="flex items-center gap-2 shrink-0">

            <button
              type="button"
              onClick={() => setSidebarOpen(prev => !prev)}
              title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
              aria-label="Toggle sidebar"
              className={iconButtonClass}
            >
              <svg
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M9 4v16" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => navigate('/')}
              title="Dashboard"
              aria-label="Go to Dashboard"
              className="flex items-center rounded-lg p-1.5
                hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <Logo size={32} />
            </button>
          </div>

          {/* Back Button */}
          {showBack && !isDashboard && (
            <>
              <div className="w-px h-5 bg-gray-200 shrink-0 dark:bg-gray-800" />

              <button
                className="flex items-center gap-1.5 text-sm text-gray-500
                  hover:text-gray-900 transition-all pl-2 pr-3 py-1.5
                  rounded-full hover:bg-gray-100 shrink-0
                  dark:text-gray-400 dark:hover:text-gray-100 dark:hover:bg-gray-800"
                onClick={() => navigate(-1)}
                type="button"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                  <path d="M9 2L4 7L9 12" stroke="currentColor"
                    strokeWidth="1.6" strokeLinecap="round"
                    strokeLinejoin="round" />
                </svg>
                Back
              </button>
            </>
          )}

          {/* Page Title */}
          {title && (
            <>
              <div className="w-px h-5 bg-gray-200 shrink-0 dark:bg-gray-800" />

              <span className="flex items-center gap-2 text-[14px]
                font-medium text-gray-600 truncate dark:text-gray-300">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-600
                  shrink-0 dark:bg-blue-500" />
                {title}
              </span>
            </>
          )}
        </div>

        {/* Right Section */}
        <div className="flex items-center gap-2 shrink-0">

          {/* Search Bar */}
          <form
            onSubmit={handleSearch}
            className={`hidden sm:flex items-center gap-2
              w-64 lg:w-80 h-10 px-3 rounded-xl border
              transition-all focus-within:ring-2
              focus-within:ring-blue-500/10 focus-within:border-blue-500
              ${isDark
                ? 'bg-white/5 border-white/10'
                : 'bg-gray-50 border-gray-200'
              }`}
          >
            <svg width="17" height="17" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="2"
              className="text-gray-400 shrink-0">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-4-4" />
            </svg>

            <input
              ref={searchRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search audits, findings, companies..."
              className={`w-full min-w-0 bg-transparent outline-none
                text-xs
                ${isDark
                  ? 'text-white placeholder-gray-500'
                  : 'text-gray-700 placeholder-gray-400'
                }`}
              aria-label="Search"
            />

            <span className="text-[10px] text-gray-400 whitespace-nowrap">
              Ctrl K
            </span>
          </form>

          {/* Guide */}
          <button
            type="button"
            onClick={() => navigate('/guide')}
            title="Audit Guide"
            className={`hidden md:flex items-center gap-2 px-3 py-2
              rounded-xl text-xs font-semibold transition-colors
              ${location.pathname === '/guide'
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400'
                : isDark
                  ? 'text-gray-400 hover:bg-gray-800 hover:text-white'
                  : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'
              }`}
          >
            <svg width="17" height="17" viewBox="0 0 15 15" fill="none">
              <path d="M3 2.5h6.5a2 2 0 012 2V13H5a2 2 0 01-2-2V2.5zM3 11a2 2 0 012-2h6.5"
                stroke="currentColor" strokeWidth="1.4"
                strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
            <span>Guide</span>
          </button>

          {/* Tour */}
          <button
            type="button"
            className={iconButtonClass}
            onClick={() => window.dispatchEvent(new Event(TOUR_EVENT))}
            title="Take the 1-minute tour"
            aria-label="Help: take the 1-minute tour"
          >
            <svg width="19" height="19" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M9.6 9a2.5 2.5 0 014.8 1c0 1.7-2.4 2-2.4 3.5" />
              <path d="M12 17h.01" />
            </svg>
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            className={iconButtonClass}
            onClick={toggle}
            title="Toggle theme"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? (
              <svg width="19" height="19" viewBox="0 0 24 24"
                fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
              </svg>
            ) : (
              <svg width="19" height="19" viewBox="0 0 24 24"
                fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.9 13A9 9 0 1111 3.1 7 7 0 0020.9 13z" />
              </svg>
            )}
          </button>

          {/* User Profile */}
          {user && (
            <div className="relative ml-1" ref={profileRef}>

              <button
                type="button"
                onClick={() => setProfileOpen(prev => !prev)}
                className={`flex items-center gap-2 pl-2 pr-3 py-1
                  rounded-xl border transition-colors
                  ${isDark
                    ? 'border-white/10 bg-white/5 hover:bg-white/10'
                    : 'border-gray-200 bg-white hover:bg-gray-50 shadow-sm'
                  }`}
                aria-expanded={profileOpen}
                aria-label="User profile menu"
              >
                <div className="relative">
                  <div className={`w-9 h-9 rounded-lg flex items-center
                    justify-center text-[13px] font-semibold text-white
                    shadow-inner ${roleMeta.avatar || 'bg-gray-500'}`}>
                    {initials}
                  </div>

                  <span className="absolute -bottom-0.5 -right-0.5
                    w-2.5 h-2.5 rounded-full bg-emerald-500
                    border-2 border-white dark:border-[#0a0f1e]" />
                </div>

                <div className="hidden sm:flex flex-col leading-tight text-left">
                  <span className="text-sm text-gray-900 font-semibold dark:text-gray-100">
                    {user.username}
                  </span>
                  <span className="text-[10px] text-gray-500
                    font-medium uppercase tracking-wider dark:text-gray-400">
                    {roleMeta.label}
                  </span>
                </div>

                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className={`text-gray-400 transition-transform
                    ${profileOpen ? 'rotate-180' : ''}`}
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              {/* Profile Dropdown */}
              {profileOpen && (
                <div className={`absolute right-0 top-12 z-[90] w-56
                  rounded-xl border shadow-xl overflow-hidden
                  ${isDark
                    ? 'bg-[#17233F] border-white/10'
                    : 'bg-white border-gray-200'
                  }`}
                >
                  <div className={`px-4 py-3 border-b
                    ${isDark
                      ? 'border-white/10 bg-white/[0.03]'
                      : 'border-gray-100 bg-gray-50'
                    }`}
                  >
                    <p className={`text-sm font-semibold
                      ${isDark ? 'text-white' : 'text-gray-900'}`}>
                      {user.username}
                    </p>
                    <p className="text-[10px] text-gray-500 uppercase mt-1">
                      {roleMeta.label}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/account/security');
                    }}
                    className={`w-full px-4 py-3 text-left text-sm
                      transition-colors
                      ${isDark
                        ? 'text-gray-200 hover:bg-white/10'
                        : 'text-gray-700 hover:bg-gray-50'
                      }`}
                  >
                    Account Security
                  </button>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full px-4 py-3 text-left text-sm
                      text-red-500 border-t border-gray-100
                      hover:bg-red-50 dark:border-white/10
                      dark:hover:bg-red-500/10"
                  >
                    Logout
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
    </>
  );
}
