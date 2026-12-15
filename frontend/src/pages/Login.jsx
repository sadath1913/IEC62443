import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Logo from '../components/Logo';
import api, { apiErrMsg } from '../api/axios';

const MODE = { LOGIN: 'login', REGISTER: 'register', FORGOT: 'forgot', RESET: 'reset' };

const USERNAME_RULE = 'Username: 3–64 characters, letters, numbers, . _ - only.';
const PASSWORD_RULE =
  'Password: 12–128 characters with at least 3 of uppercase, lowercase, number, special character. ' +
  'Must not contain your username, email, employee ID or the application name.';

/* Solid, high-contrast inputs for the login surface (overrides the app-wide frosted style). */
const INPUT =
  'w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 ' +
  'placeholder-slate-400 shadow-sm backdrop-blur-none outline-none transition ' +
  'focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 focus:bg-white ' +
  'disabled:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed ' +
  'dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder-slate-500 ' +
  'dark:focus:border-blue-500 dark:focus:ring-blue-500/20 dark:focus:bg-slate-900';

const Field = ({ label, hint, htmlFor, children }) => (
  <div className="flex flex-col gap-1.5">
    {label && (
      <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>
    )}
    {children}
    {hint && <span className="text-xs text-slate-500 leading-relaxed dark:text-slate-400">{hint}</span>}
  </div>
);

const EyeIcon = ({ open }) => (
  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    {open ? (
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L3 3m6.878 6.878L21 21" />
    ) : (
      <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
      </>
    )}
  </svg>
);

const PasswordInput = ({ shown, onToggle, className = '', ...props }) => (
  <div className="relative">
    <input type={shown ? 'text' : 'password'} className={`${INPUT} pr-11 ${className}`} {...props} />
    <button type="button"
      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700
                 dark:text-slate-500 dark:hover:text-slate-300 transition-colors"
      onClick={onToggle}
      title={shown ? 'Hide password' : 'Show password'}
      aria-label="Toggle password visibility"
      tabIndex={-1}
    >
      <EyeIcon open={shown} />
    </button>
  </div>
);

const Alert = ({ tone, children }) => {
  const error = tone === 'error';
  return (
    <div role={error ? 'alert' : 'status'}
      className={`mb-5 flex gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed ${
        error
          ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300'
          : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
      }`}>
      <svg className="w-5 h-5 flex-shrink-0 mt-px" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        {error ? (
          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-5a.75.75 0 01.75.75v4.5a.75.75 0 01-1.5 0v-4.5A.75.75 0 0110 5zm0 10a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
        ) : (
          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
        )}
      </svg>
      <span>{children}</span>
    </div>
  );
};

const FEATURES = [
  {
    title: 'Structured assessments',
    body: 'Curated question banks with target vs. achieved security-level scoring.',
    icon: 'M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.745 3.745 0 0 1 21 12Z',
  },
  {
    title: 'Encrypted evidence vault',
    body: 'Attach evidence to every control. Files are encrypted at rest and versioned.',
    icon: 'M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z',
  },
  {
    title: 'Findings & remediation',
    body: 'Raise findings, assign actions and track them through to closure.',
    icon: 'M3.75 3v11.25A2.25 2.25 0 0 0 6 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0 1 18 16.5h-2.25m-7.5 0h7.5m-7.5 0-1 3m8.5-3 1 3m0 0 .5 1.5m-.5-1.5h-9.5m0 0-.5 1.5m.75-9 3-3 2.148 2.148A12.061 12.061 0 0 1 16.5 7.605',
  },
  {
    title: 'Complete audit trail',
    body: 'Role-based access, optional two-factor sign-in and a full record of every change.',
    icon: 'M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z',
  },
];

const PRODUCT_TAGLINE = 'IEC 62443 Compliance Audit Tool';

