import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = os.environ.get('SECRET_KEY', 'django-insecure-checklist-portal-dev-key-change-in-production')
# DEBUG defaults to on for the local workflow (`manage.py runserver`); the
# Docker deployment sets DEBUG=0 via backend/.env.
DEBUG = os.environ.get('DEBUG', '1') == '1'
# In development accept any Host header. The CRA dev proxy forwards whatever
# host the browser used (localhost, 127.0.0.1, or a LAN IP); an unlisted host
# makes Django reject the request with 400 DisallowedHost, which the login page
# sees as "CAPTCHA unavailable". Production hosts come from ALLOWED_HOSTS env.
_ALLOWED_HOSTS_ENV = os.environ.get('ALLOWED_HOSTS', '')
if _ALLOWED_HOSTS_ENV:
    ALLOWED_HOSTS = [h.strip() for h in _ALLOWED_HOSTS_ENV.split(',') if h.strip()]
elif DEBUG:
    ALLOWED_HOSTS = ['*']
else:
    ALLOWED_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0']

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'corsheaders',
    'checklist',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    # Forces the Secure flag on cookies whenever the request arrived over HTTPS (must precede SessionMiddleware)
    'core.middleware.SecureCookiesOnHttpsMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    # CsrfViewMiddleware removed — CSRF enforced per-request by
    # SafeSessionAuthentication in core/authentication.py
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    # ICAT — absolute session cap + first-login password gate
    'core.middleware.AbsoluteSessionLifetimeMiddleware',
    'core.middleware.ConfigurableIdleTimeoutMiddleware',
    'core.middleware.ForcePasswordChangeMiddleware',
]

ROOT_URLCONF = 'core.urls'

TEMPLATES = [{
    'BACKEND': 'django.template.backends.django.DjangoTemplates',
    'DIRS': [],
    'APP_DIRS': True,
    'OPTIONS': {
        'context_processors': [
            'django.template.context_processors.debug',
            'django.template.context_processors.request',
            'django.contrib.auth.context_processors.auth',
            'django.contrib.messages.context_processors.messages',
        ],
    },
}]

WSGI_APPLICATION = 'core.wsgi.application'

# ── Environment (.env) ───────────────────────────────────────────────────────
# Settings are configured with environment variables. For local development put
# them in backend/.env (copy backend/.env.example). Real environment variables
# always win over .env values.
def _load_dotenv(path):
    if not path.exists():
        return
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, _, val = line.partition('=')
        key, val = key.strip(), val.strip().strip('"').strip("'")
        os.environ.setdefault(key, val)


_load_dotenv(BASE_DIR / '.env')

# ── Database (PostgreSQL only) ───────────────────────────────────────────────
# PostgreSQL is the only supported database. Configure with:
#
#   DB_NAME=ot_audit  DB_USER=ot_audit  DB_PASSWORD=...  DB_HOST=localhost
#   DB_PORT=5432      DB_SSLMODE=prefer
#
# DB_PASSWORD may be empty for local PostgreSQL installations configured with
# peer/trust authentication. Authentication endpoints that need the database
# will return the actual connection error if the configured database is down;
# database-independent endpoints such as CAPTCHA can still be served.
DB_NAME     = os.environ.get('DB_NAME', 'ot_audit')
DB_USER     = os.environ.get('DB_USER', 'ot_audit')
DB_PASSWORD = os.environ.get('DB_PASSWORD', '')
DB_HOST     = os.environ.get('DB_HOST', 'localhost')
DB_PORT     = os.environ.get('DB_PORT', '5432')

DATABASES = {
    'default': {
        'ENGINE':   'django.db.backends.postgresql',
        'NAME':     DB_NAME,
        'USER':     DB_USER,
        'PASSWORD': DB_PASSWORD,
        'HOST':     DB_HOST,
        'PORT':     DB_PORT,
        'CONN_MAX_AGE': int(os.environ.get('DB_CONN_MAX_AGE', 60)),
        'OPTIONS':  {'sslmode': os.environ.get('DB_SSLMODE', 'prefer')},
    }
}

