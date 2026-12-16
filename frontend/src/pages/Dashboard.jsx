import { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import api, { apiErrMsg } from '../api/axios';
import '../styles/Dashboard.css';

const HiddenCtx = createContext(new Set());

const CUSTOMISABLE = [
  'Key figures',
  'Findings by severity',
  'Remediation status',
  'Attention items',
  'Quick actions',
  'Compliance status breakdown',
  'Improvement across audit cycles',
  'Maturity (ML-enabled audits)',
  'Security Level (SL audits)',
  'Recent activity',
];

/* Routes used by the dashboard. Adjust to your router. */
const ROUTES = {
  conductAudit: '/audit/new',
  createChecklist: '/checklist-type/new',
  reports: '/audits',
  audits: '/audits',
  tracker: '/tracker',
  overdueActions: '/tracker?tab=fixes&view=overdue',
  activity: '/activity',
};

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const Svg = ({ size = 22, children, ...props }) => (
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
    {...props}
  >
    {children}
  </svg>
);

const IconCalendar = p => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
    <path d="M8 3v4M16 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01" />
  </Svg>
);
const IconPdf = p => (
  <Svg {...p}>
    <path d="M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z" />
    <path d="M14 3v5h5M9 15c1.5-1 2.5-3 2-5-.4 1.6 1 3.4 3 4" />
  </Svg>
);
const IconExcel = p => (
  <Svg {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" fill="currentColor" stroke="none" />
    <path d="M9 9l6 6M15 9l-6 6" stroke="#fff" />
  </Svg>
);
const IconGear = p => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
  </Svg>
);
const IconTarget = p => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.4" />
    <path d="M12 12l7-7M16 5h3v3" />
  </Svg>
);
const IconLayers = p => (
  <Svg {...p}>
    <path d="M12 3l9 5-9 5-9-5 9-5z" />
    <path d="M3 12.5l9 5 9-5M3 17l9 5 9-5" />
  </Svg>
);
const IconClock = p => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
const IconCheckCircle = p => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12.5l3 3 5-6" />
  </Svg>
);
const IconAlert = p => (
  <Svg {...p}>
    <path d="M12 3.5l9.5 16.5h-19L12 3.5z" />
    <path d="M12 10v4.5M12 17.2h.01" />
  </Svg>
);
const IconBars = p => (
  <Svg {...p}>
    <rect x="4" y="12" width="4" height="8" rx="1" />
    <rect x="10" y="5" width="4" height="15" rx="1" />
    <rect x="16" y="9" width="4" height="11" rx="1" />
  </Svg>
);
const IconTrend = p => (
  <Svg {...p}>
    <path d="M3 17l6-6 4 4 8-8" />
    <path d="M15 7h6v6" />
  </Svg>
);
const IconBolt = p => (
  <Svg {...p}>
    <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
  </Svg>
);
const IconPlay = p => (
  <Svg {...p}>
    <path d="M8 5.5v13l11-6.5-11-6.5z" />
  </Svg>
);
const IconPlusCircle = p => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v8M8 12h8" />
  </Svg>
);
const IconDoc = p => (
  <Svg {...p}>
    <path d="M7 3h7l5 5v12a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z" />
    <path d="M14 3v5h5M9 13h6M9 17h6" />
  </Svg>
);
const IconXCircle = p => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9 9l6 6M15 9l-6 6" />
  </Svg>
);
const IconShieldCheck = p => (
  <Svg strokeWidth="1.6" {...p}>
    <path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6l8-3z" />
    <path d="M8.5 12l2.5 2.5 4.5-5" />
  </Svg>
);
const IconChevronRight = p => (
  <Svg {...p}>
    <path d="M9 6l6 6-6 6" />
  </Svg>
);
const IconChevronDown = p => (
  <Svg {...p}>
    <path d="M6 9l6 6 6-6" />
  </Svg>
);

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function Section({ title, heading, subtitle, icon, action, bare, variant = 'blue', className = '', onHeadingClick, children }) {
  const hidden = useContext(HiddenCtx);

  if (hidden.has(title)) return null;

  if (bare) return <section className={className}>{children}</section>;

  return (
    <section className={`dash-card dash-v-${variant} ${className}`}>
      <header className="dash-card-head">
        {icon && <span className="dash-card-icon">{icon}</span>}
        <div className="dash-card-heading">
          {onHeadingClick ? (
            <button type="button" className="dash-card-title" onClick={onHeadingClick}>
              {heading || title}
            </button>
          ) : (
            <h2 className="dash-card-title">{heading || title}</h2>
          )}
          {subtitle && <p className="dash-card-subtitle">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/* Animates whole/decimal numbers; anything else renders as-is. */
function CountUp({ value, suffix = '' }) {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (typeof value !== 'number') return undefined;

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return undefined;
    }

    const start = performance.now();
    const duration = 700;
    let frame;

    const tick = now => {
      const t = Math.min(1, (now - start) / duration);
      setShown(value * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
      else setShown(value);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  if (typeof value !== 'number') return <>{value ?? '—'}</>;

  const decimals = (String(value).split('.')[1] || '').length;
  const display = typeof shown === 'number' ? shown : value;

  return <>{display.toFixed(decimals)}{suffix}</>;
}

/* Donut + legend. Hover a slice or a legend row to focus it. */
function DonutPanel({ rows, total, label, loading }) {
  const [active, setActive] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const sum = rows.reduce((acc, row) => acc + row.value, 0);
  const visible = rows.filter(row => row.value > 0).length;
  const gap = visible > 1 ? 2.5 : 0;
  const current = rows.find(row => row.label === active);

  let offset = 0;

  return (
    <div className="dash-donut-wrap">
      <div className="dash-donut" role="img" aria-label={`${label}: ${total}`}>
        <svg viewBox="0 0 140 140">
          <circle cx="70" cy="70" r={radius} className="dash-donut-track" />
          {sum > 0 && rows.map(row => {
            if (row.value <= 0) return null;

            const length = (row.value / sum) * circumference;
            const dash = ready ? Math.max(0, length - gap) : 0;
            const start = offset;
            offset += length;

            return (
              <circle
                key={row.label}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={row.color}
                strokeWidth="18"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-start}
                transform="rotate(-90 70 70)"
                className={`dash-donut-seg ${active === row.label ? 'on' : ''} ${active && active !== row.label ? 'dim' : ''}`}
                onMouseEnter={() => setActive(row.label)}
                onMouseLeave={() => setActive(null)}
              />
            );
          })}
        </svg>
        <div className="dash-donut-center">
          <strong>{loading ? '—' : (current ? current.value : total)}</strong>
          <span>{current ? current.label : label}</span>
        </div>
      </div>

      <div className="dash-legend">
        {rows.map(row => (
          <div
            key={row.label}
            className={`dash-legend-row ${active === row.label ? 'on' : ''}`}
            onMouseEnter={() => setActive(row.label)}
            onMouseLeave={() => setActive(null)}
          >
            <span className="dash-legend-swatch" style={{ background: row.color }} />
            <span className="dash-legend-label">{row.label}</span>
            <span className="dash-legend-value">
              <strong>{loading ? '—' : row.value}</strong>
              {!loading && ` (${sum ? Math.round((row.value / sum) * 100) : 0}%)`}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function timeAgo(value) {
  if (!value) return '';

  const date = new Date(value);
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);

  if (Number.isNaN(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;

  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const num = value => Number(value) || 0;

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const EMPTY_FILTERS = {
  company: '',
  site: '',
  system: '',
  author: '',
  standard: '',
  audit_cycle: '',
  business_unit: '',
};

export default function Dashboard() {
  const { canCreate, isAdmin, isViewer } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const [opts, setOpts] = useState(null);
  const [dim, setDim] = useState('standard');

  const hiddenKey = 'icat.dashboard.hidden';
  const [hidden, setHidden] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(hiddenKey) || '[]'));
    } catch {
      return new Set();
    }
  });

  const [showCustomise, setShowCustomise] = useState(false);
  const [exporting, setExporting] = useState('');
  const [showReportMenu, setShowReportMenu] = useState(false);
  const [showComingSoon, setShowComingSoon] = useState(false);

  const toggleSection = title => {
    setHidden(current => {
      const updated = new Set(current);

      if (updated.has(title)) updated.delete(title);
      else updated.add(title);

      try {
        localStorage.setItem(hiddenKey, JSON.stringify([...updated]));
      } catch {
        // Storage unavailable.
      }

      return updated;
    });
  };

  const exportConsolidated = async fmt => {
    setExporting(fmt);

    try {
      const params = {
        fmt,
        ...Object.fromEntries(
          Object.entries(filters).filter(([, value]) => value)
        ),
      };

      const response = await api.get('/reports/consolidated/', {
        params,
        responseType: 'blob',
      });

      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');

      link.href = url;
      link.download = `consolidated-compliance-report.${fmt}`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      URL.revokeObjectURL(url);
    } catch (err) {
      setError(apiErrMsg(err));
    } finally {
      setExporting('');
    }
  };

  useEffect(() => {
    const params = Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value)
    );

    setLoading(true);

    api.get('/dashboard/', { params })
      .then(response => {
        setData(response.data);
        setOpts(current => current || response.data.filter_options || null);
        setError('');
      })
      .catch(err => setError(apiErrMsg(err)))
      .finally(() => setLoading(false));
  }, [filters]);

  // Close the "Coming soon" popup with Escape.
  useEffect(() => {
    if (!showComingSoon) return undefined;

    const onKey = event => {
      if (event.key === 'Escape') setShowComingSoon(false);
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showComingSoon]);

  const today = useMemo(
    () => new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    []
  );

  const kpis = data?.kpis || {};
  const anyFilter = Object.values(filters).some(Boolean);

  /* ---------------- KPI cards ---------------- */

  const delta = kpis.compliance_delta; // optional: change vs previous cycle, in points
  const hasDelta = typeof delta === 'number';

  const stats = [
    { label: 'Total Audits', value: kpis.total, tone: 'navy', icon: <IconLayers size={38} /> },
    { label: 'In Progress', value: kpis.in_progress, tone: 'amber', icon: <IconClock size={38} /> },
    { label: 'Completed', value: kpis.completed, tone: 'green', icon: <IconCheckCircle size={38} /> },
    {
      label: 'Open Findings',
      value: kpis.findings_open,
      tone: 'red',
      icon: <IconAlert size={38} />,
      onClick: () => navigate(ROUTES.tracker),
    },
  ];

  /* ---------------- Findings / remediation charts ----------------
     These read optional fields from the dashboard API and fall back
     to zero until the backend aggregation is added:
       data.severity     = { critical, high, medium, low }
       data.remediation  = { closed, in_progress, open }
  ------------------------------------------------------------------ */

  const sev = data?.severity || data?.findings_by_severity || {};
  const severityRows = [
    { label: 'Critical', value: num(sev.critical), color: '#ef4444' },
    { label: 'High', value: num(sev.high), color: '#f59e0b' },
    { label: 'Medium', value: num(sev.medium), color: '#fcd34d' },
    { label: 'Low', value: num(sev.low), color: '#3b82f6' },
  ];
  const severityTotal = severityRows.reduce((acc, row) => acc + row.value, 0) || num(kpis.findings_open);

  const rem = data?.remediation || data?.remediation_status || {};
  const remediationRows = [
    { label: 'Closed', value: num(rem.closed), color: '#22c55e' },
    { label: 'In Progress', value: num(rem.in_progress), color: '#2563eb' },
    { label: 'Open', value: num(rem.open), color: '#fbbf24' },
  ];
  const remediationTotal = remediationRows.reduce((acc, row) => acc + row.value, 0);

  /* ---------------- Attention items ---------------- */

  const attentionRows = [
    {
      label: 'Overdue remediation actions',
      count: num(kpis.remediation_overdue),
      tone: 'red',
      to: ROUTES.overdueActions,
    },
    {
      label: 'Audits with missing evidence',
      count: num(data?.attention?.missing_evidence_audits),
      tone: 'red',
      to: ROUTES.audits,
    },
    {
      label: 'Unanswered Questions',
      count: num(kpis.unanswered),
      tone: 'amber',
      to: ROUTES.audits,
    },
    {
      label: 'Audits due in next 7 days',
      count: num(kpis.due_next_7_days ?? data?.attention?.due_soon?.length),
      tone: 'blue',
      action: 'comingSoon',
    },
  ];

  /* ---------------- Quick actions ---------------- */

  const quickActions = [
    canCreate && {
      title: 'Conduct Audit',
      desc: 'Start a new audit',
      href: ROUTES.conductAudit,
      tone: 'blue',
      icon: <IconPlay size={26} />,
    },
    isAdmin && {
      title: 'Create Checklist',
      desc: 'Add / Update questions',
      href: ROUTES.createChecklist,
      tone: 'amber',
      icon: <IconPlusCircle size={26} />,
    },
    {
      title: 'Generate Report',
      desc: 'PDF / Excel reports',
      href: ROUTES.reports,
      menu: true,
      tone: 'green',
      icon: <IconDoc size={26} />,
    },
    {
      title: 'View Audits',
      desc: 'View and manage conducted audits',
      href: ROUTES.audits,
      tone: 'purple',
      icon: <IconLayers size={26} />,
    },
  ].filter(Boolean);

  /* ---------------- Breakdown ---------------- */

  const DIMS = [
    ['standard', 'Standard'],
    ['site', 'Site'],
    ['system', 'System'],
    ['owner', 'Owner'],
    ['audit_cycle', 'Audit Cycle'],
    ['business_unit', 'Business Unit'],
  ];

  const breakdownRows = data?.breakdowns?.[dim] || [];

  /* ---------------- Filters ---------------- */

  const filterSelect = (name, label, options) => (
    <div className="dash-select" key={name}>
      <select
        aria-label={label}
        value={filters[name]}
        onChange={event =>
          setFilters(current => ({ ...current, [name]: event.target.value }))
        }
      >
        <option value="">{label}: All</option>

        {(options || []).map(option =>
          typeof option === 'string' ? (
            <option key={option} value={option}>{option}</option>
          ) : (
            <option key={option.id} value={option.id}>{option.name}</option>
          )
        )}
      </select>
      <IconChevronDown size={16} className="dash-select-chevron" />
    </div>
  );

  return (
    <div className="page dash-page">
      <Navbar showBack={false} />

      <HiddenCtx.Provider value={hidden}>
        <div className="dash-root content animate-fade-up">

          {/* Banner and date */}
          <header className="dash-header">
            <div className="dash-banner">
              <img className="dash-banner-image" src="/image.png" alt="" />

              <span className="dash-banner-icon"><IconShieldCheck size={56} /></span>

              <div className="dash-banner-text">
                <h1>Dashboard Overview</h1>
                <p className="dash-banner-tagline">
                  <span>Audit</span><i>·</i>
                  <span>Assess</span><i>·</i>
                  <span>Remediate</span><i>·</i>
                  <span>Improve</span>
                </p>
              </div>
            </div>

            <div className="dash-header-actions">
              <span className="dash-chip dash-date">
                <IconCalendar size={22} />
                <span className="dash-date-text">
                  <small>Today</small>
                  <strong>{today}</strong>
                </span>
              </span>

              <button
                className="dash-chip dash-action-btn"
                onClick={() => setShowCustomise(value => !value)}
                aria-expanded={showCustomise}
              >
                <span className="dash-action-icon"><IconGear size={20} /></span>
                <span className="dash-action-text">Customise Dashboard</span>
              </button>
            </div>
          </header>

          {error && (
            <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-600 dark:bg-red-500/10 dark:border-red-500/20 dark:text-red-400">
              {error}
            </div>
          )}

          {isViewer && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-lg bg-blue-50 border border-blue-100 text-sm text-gray-600 mb-6 dark:bg-blue-500/5 dark:border-blue-500/10 dark:text-gray-400">
              You have <strong className="text-gray-900 mx-1 dark:text-gray-300">Viewer</strong> access — read-only audit information.
            </div>
          )}

          {showCustomise && (
            <div className="dash-card dash-customise" data-testid="dash-customise">
              {CUSTOMISABLE.map(title => (
                <label key={title}>
                  <input
                    type="checkbox"
                    checked={!hidden.has(title)}
                    onChange={() => toggleSection(title)}
                  />
                  {title}
                </label>
              ))}
            </div>
          )}

          {/* Filters */}
          <div className="dash-filters" data-testid="dash-filters">
            {filterSelect('company', 'Company', opts?.company)}
            {filterSelect('standard', 'Standard', opts?.standard)}
            {filterSelect('site', 'Site', opts?.site)}
            {filterSelect('system', 'System', opts?.system)}
            {filterSelect('author', 'Owner', opts?.owner)}
            {filterSelect('audit_cycle', 'Audit Cycle', opts?.audit_cycle)}
            {filterSelect('business_unit', 'Business Unit', opts?.business_unit)}

            <button
              className="dash-clear"
              disabled={!anyFilter}
              onClick={() => setFilters(EMPTY_FILTERS)}
            >
              <IconXCircle size={18} />
              Clear Filters
            </button>
          </div>

          {/* KPI cards */}
          <Section title="Key figures" bare>
            <div className="dash-kpi-grid">
              <div className="dash-kpi-card dash-kpi-hero">
                <span className="dash-kpi-icon"><IconTarget size={44} /></span>
                <div className="dash-kpi-body">
                  <div className="dash-kpi-value">
                    {loading ? '—' : <CountUp value={kpis.compliance_pct} suffix="%" />}
                  </div>
                  <div className="dash-kpi-label">Overall Compliance Score</div>
                </div>
                {hasDelta && !loading && (
                  <span className="dash-kpi-delta">
                    {delta >= 0 ? '▲ +' : '▼ '}{delta} pts
                  </span>
                )}
                <svg className="dash-kpi-wave" viewBox="0 0 260 40" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M0 32 C 35 8, 70 40, 110 22 S 190 4, 260 14" fill="none" stroke="rgba(255,255,255,.85)" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </div>

              {stats.map(stat => (
                <div
                  key={stat.label}
                  className={`dash-kpi-card dash-kpi-${stat.tone} ${stat.onClick ? 'cursor-pointer' : ''}`}
                  onClick={stat.onClick}
                  role={stat.onClick ? 'button' : undefined}
                  tabIndex={stat.onClick ? 0 : undefined}
                  onKeyDown={stat.onClick ? event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      stat.onClick();
                    }
                  } : undefined}
                >
                  <span className="dash-kpi-icon">{stat.icon}</span>
                  <div className="dash-kpi-body">
                    <div className="dash-kpi-value">{loading ? '—' : <CountUp value={stat.value} />}</div>
                    <div className="dash-kpi-label">{stat.label}</div>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          {!loading && (kpis.total ?? 0) === 0 && !anyFilter && (
            <div className="dash-card dash-first-run" data-testid="first-run" role="region" aria-label="Getting started">
              <h2 className="dash-card-title">Welcome — no audits yet</h2>
              <p>
                {canCreate
                  ? 'Choose “Conduct Audit” to assess a company against an IEC 62443 standard.'
                  : 'Audits shared with you will appear here.'}
                {' '}Not sure where to start? The Audit Guide walks you through the 10 steps.
              </p>
              <div className="dash-first-run-actions">
                {canCreate && (
                  <button className="btn btn-primary" onClick={() => navigate(ROUTES.conductAudit)}>
                    Conduct Audit
                  </button>
                )}
                <button className="btn" onClick={() => navigate('/guide')}>
                  Read the Audit Guide
                </button>
              </div>
            </div>
          )}

          <div className="dash-main-grid">
            {/* Left column */}
            <div className="dash-col">
              <div className="dash-two-column">
                <Section
                  title="Findings by severity"
                  heading="Findings by Severity"
                  variant="severity"
                  icon={<IconBars size={22} />}
                  onHeadingClick={() => navigate(ROUTES.tracker)}
                >
                  <DonutPanel
                    rows={severityRows}
                    total={severityTotal}
                    label="Total Findings"
                    loading={loading}
                  />
                </Section>

                <Section
                  title="Remediation status"
                  heading="Remediation Status"
                  variant="remediation"
                  icon={<IconBars size={22} />}
                  onHeadingClick={() => navigate(`${ROUTES.tracker}?tab=fixes`)}
                >
                  <DonutPanel
                    rows={remediationRows}
                    total={remediationTotal}
                    label="Total Actions"
                    loading={loading}
                  />
                </Section>
              </div>

              <Section
                title="Improvement across audit cycles"
                heading="Improvement Across Audit Cycles"
                variant="trend"
                icon={<IconTrend size={22} />}
              >
                {(data?.trend || []).length === 0 ? (
                  <p className="dash-empty">
                    Needs at least two audits of the same facility and standard in different cycles.
                  </p>
                ) : (
                  <div className="dash-trend-grid" data-testid="trend">
                    {data.trend.map((trend, index) => (
                      <div key={index} className="dash-trend-card">
                        <div className="dash-trend-top">
                          <div className="dash-trend-name" title={trend.company}>
                            {trend.company}{trend.site ? ` – ${trend.site}` : ''}
                          </div>
                          <div className={`dash-trend-delta ${trend.change >= 0 ? 'up' : 'down'}`}>
                            {trend.change >= 0 ? '▲' : '▼'} {Math.abs(trend.change)} pts
                          </div>
                        </div>

                        <div className="dash-trend-std">{trend.standard}</div>

                        <div className="dash-trend-bars">
                          {trend.points.map(point => (
                            <div
                              key={point.audit_id}
                              className="dash-trend-col"
                              title={`${point.cycle}: ${point.compliance_pct}%`}
                            >
                              <div
                                className="dash-trend-bar"
                                style={{ height: `${Math.max(4, point.compliance_pct)}%` }}
                              />
                              <div className="dash-trend-cycle">{point.cycle}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Section>

              <Section
                title="Compliance status breakdown"
                heading="Compliance Status Breakdown"
                variant="breakdown"
                icon={<IconLayers size={22} />}
              >
                <div className="dash-tabs">
                  {DIMS.map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setDim(key)}
                      className={`dash-tab ${dim === key ? 'active' : ''}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="dash-table-wrap" data-testid="breakdown-table">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        {[
                          'Group',
                          'Audits',
                          'Completed',
                          'Avg compliance',
                          'Non-compliant answers',
                          'Open findings',
                          'Critical/High',
                          'Overdue actions',
                        ].map(heading => (
                          <th key={heading}>{heading}</th>
                        ))}
                      </tr>
                    </thead>

                    <tbody>
                      {breakdownRows.length === 0 && (
                        <tr>
                          <td colSpan={8} className="dash-table-empty">
                            {loading ? 'Loading…' : 'No audits match the selected filters.'}
                          </td>
                        </tr>
                      )}

                      {breakdownRows.map(group => (
                        <tr key={group.key}>
                          <td className="dash-td-group">{group.key}</td>
                          <td>{group.audits}</td>
                          <td>{group.completed}</td>
                          <td>{group.avg_compliance_pct == null ? '—' : `${group.avg_compliance_pct}%`}</td>
                          <td>{group.no_answers}</td>
                          <td>{group.open_findings}</td>
                          <td>{group.critical_high}</td>
                          <td className={group.overdue_actions ? 'dash-td-danger' : ''}>
                            {group.overdue_actions}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            </div>

            {/* Right column */}
            <div className="dash-col">
              <Section
                title="Attention items"
                heading="Attention Items"
                variant="attention"
                icon={<IconAlert size={22} />}
                action={
                  <button className="dash-card-action" onClick={() => navigate(ROUTES.audits)}>
                    View All
                  </button>
                }
              >
                <div className="dash-attention-list">
                  {attentionRows.map(item => (
                    <button
                      key={item.label}
                      className="dash-attention-row"
                      onClick={() => {
                        if (item.action === 'comingSoon') {
                          setShowComingSoon(true);
                        } else if (item.to) {
                          navigate(item.to);
                        }
                      }}
                    >
                      <span className={`dash-count dash-count-${item.tone}`}>
                        {loading ? '—' : item.count}
                      </span>
                      <span className="dash-attention-label">{item.label}</span>
                      <IconChevronRight size={16} className="dash-row-arrow" />
                    </button>
                  ))}
                </div>
              </Section>

              <Section
                title="Quick actions"
                heading="Quick Actions"
                variant="quick"
                icon={<IconBolt size={22} />}
              >
                <div className="dash-quick-grid">
                  {quickActions.map(card => (
                    <button
                      key={card.title}
                      className={`dash-quick-card dash-quick-${card.tone}`}
                      onClick={() => {
                        if (card.menu && canCreate) {
                          setShowReportMenu(open => !open);
                        } else {
                          navigate(card.href);
                        }
                      }}
                    >
                      <span className="dash-quick-icon">{card.icon}</span>
                      <span className="dash-quick-text">
                        <strong>{card.title}</strong>
                        <small>{card.desc}</small>
                      </span>
                    </button>
                  ))}
                </div>

                {showReportMenu && canCreate && (
                  <div className="dash-report-menu" role="group" aria-label="Choose report format">
                    <button disabled={!!exporting} onClick={() => exportConsolidated('pdf')}>
                      <IconPdf size={18} />
                      {exporting === 'pdf' ? 'Preparing PDF…' : 'Consolidated report (PDF)'}
                    </button>
                    <button disabled={!!exporting} onClick={() => exportConsolidated('xlsx')}>
                      <IconExcel size={18} />
                      {exporting === 'xlsx' ? 'Preparing Excel…' : 'Consolidated report (Excel)'}
                    </button>
                  </div>
                )}
              </Section>
            </div>
          </div>

          {/* Administration overview */}
          {data?.admin && (
            <Section title="Administration" heading="Administration" icon={<IconLayers size={22} />}>
              <div className="dash-mini-grid dash-mini-grid-4">
                {[
                  ['Audits (all)', data.admin.audits_total],
                  ['Companies', data.admin.companies],
                  ['Users', data.admin.users],
                  ['Jobs running', data.admin.jobs_queued],
                ].map(([label, value]) => (
                  <div key={label} className="dash-mini-card dash-mini-stat">
                    <div className="dash-mini-stat-value">{loading ? '—' : value}</div>
                    <div className="dash-mini-stat-label">{label}</div>
                  </div>
                ))}
              </div>
            </Section>
          )}

          {/* Maturity details for ML-enabled audits */}
          {Array.isArray(data?.audits) && data.audits.some(audit => audit.maturity?.enabled) && (
            <Section
              title="Maturity (ML-enabled audits)"
              heading="Maturity (ML-enabled audits)"
              icon={<IconBars size={22} />}
            >
              <div className="dash-mini-grid">
                {data.audits.filter(audit => audit.maturity?.enabled).slice(0, 6).map(audit => {
                  const maturity = audit.maturity;
                  const counts = maturity.counts || {};

                  return (
                    <div key={audit.id} className="dash-mini-card">
                      <div className="dash-mini-title" title={audit.title}>{audit.title}</div>
                      <div className="dash-mini-meta">
                        {maturity.complete && maturity.overall_ml_weakest_link != null
                          ? <>Overall ML (weakest link): <strong>ML{maturity.overall_ml_weakest_link}</strong></>
                          : <>Incomplete — {maturity.assessed}/{maturity.applicable} assessed</>}
                        {' · '}{maturity.below_target} below target
                      </div>
                      <div className="dash-ml-row" aria-label={`ML distribution for ${audit.title}`}>
                        {[0, 1, 2, 3, 4].map(level => (
                          <span key={level} title={`ML${level}: ${counts[String(level)] || 0}`} className="dash-ml-pill">
                            ML{level} {counts[String(level)] || 0}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          {/* Security Level details */}
          {Array.isArray(data?.audits) && data.audits.some(audit => audit.security_level?.enabled) && (
            <Section
              title="Security Level (SL audits)"
              heading="Security Level (SL audits)"
              icon={<IconAlert size={22} />}
            >
              <div className="dash-mini-grid">
                {data.audits.filter(audit => audit.security_level?.enabled).slice(0, 6).map(audit => {
                  const security = audit.security_level;

                  return (
                    <div key={audit.id} className="dash-mini-card">
                      <div className="dash-mini-title" title={audit.title}>{audit.title}</div>
                      <div className="dash-mini-meta">
                        {security.zone ? <>{security.zone} ({security.zone_kind}) · </> : null}
                        Lowest FR SL-A: <strong>{security.lowest_fr_sl_a ?? '—'}</strong>
                        {' · '}{security.shortfalls} shortfall{security.shortfalls === 1 ? '' : 's'}
                      </div>
                      <span className={`dash-sl-badge ${security.meets_target ? 'ok' : 'bad'}`}>
                        {security.meets_target ? 'Meets SL-T' : 'Below SL-T'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          {/* Recent activity */}
          <Section
            title="Recent activity"
            heading="Recent Activity"
            variant="activity"
            subtitle="Latest actions across the system"
            icon={<IconClock size={26} />}
            className="dash-activity-card"
            action={isAdmin && (
              <button className="dash-card-action" onClick={() => navigate(ROUTES.activity)}>
                View Full Log <IconChevronRight size={14} />
              </button>
            )}
          >
            <div className="dash-activity-list">
              {(data?.recent_activity || []).length === 0 ? (
                <p className="dash-empty">
                  {loading ? 'Loading recent activity…' : 'No recent activity is available.'}
                </p>
              ) : (
                data.recent_activity.map((activity, index) => (
                  <div
                    className="dash-activity-row"
                    key={activity.id || index}
                    title={activity.actor_name ? `By ${activity.actor_name}` : undefined}
                  >
                    <span className={`dash-activity-dot tone-${index % 4}`} />
                    <span className="dash-activity-text">
                      {activity.description || activity.event_label || activity.event || 'System activity'}
                      {activity.checklist_title && !activity.description ? ` – ${activity.checklist_title}` : ''}
                    </span>
                    <time>{timeAgo(activity.created_at)}</time>
                  </div>
                ))
              )}
            </div>
          </Section>

          {/* "Coming soon" popup */}
          {showComingSoon && createPortal(
            <div
              className="fixed inset-0 flex items-center justify-center bg-black/60 p-4"
              style={{ zIndex: 99999 }}
              onClick={() => setShowComingSoon(false)}
            >
              <div
                className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-800"
                onClick={event => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="coming-soon-title"
              >
                {/* Close button */}
                <button
                  type="button"
                  onClick={() => setShowComingSoon(false)}
                  className="absolute right-4 top-4 rounded-full p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-slate-700"
                  aria-label="Close popup"
                >
                  ✕
                </button>

                {/* Icon */}
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-blue-100 text-2xl dark:bg-blue-500/20">
                  🚀
                </div>

                {/* Heading */}
                <h2
                  id="coming-soon-title"
                  className="mb-1 text-xl font-bold text-slate-900 dark:text-white"
                >
                  Coming Soon!
                </h2>

                <p className="mb-4 text-sm font-medium text-blue-600 dark:text-blue-400">
                  Audit Due Date Tracking
                </p>

                {/* Footer */}
                <div className="flex justify-end">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setShowComingSoon(false)}
                    className="rounded-lg bg-blue-600 px-6 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Got it
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}
        </div>
      </HiddenCtx.Provider>
    </div>
  );
}