/* Decorative zones-and-conduits network drawn behind the brand panel (theme-aware via currentColor). */
const NetworkArt = () => (
  <svg className="absolute -right-24 bottom-0 w-[620px] max-w-none pointer-events-none
                  text-blue-600 opacity-[0.12] dark:text-blue-400 dark:opacity-[0.16]"
    viewBox="0 0 620 420" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1">
      <rect x="40"  y="40"  width="200" height="120" rx="10" strokeDasharray="4 6" />
      <rect x="320" y="20"  width="260" height="150" rx="10" strokeDasharray="4 6" />
      <rect x="120" y="240" width="420" height="150" rx="10" strokeDasharray="4 6" />
      <path d="M140 100H260M260 100V300M260 300H340M450 95V300M450 300H340M360 95H450M200 300V340M500 300V350" />
    </g>
    <g fill="currentColor">
      {[[140,100],[260,100],[360,95],[450,95],[540,95],[200,300],[340,300],[450,300],[200,340],[500,350],[260,300]]
        .map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="4" />)}
    </g>
    <g stroke="currentColor" strokeWidth="1.2" className="fill-[#EAF0FA] dark:fill-[#0A1628]">
      <circle cx="260" cy="200" r="7" />
      <circle cx="450" cy="200" r="7" />
    </g>
  </svg>
);

const gridBg = (glowA, glowB, line) => ({
  backgroundImage:
    `radial-gradient(60rem 40rem at 0% 0%, ${glowA}, transparent 60%),` +
    `radial-gradient(40rem 30rem at 100% 100%, ${glowB}, transparent 60%),` +
    `linear-gradient(${line} 1px, transparent 1px),` +
    `linear-gradient(90deg, ${line} 1px, transparent 1px)`,
  backgroundSize: 'auto, auto, 44px 44px, 44px 44px',
});