# ── Password hashing ─────────────────────────────────────────────────────────
# Argon2id preferred, bcrypt (cost >= 12) as fallback. Both salt automatically.
PASSWORD_HASHERS = [
    'django.contrib.auth.hashers.Argon2PasswordHasher',
    'django.contrib.auth.hashers.BCryptSHA256PasswordHasher',
    'django.contrib.auth.hashers.PBKDF2PasswordHasher',
]

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
     'OPTIONS': {'min_length': 12}},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE     = 'UTC'
USE_I18N      = True
USE_TZ        = True
# AES-256-GCM key for evidence files / TOTP secrets (base64 of 32 bytes). Empty =
# derived from SECRET_KEY. Set explicitly in production and back it up.
EVIDENCE_ENCRYPTION_KEY = os.environ.get('EVIDENCE_ENCRYPTION_KEY', '')

STATIC_URL    = 'static/'
STATIC_ROOT   = BASE_DIR / 'staticfiles'   # `collectstatic` target for packaged (Docker) deploys
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# ── Django REST Framework ─────────────────────────────────────────────────────
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'core.authentication.SafeSessionAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
}

# ── Rate limiting of the unauthenticated endpoints (see checklist/ratelimit.py) ──────────────────────
# "attempts/seconds": when `attempts` events occur inside the window the key is blocked for that many seconds.
def _rate(name, default):
    raw = os.environ.get(name, default)
    try:
        attempts, seconds = (int(x) for x in str(raw).split('/', 1))
        return attempts, seconds
    except ValueError:
        attempts, seconds = (int(x) for x in default.split('/', 1))
        return attempts, seconds


AUTH_RATE_LOGIN_PER_IP    = _rate('AUTH_RATE_LOGIN_PER_IP',    '20/600')    # failed sign-ins per client IP
AUTH_RATE_FORGOT_PER_IP   = _rate('AUTH_RATE_FORGOT_PER_IP',   '10/900')    # password-reset requests per IP
AUTH_RATE_FORGOT_PER_MAIL = _rate('AUTH_RATE_FORGOT_PER_MAIL', '3/3600')    # ... per e-mail address
AUTH_RATE_RESET_PER_IP    = _rate('AUTH_RATE_RESET_PER_IP',    '10/900')    # reset-code redemptions per IP
AUTH_RATE_REGISTER_PER_IP = _rate('AUTH_RATE_REGISTER_PER_IP', '10/3600')   # self-registrations per IP
# Number of reverse-proxy hops in front of Django that append to X-Forwarded-For (nginx = 1).
TRUSTED_PROXY_COUNT = int(os.environ.get('TRUSTED_PROXY_COUNT', '1'))

# ── CORS ──────────────────────────────────────────────────────────────────────
CORS_ALLOWED_ORIGINS = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    # Local HTTPS dev server (`npm run dev:https`, mkcert certificate)
    'https://localhost:3000',
    'https://127.0.0.1:3000',
]
# Allow the dev frontend when it is opened via a LAN IP as well.
CORS_ALLOWED_ORIGIN_REGEXES = [r'^https?://[\w.-]+(:\d+)?$'] if DEBUG else []
if DEBUG:
    # Dev only: trust this computer's LAN origins (https://<LAN-IP>:3000) so the dev server can be opened from other
    # devices on the network (npm run dev:https:lan). Extra origins: DEV_EXTRA_ORIGINS=https://pc.local:3000,...
    from core.netutil import lan_ips
    for _ip in lan_ips():
        for _scheme in ('https', 'http'):
            CORS_ALLOWED_ORIGINS.append(f'{_scheme}://{_ip}:3000')
    CORS_ALLOWED_ORIGINS += [o.strip() for o in os.environ.get('DEV_EXTRA_ORIGINS', '').split(',') if o.strip()]
CSRF_TRUSTED_ORIGINS = list(CORS_ALLOWED_ORIGINS)
CORS_ALLOW_CREDENTIALS = True

# ── Cookies ───────────────────────────────────────────────────────────────────
# CRITICAL: SameSite must be 'Lax', NOT 'None'.
#
# SameSite=None requires Secure=True. On localhost (HTTP, not HTTPS),
# browsers SILENTLY DROP cookies with SameSite=None regardless of Secure
# setting. This means the session cookie is never sent → Django sees every
# request as anonymous → 403 "Authentication credentials were not provided."
#
# SameSite=Lax works correctly because CRA's dev proxy (port 3000→8000)
# makes all API requests appear same-origin to the browser.
#
CSRF_COOKIE_HTTPONLY = False    # JS must read csrftoken to attach to X-CSRFToken header
CSRF_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_SECURE   = False    # HTTP localhost — no HTTPS needed

SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SECURE   = False
SESSION_COOKIE_HTTPONLY = True  # Session ID must never be JS-readable

# Local HTTPS development (`npm run dev:https` → https://localhost:3000): the browser talks
# TLS to the React dev server, which proxies /api to Django over plain loopback HTTP.
# DEV_HTTPS=1 marks cookies Secure (as they will be in production) WITHOUT turning on
# SSL redirect / HSTS, which would break the loopback proxy hop.
DEV_HTTPS = os.environ.get('DEV_HTTPS', '0') == '1'
if DEV_HTTPS:
    CSRF_COOKIE_SECURE    = True
    SESSION_COOKIE_SECURE = True

# ── Session persistence ───────────────────────────────────────────────────────
# Default 30-minute IDLE timeout (Admin-configurable at runtime via
# SystemSettings, applied by core.middleware.ConfigurableIdleTimeoutMiddleware).
# SESSION_SAVE_EVERY_REQUEST makes it sliding, so the
# clock resets on activity. The absolute 12-hour cap is enforced by
# core.middleware.AbsoluteSessionLifetimeMiddleware.
SESSION_COOKIE_AGE           = 30 * 60             # 30 minutes idle
SESSION_SAVE_EVERY_REQUEST   = True
SESSION_EXPIRE_AT_BROWSER_CLOSE = False
SESSION_ENGINE = 'django.contrib.sessions.backends.db'

# ── Media ─────────────────────────────────────────────────────────────────────
MEDIA_URL  = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'
FILE_UPLOAD_MAX_MEMORY_SIZE = 20 * 1024 * 1024
DATA_UPLOAD_MAX_MEMORY_SIZE = 20 * 1024 * 1024

# ── Transport security ───────────────────────────────────────────────────────
# Behind TLS termination set SECURE_SSL=1 so authentication only ever happens
# over HTTPS/TLS 1.2+ and cookies are marked Secure.
_SECURE = os.environ.get('SECURE_SSL', '0') == '1'
if _SECURE:
    SECURE_SSL_REDIRECT       = True
    SESSION_COOKIE_SECURE     = True
    CSRF_COOKIE_SECURE        = True
    SECURE_HSTS_SECONDS       = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD       = True
    SECURE_PROXY_SSL_HEADER   = ('HTTP_X_FORWARDED_PROTO', 'https')
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY      = 'same-origin'
X_FRAME_OPTIONS             = 'DENY'

# ── Logging ──────────────────────────────────────────────────────────────────
# Plaintext passwords are never logged: DRF request bodies are not logged and
# Django's sensitive-variable filtering is left on.
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {'std': {'format': '[{asctime}] {levelname} {name}: {message}', 'style': '{'}},
    'handlers': {'console': {'class': 'logging.StreamHandler', 'formatter': 'std'}},
    'loggers': {
        'core.cache':      {'level': os.environ.get('CACHE_LOG_LEVEL', 'INFO')},
        'checklist.cache': {'level': os.environ.get('CACHE_LOG_LEVEL', 'INFO')},
    },
    'root': {'handlers': ['console'], 'level': os.environ.get('LOG_LEVEL', 'INFO')},
}