const BrandPanel = () => (
  <aside className="relative hidden lg:flex lg:w-[52%] xl:w-[55%] flex-col justify-between overflow-hidden
                    border-r border-slate-200 bg-[#EAF0FA] text-slate-900 px-12 xl:px-16 py-12
                    dark:border-transparent dark:bg-[#0A1628] dark:text-white">
    {/* Background: grid + soft light, one layer per theme */}
    <div className="absolute inset-0 pointer-events-none dark:hidden" aria-hidden="true"
      style={gridBg('rgba(37,99,235,0.16)', 'rgba(14,165,233,0.12)', 'rgba(15,23,42,0.05)')} />
    <div className="absolute inset-0 pointer-events-none hidden dark:block" aria-hidden="true"
      style={gridBg('rgba(37,99,235,0.35)', 'rgba(14,165,233,0.18)', 'rgba(148,163,184,0.07)')} />
    <NetworkArt />

    <div className="relative flex items-center gap-3">
      <Logo size={40} withWordmark={false} />
      <div className="leading-tight">
        <div className="text-xl font-semibold tracking-tight">ICAT</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">{PRODUCT_TAGLINE}</div>
      </div>
    </div>

    <div className="relative max-w-xl">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-700 dark:text-sky-400 mb-4">
        OT / ICS Security Assurance
      </p>
      <h2 className="text-4xl xl:text-[2.75rem] font-bold leading-[1.15] tracking-tight">
        Audit industrial control systems with confidence.
      </h2>
      <p className="mt-5 text-base text-slate-600 dark:text-slate-300 leading-relaxed">
        Plan assessments, capture evidence, rate maturity and security levels, and drive
        remediation, all in one auditable workspace.
      </p>

      <ul className="mt-10 grid gap-6 xl:grid-cols-2">
        {FEATURES.map(f => (
          <li key={f.title} className="flex gap-3.5">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg
                             border border-slate-200 bg-white text-blue-700 shadow-sm
                             dark:border-white/10 dark:bg-white/[0.06] dark:text-sky-300 dark:shadow-none">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d={f.icon} />
              </svg>
            </span>
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">{f.title}</div>
              <div className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{f.body}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>

    <div className="relative flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
      {['Maturity levels', 'Zones & conduits', 'Security levels'].map(t => (
        <span key={t} className="rounded-md border border-slate-300/80 bg-white/70 px-2.5 py-1 font-medium text-slate-600
                                 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">{t}</span>
      ))}
      <span className="ml-auto">© {new Date().getFullYear()} ICAT</span>
    </div>
  </aside>
);

export default function Login() {
  const [mode, setMode] = useState(MODE.LOGIN);
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [form, setForm] = useState({
    username: '', password: '', captcha: '',
    email: '', first_name: '', last_name: '', employee_id: '',
    token: '', new_password: '', confirm_password: '', otp: '',
  });
  const [mfaNeeded, setMfaNeeded] = useState(false);
  const [captcha, setCaptcha] = useState({ id: '', image: '' });
  const [captchaError, setCaptchaError] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [error, setError]     = useState('');
  const [notice, setNotice]   = useState('');
  const [loading, setLoading] = useState(false);

  const { login }         = useAuth();
  const { theme, toggle } = useTheme();
  const navigate          = useNavigate();
  const location          = useLocation();

  const refreshCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    setCaptchaError('');
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await api.get('/captcha/', { params: { t: Date.now() } });
        if (res?.data?.image) {
          setCaptcha({ id: res.data.captcha_id, image: res.data.image });
          setCaptchaError('');
          setCaptchaLoading(false);
          setForm(f => ({ ...f, captcha: '' }));
          return;
        }
        throw new Error('Empty CAPTCHA response.');
      } catch (err) {
        if (attempt === 0) {
          await new Promise(r => setTimeout(r, 600));
          continue;
        }
        setCaptcha({ id: '', image: '' });
        setCaptchaError(apiErrMsg(err) || 'Could not load the security check.');
      }
    }
    setCaptchaLoading(false);
    setForm(f => ({ ...f, captcha: '' }));
  }, []);

  useEffect(() => { refreshCaptcha(); }, [refreshCaptcha, mode]);

  useEffect(() => { if (location.state?.notice) setError(location.state.notice); }, [location.state]);

  // Email reset landing: /login?mode=reset opens the reset form. The
  // single-use code is typed in manually — it never travels in the URL.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('mode') === MODE.RESET) {
      setMode(MODE.RESET);
      setNotice('Enter the reset code from your email, then choose a new password below.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = e => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  const switchMode = next => { setMode(next); setError(''); setNotice(''); };

  const fail = err => {
    const status = err?.response?.status;
    const detail = err?.response?.data?.detail;
    if (err?.response?.data?.mfa_required) setMfaNeeded(true);   // second factor required
    if (!status || err.message === 'Network Error') {
      setError('Cannot reach the API. Start the backend, then try again.');
    } else {
      setError(detail || apiErrMsg(err) || `Request failed (${status}).`);
    }
    refreshCaptcha();
  };

  const submitLogin = async () => {
    if (!form.username.trim()) throw new Error('Username is required.');
    if (!form.password)        throw new Error('Password is required.');
    if (!form.captcha.trim())  throw new Error('Please complete the CAPTCHA.');
    await login(form.username.trim(), form.password, {
      captcha_id: captcha.id,
      captcha: form.captcha.trim(),
      ...(form.otp.trim() ? { otp: form.otp.trim() } : {}),
    });
    navigate(location.state?.from || '/', { replace: true });
  };

  const submitRegister = async () => {
    if (!form.username.trim()) throw new Error('Username is required.');
    if (!form.first_name.trim()) throw new Error('First name is required.');
    if (!form.email.trim()) throw new Error('Email is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      throw new Error('Enter a valid email address.');
    if (!form.captcha.trim()) throw new Error('Please complete the CAPTCHA.');
    const res = await api.post('/register/', {
      username: form.username.trim(), email: form.email.trim(),
      first_name: form.first_name.trim(), last_name: form.last_name.trim(),
      employee_id: form.employee_id.trim(),
      captcha_id: captcha.id, captcha: form.captcha.trim(),
    });
    setNotice(res.data.detail);
    setMode(MODE.LOGIN);
  };

  const submitForgot = async () => {
    const email = form.email.trim();
    if (!email || !email.includes('@')) throw new Error('Enter a valid email address.');
    const res = await api.post('/password/forgot/', {
      email,
      captcha_id: captcha.id, captcha: form.captcha.trim(),
    });
    // The server answers identically whether or not the address is registered, and never returns the code.
    // The code exists only in the e-mail sent to the registered address (in development with the console mail
    // backend it is printed in the backend terminal / `docker compose logs api`). Always move on to the code form.
    setForm(f => ({ ...f, token: '' }));
    setNotice(
      (res.data.detail || 'If that email address is registered, a reset code has been sent.') +
      ' Check your email (including the spam folder), then enter the code below. ' +
      'It expires in 30 minutes and can only be used once.'
    );
    setMode(MODE.RESET);
  };

  const submitReset = async () => {
    if (form.new_password !== form.confirm_password)
      throw new Error('The two passwords do not match.');
    const res = await api.post('/password/reset/', {
      token: form.token.trim(), new_password: form.new_password,
    });
    setNotice(res.data.detail);
    setForm(f => ({ ...f, new_password: '', confirm_password: '', password: '' }));
    setMode(MODE.LOGIN);
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setError(''); setNotice(''); setLoading(true);
    try {
      if (mode === MODE.LOGIN)         await submitLogin();
      else if (mode === MODE.REGISTER) await submitRegister();
      else if (mode === MODE.FORGOT)   await submitForgot();
      else                             await submitReset();
    } catch (err) {
      if (err?.response) fail(err);
      else { setError(err.message); refreshCaptcha(); }
    } finally {
      setLoading(false);
    }
  };

  const captchaBlock = (
    <Field label="Security check" htmlFor="captcha" hint="Characters are case-sensitive.">
      <div className="flex gap-2 items-stretch">
        {captcha.image ? (
          <img src={captcha.image} alt="CAPTCHA challenge"
            className="h-12 flex-1 min-w-0 rounded-lg border border-slate-300 object-contain bg-white dark:border-slate-700" />
        ) : (
          <div className="h-12 flex-1 rounded-lg border border-dashed border-slate-300
                          bg-slate-50 flex items-center justify-center text-xs text-slate-500
                          dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            {captchaLoading ? 'Loading…' : 'Unavailable. Click refresh to retry'}
          </div>
        )}
        <button
          type="button"
          className="w-12 flex items-center justify-center rounded-lg border border-slate-300 bg-white
                     text-slate-500 shadow-sm hover:text-blue-700 hover:border-blue-300 hover:bg-blue-50
                     transition-colors disabled:opacity-50
                     dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400
                     dark:hover:text-blue-300 dark:hover:bg-slate-800"
          onClick={refreshCaptcha}
          title="Get a new CAPTCHA"
          aria-label="Refresh CAPTCHA"
          disabled={captchaLoading}
        >
          <svg className={`w-5 h-5 ${captchaLoading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24"
            stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
          </svg>
        </button>
      </div>
      {captchaError && (
        <span className="text-xs text-red-600 dark:text-red-400">{captchaError}</span>
      )}
      <input
        id="captcha" name="captcha" type="text"
        placeholder="Enter the characters shown"
        value={form.captcha} onChange={change}
        autoComplete="off" autoCapitalize="characters" autoCorrect="off"
        disabled={loading || !captcha.image}
        className={INPUT}
      />
    </Field>
  );

  const titles = {
    [MODE.LOGIN]:    ['Sign in to your account', 'Enter your credentials to access the audit workspace.'],
    [MODE.REGISTER]: ['Request access',          'An administrator must approve new accounts.'],
    [MODE.FORGOT]:   ['Reset your password',     'We will email you a single-use reset code.'],
    [MODE.RESET]:    ['Set a new password',      'Choose a password that meets the security policy.'],
  };
  const [title, subtitle] = titles[mode];

  const linkCls = 'font-medium text-blue-700 hover:text-blue-800 hover:underline underline-offset-2 ' +
                  'dark:text-blue-400 dark:hover:text-blue-300';

  const apiState = captchaError ? 'down' : captcha.image ? 'up' : 'checking';

  return (
    <div className="min-h-screen flex bg-white dark:bg-slate-950">
      <BrandPanel />

      <main className="relative flex-1 flex flex-col bg-slate-50 dark:bg-slate-950">
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 sm:px-10 pt-6">
          <div className="lg:hidden flex items-center gap-2.5">
            <Logo size={32} withWordmark={false} />
            <div className="leading-tight">
              <div className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">ICAT</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{PRODUCT_TAGLINE}</div>
            </div>
          </div>
          <button
            className="ml-auto flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5
                       text-xs font-medium text-slate-600 shadow-sm hover:bg-slate-100 hover:text-slate-900
                       transition-colors dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400
                       dark:hover:bg-slate-800 dark:hover:text-slate-100"
            onClick={toggle} title="Toggle theme" type="button"
          >
            <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </div>

        {/* Form */}
        <div className="flex-1 flex items-center justify-center px-6 sm:px-10 py-10">
          <div className="w-full max-w-[420px] animate-fade-up">
            <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10
                            shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-12px_rgba(15,23,42,0.12)]
                            dark:border-slate-800 dark:bg-slate-900/70 dark:shadow-none">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h1>
              <p className="mt-1.5 mb-7 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>

              {error  && <Alert tone="error">{error}</Alert>}
              {notice && <Alert tone="success">{notice}</Alert>}

              <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
                {mode === MODE.LOGIN && (
                  <>
                    <Field label="Username or email" htmlFor="username">
                      <input id="username" name="username" type="text" placeholder="your.username or you@example.com"
                        value={form.username} onChange={change} autoComplete="username"
                        autoFocus disabled={loading} className={INPUT} />
                    </Field>
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor="password" className="text-sm font-medium text-slate-700 dark:text-slate-300">Password</label>
                        <button type="button" className={`text-sm ${linkCls}`} onClick={() => switchMode(MODE.FORGOT)}>
                          Forgot password?
                        </button>
                      </div>
                      <PasswordInput id="password" name="password" placeholder="Enter your password"
                        value={form.password} onChange={change} autoComplete="current-password"
                        disabled={loading} shown={showPassword} onToggle={() => setShowPassword(!showPassword)} />
                    </div>
                    {mfaNeeded && (
                      <Field label="Authentication code" htmlFor="otp" hint="6-digit code from your authenticator app.">
                        <input id="otp" name="otp" type="text" inputMode="numeric" autoComplete="one-time-code"
                          maxLength={6} placeholder="123456" autoFocus value={form.otp} onChange={change}
                          disabled={loading} data-testid="otp-input"
                          className={`${INPUT} font-mono tracking-[0.4em]`} />
                      </Field>
                    )}
                    {captchaBlock}
                  </>
                )}

                {mode === MODE.REGISTER && (
                  <>
                    <Field label="Username *" htmlFor="username" hint={USERNAME_RULE}>
                      <input id="username" name="username" type="text" placeholder="your.username"
                        value={form.username} onChange={change} autoComplete="username"
                        autoFocus disabled={loading} className={INPUT} />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="First name *" htmlFor="first_name">
                        <input id="first_name" name="first_name" type="text"
                          value={form.first_name} onChange={change} disabled={loading} className={INPUT} />
                      </Field>
                      <Field label="Last name" htmlFor="last_name">
                        <input id="last_name" name="last_name" type="text"
                          value={form.last_name} onChange={change} disabled={loading} className={INPUT} />
                      </Field>
                    </div>
                    <Field label="Work email *" htmlFor="email">
                      <input id="email" name="email" type="email" placeholder="you@company.com"
                        value={form.email} onChange={change} autoComplete="email" disabled={loading} className={INPUT} />
                    </Field>
                    <Field label="Employee ID" htmlFor="employee_id">
                      <input id="employee_id" name="employee_id" type="text"
                        value={form.employee_id} onChange={change} disabled={loading} className={INPUT} />
                    </Field>
                    {captchaBlock}
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      After approval you will receive a default password and must change it at first login.
                    </p>
                  </>
                )}

                {mode === MODE.FORGOT && (
                  <>
                    <Field label="Email" htmlFor="email">
                      <input id="email" name="email" type="email" placeholder="you@company.com"
                        value={form.email} onChange={change} autoFocus autoComplete="email" disabled={loading} className={INPUT} />
                    </Field>
                    {captchaBlock}
                  </>
                )}

                {mode === MODE.RESET && (
                  <>
                    <Field label="Reset code" htmlFor="token">
                      <input id="token" name="token" type="text"
                        placeholder="Paste the code from your email"
                        value={form.token} onChange={change} disabled={loading}
                        autoComplete="off" autoCapitalize="none" autoCorrect="off" className={INPUT} />
                    </Field>
                    <Field label="New password" htmlFor="new_password" hint={PASSWORD_RULE}>
                      <PasswordInput id="new_password" name="new_password"
                        value={form.new_password} onChange={change}
                        autoComplete="new-password" disabled={loading}
                        shown={showNewPassword} onToggle={() => setShowNewPassword(!showNewPassword)} />
                    </Field>
                    <Field label="Confirm new password" htmlFor="confirm_password">
                      <PasswordInput id="confirm_password" name="confirm_password"
                        value={form.confirm_password} onChange={change}
                        autoComplete="new-password" disabled={loading}
                        shown={showConfirmPassword} onToggle={() => setShowConfirmPassword(!showConfirmPassword)} />
                    </Field>
                  </>
                )}

                <button type="submit"
                  className="mt-1 w-full h-11 flex items-center justify-center gap-2 rounded-lg
                             bg-blue-700 text-white text-sm font-semibold shadow-sm
                             hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-600/30
                             transition-colors disabled:opacity-60 disabled:cursor-not-allowed
                             dark:bg-blue-600 dark:hover:bg-blue-500"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      Please wait…
                    </>
                  ) : mode === MODE.LOGIN    ? 'Sign in'
                    : mode === MODE.REGISTER ? 'Submit request'
                    : mode === MODE.FORGOT   ? 'Send reset code'
                    : 'Update password'}
                </button>
              </form>

              <div className="mt-7 pt-6 border-t border-slate-200 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {mode === MODE.LOGIN ? (
                  <>
                    Don&apos;t have an account?{' '}
                    <button type="button" className={linkCls} onClick={() => switchMode(MODE.REGISTER)}>
                      Request access
                    </button>
                  </>
                ) : (
                  <button type="button" className={linkCls} onClick={() => switchMode(MODE.LOGIN)}>
                    ← Back to sign in
                  </button>
                )}
              </div>
            </div>

            {/* Notice + status */}
            <div className="mt-6 flex items-start gap-2.5 text-xs text-slate-500 leading-relaxed dark:text-slate-500">
              <svg className="w-4 h-4 flex-shrink-0 mt-px" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
              </svg>
              <span>
                Authorised users only. Sign-in attempts and all activity in this system are recorded
                in the audit trail.
              </span>
            </div>
          </div>
        </div>

        <footer className="flex items-center justify-between gap-4 px-6 sm:px-10 pb-6 text-xs text-slate-400 dark:text-slate-500">
          <span className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${
              apiState === 'up' ? 'bg-emerald-500' : apiState === 'down' ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
            }`} />
            {apiState === 'up' ? 'All systems operational'
              : apiState === 'down' ? 'Service unreachable'
              : 'Checking service…'}
          </span>
          <span className="lg:hidden">© {new Date().getFullYear()} ICAT</span>
        </footer>
      </main>
    </div>
  );
}