# ── Redis / caching ──────────────────────────────────────────────────────────
# Redis is a *disposable* performance layer. PostgreSQL stays the authoritative
# store: if Redis is unavailable every helper in core/cache.py degrades to a
# cache miss and the request is served from the database.
#
# Configure with environment variables only — never hard-code hosts, ports,
# databases or passwords:
#
#   REDIS_URL=redis://localhost:6379/1                 # development
#   REDIS_URL=rediss://:<password>@redis.internal:6379/1   # production (TLS + auth)
#
# REDIS_PASSWORD may be supplied separately when the URL is shared config; it is
# injected into the connection kwargs, never logged.
REDIS_URL = os.environ.get('REDIS_URL', '' if not DEBUG else 'redis://127.0.0.1:6379/1')
REDIS_PASSWORD = os.environ.get('REDIS_PASSWORD', '')
CACHE_ENABLED = os.environ.get('CACHE_ENABLED', '1') == '1'
CACHE_KEY_PREFIX = os.environ.get('CACHE_KEY_PREFIX', 'otcg')

REDIS_CONNECT_TIMEOUT = float(os.environ.get('REDIS_CONNECT_TIMEOUT', '2'))
REDIS_SOCKET_TIMEOUT  = float(os.environ.get('REDIS_SOCKET_TIMEOUT', '2'))
REDIS_MAX_CONNECTIONS = int(os.environ.get('REDIS_MAX_CONNECTIONS', '50'))
REDIS_RETRY_ATTEMPTS  = int(os.environ.get('REDIS_RETRY_ATTEMPTS', '2'))

if CACHE_ENABLED and REDIS_URL:
    _redis_options = {
        'CLIENT_CLASS': 'django_redis.client.DefaultClient',
        # Never let a slow/broken Redis stall a request; a failure is a miss.
        'IGNORE_EXCEPTIONS': True,
        'SOCKET_CONNECT_TIMEOUT': REDIS_CONNECT_TIMEOUT,
        'SOCKET_TIMEOUT': REDIS_SOCKET_TIMEOUT,
        'RETRY_ON_TIMEOUT': True,
        'MAX_CONNECTIONS': REDIS_MAX_CONNECTIONS,
        'CONNECTION_POOL_KWARGS': {
            'max_connections': REDIS_MAX_CONNECTIONS,
            'health_check_interval': 30,
            'retry_on_timeout': True,
        },
    }
    if REDIS_PASSWORD:
        _redis_options['PASSWORD'] = REDIS_PASSWORD

    CACHES = {
        'default': {
            'BACKEND': 'django_redis.cache.RedisCache',
            'LOCATION': REDIS_URL,
            'KEY_PREFIX': CACHE_KEY_PREFIX,
            'TIMEOUT': int(os.environ.get('CACHE_DEFAULT_TTL', '300')),
            'OPTIONS': _redis_options,
        }
    }
    # Swallow django-redis exceptions globally and log them instead of 500ing.
    DJANGO_REDIS_IGNORE_EXCEPTIONS = True
    DJANGO_REDIS_LOG_IGNORED_EXCEPTIONS = True
else:
    # No Redis configured (or caching switched off): in-process cache so the
    # code paths stay identical in tests and offline development.
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
            'LOCATION': 'otcg-local',
            'KEY_PREFIX': CACHE_KEY_PREFIX,
            'TIMEOUT': int(os.environ.get('CACHE_DEFAULT_TTL', '300')),
        }
    }

CACHE_DEFAULT_TTL = int(os.environ.get('CACHE_DEFAULT_TTL', '300'))
CACHE_TTL_JITTER = float(os.environ.get('CACHE_TTL_JITTER', '0.1'))

# Per-namespace TTLs (seconds). Slow-moving reference data lives longer than
# derived, frequently changing figures.
CACHE_TTLS = {
    'standards':    int(os.environ.get('CACHE_TTL_STANDARDS', '1800')),
    'requirements': int(os.environ.get('CACHE_TTL_REQUIREMENTS', '1800')),
    'checklists':   int(os.environ.get('CACHE_TTL_CHECKLISTS', '60')),
    'assessment':   int(os.environ.get('CACHE_TTL_ASSESSMENT', '120')),
    'dashboard':    int(os.environ.get('CACHE_TTL_DASHBOARD', '120')),
}

# Sessions deliberately stay in PostgreSQL (SESSION_ENGINE above): session rows
# are security-relevant and must survive a Redis restart.

# ── Celery (same Redis infrastructure, separate logical databases) ───────────
# Broker and result backend are environment-driven; nothing is hard-coded.
#
#   CELERY_BROKER_URL=redis://127.0.0.1:6379/2
#   CELERY_RESULT_BACKEND=redis://127.0.0.1:6379/3
#
# Redis holds only transient task state. Every user-visible job is persisted in
# PostgreSQL as checklist.BackgroundJob, which is the audit-traceable record.
CELERY_BROKER_URL = os.environ.get('CELERY_BROKER_URL', '')
CELERY_RESULT_BACKEND = os.environ.get('CELERY_RESULT_BACKEND', '')
# Development/testing convenience: run tasks inline instead of via a worker.
CELERY_TASK_ALWAYS_EAGER = os.environ.get('CELERY_TASK_ALWAYS_EAGER', '0') == '1'
CELERY_TASK_EAGER_PROPAGATES = CELERY_TASK_ALWAYS_EAGER
CELERY_BROKER_CONNECTION_RETRY_ON_STARTUP = True
CELERY_BROKER_TRANSPORT_OPTIONS = {
    'socket_connect_timeout': REDIS_CONNECT_TIMEOUT,
    'socket_timeout': REDIS_SOCKET_TIMEOUT,
    'retry_on_timeout': True,
    'visibility_timeout': int(os.environ.get('CELERY_VISIBILITY_TIMEOUT', '3600')),
}
CELERY_REDIS_MAX_CONNECTIONS = REDIS_MAX_CONNECTIONS

CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TIMEZONE = TIME_ZONE
CELERY_ENABLE_UTC = True

# ── Worker behaviour ─────────────────────────────────────────────────────────
# acks_late + reject_on_worker_lost: a task is acknowledged only after it
# finishes, so a worker crash re-queues the work instead of losing it. Tasks are
# written to be idempotent, which makes redelivery safe.
CELERY_TASK_ACKS_LATE = True
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_WORKER_PREFETCH_MULTIPLIER = int(os.environ.get('CELERY_PREFETCH', '1'))
CELERY_WORKER_MAX_TASKS_PER_CHILD = int(os.environ.get('CELERY_MAX_TASKS_PER_CHILD', '100'))
CELERY_WORKER_CONCURRENCY = int(os.environ.get('CELERY_CONCURRENCY', '2'))
CELERY_WORKER_SEND_TASK_EVENTS = True
CELERY_TASK_SEND_SENT_EVENT = True
CELERY_TASK_TRACK_STARTED = True
# Global ceilings; individual tasks may tighten these.
CELERY_TASK_SOFT_TIME_LIMIT = int(os.environ.get('CELERY_SOFT_TIME_LIMIT', '540'))
CELERY_TASK_TIME_LIMIT = int(os.environ.get('CELERY_TIME_LIMIT', '600'))
# Results are a convenience only — they expire quickly (PostgreSQL is the record).
CELERY_RESULT_EXPIRES = int(os.environ.get('CELERY_RESULT_EXPIRES', '3600'))
CELERY_RESULT_EXTENDED = True

# Named queues keep slow report/import work from starving short tasks.
CELERY_TASK_DEFAULT_QUEUE = 'default'
CELERY_TASK_ROUTES = {
    'checklist.reports.*': {'queue': 'reports'},
    'checklist.imports.*': {'queue': 'imports'},
    'checklist.maintenance.*': {'queue': 'maintenance'},
}

# ── Celery Beat ──────────────────────────────────────────────────────────────
# The nightly backup is scheduled here (env-driven; see backend/.env.example).
# Cleanup jobs stay opt-in: uncomment an entry to enable one.
#
#   from celery.schedules import crontab
#   CELERY_BEAT_SCHEDULE['nightly-report-cleanup'] = {
#       'task': 'checklist.maintenance.cleanup_reports',
#       'schedule': crontab(hour=2, minute=30),
#   }
BACKUP_ENABLED = os.environ.get('BACKUP_ENABLED', '1') == '1'
BACKUP_CRON = os.environ.get('BACKUP_CRON', '30 2 * * *')   # min hour dom mon dow
BACKUP_KEEP_COUNT = int(os.environ.get('BACKUP_KEEP_COUNT', '7'))
# Empty = <backend>/backups (in Docker: /app/backups — mount it to the host,
# see docker-compose.yml, or nightly artefacts vanish with the container).
BACKUP_DIR = os.environ.get('BACKUP_DIR', '')


def _parse_backup_cron(expr):
    from celery.schedules import crontab
    parts = (expr or '').split()
    if len(parts) != 5:
        raise ValueError(f'BACKUP_CRON must have 5 fields, got: {expr!r}')
    return crontab(minute=parts[0], hour=parts[1], day_of_month=parts[2],
                   month_of_year=parts[3], day_of_week=parts[4])


CELERY_BEAT_SCHEDULE = {}
if BACKUP_ENABLED:
    try:
        _backup_schedule = _parse_backup_cron(BACKUP_CRON)
    except ValueError:
        _backup_schedule = None
        import logging as _logging
        _logging.getLogger('core.settings').warning(
            'Ignoring invalid BACKUP_CRON=%r; nightly backup disabled. '
            'Use 5 cron fields, e.g. "30 2 * * *".', BACKUP_CRON)
    if _backup_schedule is not None:
        CELERY_BEAT_SCHEDULE['nightly-backup'] = {
            'task': 'checklist.backups.nightly_backup',
            'schedule': _backup_schedule,
            'options': {'queue': 'maintenance'},
        }

# ── Email (password reset) ────────────────────────────────────────────────────
# Development default prints mail to the runserver console; set EMAIL_BACKEND
# to the SMTP backend plus host/credentials in backend/.env for production.
#
# Working Gmail example (needs an App Password, not your login password):
#   EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
#   EMAIL_HOST=smtp.gmail.com
#   EMAIL_PORT=587
#   EMAIL_USE_TLS=1
#   EMAIL_HOST_USER=you@gmail.com
#   EMAIL_HOST_PASSWORD=<16-char-app-password>
#   DEFAULT_FROM_EMAIL=ICAT <you@gmail.com>
#   FRONTEND_URL=http://localhost:3000        # Docker: http://<target-ip>:8080
#
# Generic relay on port 465 (implicit TLS):
#   EMAIL_PORT=465
#   EMAIL_USE_TLS=0
#   EMAIL_USE_SSL=1
def _env(*names, default=''):
    """First non-empty environment variable among `names` (EMAIL_* names win; SMTP_* are accepted aliases)."""
    for n in names:
        v = os.environ.get(n)
        if v not in (None, ''):
            return v
    return default


EMAIL_HOST = _env('EMAIL_HOST', 'SMTP_HOST', default='localhost')
# SMTP configured on purpose (host given) → real delivery even in DEBUG; otherwise the dev console backend.
_SMTP_GIVEN = bool(_env('EMAIL_HOST', 'SMTP_HOST'))
EMAIL_BACKEND = os.environ.get(
    'EMAIL_BACKEND',
    'django.core.mail.backends.smtp.EmailBackend' if (_SMTP_GIVEN or not DEBUG)
    else 'django.core.mail.backends.console.EmailBackend',
)
EMAIL_PORT = int(_env('EMAIL_PORT', 'SMTP_PORT', default='25'))
EMAIL_USE_TLS = _env('EMAIL_USE_TLS', 'SMTP_USE_TLS', default='0') == '1'
EMAIL_USE_SSL = _env('EMAIL_USE_SSL', 'SMTP_USE_SSL', default='0') == '1'
# Fail fast instead of hanging an admin action on a dead relay.
EMAIL_TIMEOUT = int(os.environ.get('EMAIL_TIMEOUT', '10'))
EMAIL_HOST_USER = _env('EMAIL_HOST_USER', 'SMTP_USER')
EMAIL_HOST_PASSWORD = _env('EMAIL_HOST_PASSWORD', 'SMTP_PASSWORD')
DEFAULT_FROM_EMAIL = _env('DEFAULT_FROM_EMAIL', 'SMTP_FROM_EMAIL', default='ICAT <noreply@localhost>')
# Public frontend origin used to build absolute links inside outgoing mail.
# Local `npm start` → http://localhost:3000 ; Docker nginx → http://<host>:8080.
_DEFAULT_FRONTEND_URL = 'https://localhost:3000' if os.environ.get('DEV_HTTPS', '0') == '1' else 'http://localhost:3000'
# Canonical public address of the app, used to build links in e-mails (account setup, password reset).
# APP_BASE_URL is the preferred name; FRONTEND_URL is kept as an alias for existing .env files.
# It must be an address recipients can actually open — e.g. https://192.168.1.20:3000 on a LAN, or your real
# domain in production — never "localhost" unless everyone uses the same computer.
APP_BASE_URL = (os.environ.get('APP_BASE_URL') or os.environ.get('FRONTEND_URL') or _DEFAULT_FRONTEND_URL).rstrip('/')
FRONTEND_URL = APP_BASE_URL
APP_NAME = os.environ.get('APP_NAME', 'ICAT')
# Lifetime of the e-mailed account-setup link, and the minimum gap between two setup e-mails to one user.
ACCOUNT_SETUP_TOKEN_TTL_HOURS = int(os.environ.get('ACCOUNT_SETUP_TOKEN_TTL_HOURS', '48'))
SETUP_EMAIL_COOLDOWN_SECONDS = int(os.environ.get('SETUP_EMAIL_COOLDOWN_SECONDS', '60'))
# True when production SMTP looks deliberately configured (host set + either
# console backend explicitly, or credentials/host that is not bare localhost).
_email_backend = EMAIL_BACKEND
EMAIL_CONFIGURED = (
    _email_backend == 'django.core.mail.backends.console.EmailBackend'
    or (EMAIL_HOST not in ('', 'localhost', '127.0.0.1') or EMAIL_HOST_USER or EMAIL_HOST_PASSWORD)
)

# ── Generated artefacts ──────────────────────────────────────────────────────
# Reports and transient import uploads live under MEDIA_ROOT; evidence files are
# untouched by any cleanup job.
REPORT_SUBDIR = os.environ.get('REPORT_SUBDIR', 'reports')
IMPORT_SUBDIR = os.environ.get('IMPORT_SUBDIR', 'imports')
REPORT_RETENTION_DAYS = int(os.environ.get('REPORT_RETENTION_DAYS', '30'))

# Task logging (structured lifecycle records: name, task id, worker, outcome).
LOGGING['loggers'].update({
    'core.celery':      {'level': os.environ.get('CELERY_LOG_LEVEL', 'INFO')},
    'checklist.tasks':  {'level': os.environ.get('CELERY_LOG_LEVEL', 'INFO')},
    'checklist.jobs':   {'level': os.environ.get('CELERY_LOG_LEVEL', 'INFO')},
})
