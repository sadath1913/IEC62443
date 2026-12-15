"""
checklist/security.py

Authentication hardening helpers for ICAT:
  • Username format validation           (3–64 chars, [A-Za-z0-9._-])
  • Password policy validation           (12–128, 3-of-4 classes, no context words,
                                          not a common/compromised password)
  • Password history (last 10) checks
  • Account lockout bookkeeping          (5 failures → 30 min lock)
  • Self-contained SVG CAPTCHA           (no external service / no extra deps)
  • Authentication event logging
"""

import base64
import hashlib
import hmac
import random
import re
import secrets
import string
import unicodedata
from datetime import timedelta

from django.contrib.auth.hashers import check_password
from django.core import signing
from django.utils import timezone

APP_NAME_TOKENS = ['otaudit', 'ot audit', 'otauditsystem', 'checklist', 'portal', 'audit']

USERNAME_RE = re.compile(r'^[A-Za-z0-9._-]{3,64}$')

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES     = 30
PASSWORD_HISTORY    = 10
CAPTCHA_TTL_MINUTES = 10
CAPTCHA_SIGNING_SALT = 'ot-audit.captcha.v1'

# A compact list of the most frequently breached passwords. Kept inline so the
# check works offline; extend freely or swap for a HIBP range lookup.
COMMON_PASSWORDS = {
    '123456', '123456789', '12345678', 'password', 'qwerty', 'qwerty123', '111111',
    '12345', 'abc123', 'password1', 'password123', '1234567', '1234567890', 'iloveyou',
    'admin', 'admin123', 'welcome', 'welcome1', 'welcome123', 'monkey', 'dragon',
    'letmein', 'login', 'princess', 'sunshine', 'football', 'baseball', 'master',
    'shadow', 'superman', 'trustno1', 'qazwsx', 'passw0rd', 'p@ssw0rd', 'p@ssword',
    'zaq12wsx', 'starwars', 'whatever', 'changeme', 'default', 'root', 'toor',
    'test123', 'user123', 'guest', 'temp123', 'secret', 'access', 'ot12345',
    'scada123', 'plc12345', 'siemens', 'rockwell', 'industrial',
}


# ─────────────────────────────────────────────────────────────────────────────
#  Username
# ─────────────────────────────────────────────────────────────────────────────

def validate_username(raw):
    """Returns (cleaned_username, error_or_None)."""
    if raw is None:
        return '', 'Username is required.'
    if raw != raw.strip():
        return '', 'Username must not start or end with a space.'
    name = raw.strip()
    if len(name) < 3 or len(name) > 64:
        return '', 'Username must be 3–64 characters long.'
    if not USERNAME_RE.match(name):
        return '', 'Username may only contain letters, numbers, period (.), underscore (_) and hyphen (-).'
    return name, None


def username_taken(name, exclude_user_id=None):
    from django.contrib.auth.models import User
    qs = User.objects.filter(username__iexact=name)
    if exclude_user_id:
        qs = qs.exclude(pk=exclude_user_id)
    return qs.exists()


# ─────────────────────────────────────────────────────────────────────────────
#  Password policy
# ─────────────────────────────────────────────────────────────────────────────

def _classes(pw):
    upper = any(c.isupper() for c in pw)
    lower = any(c.islower() for c in pw)
    digit = any(c.isdigit() for c in pw)
    special = any((not c.isalnum()) and not c.isspace() for c in pw)
    return sum([upper, lower, digit, special])


def _norm(value):
    if not value:
        return ''
    value = unicodedata.normalize('NFKC', str(value)).lower()
    return re.sub(r'[^a-z0-9]', '', value)


def validate_password_policy(password, *, username='', email='', employee_id='', first_name='', last_name=''):
    """
    Returns a list of human-readable violations. Empty list = password accepted.
      • 12–128 characters, any printable ASCII/Unicode (NFR-10)
      • at least 3 of 4 character classes
      • not a known common/compromised password
      • must not contain username / email / employee id / app name
    """
    errors = []
    if not password:
        return ['Password is required.']
    if len(password) < 12 or len(password) > 128:
        errors.append('Password must be 12–128 characters long.')
    if _classes(password) < 3:
        errors.append('Password must include at least 3 of: uppercase, lowercase, number, special character.')
    if password.strip().lower() in COMMON_PASSWORDS:
        errors.append('This password appears on the common/compromised password list.')

    haystack = _norm(password)
    context_terms = []
    for value in (username, first_name, last_name, employee_id):
        term = _norm(value)
        if len(term) >= 3:
            context_terms.append((term, 'personal details'))
    if email:
        local = _norm(str(email).split('@')[0])
        if len(local) >= 3:
            context_terms.append((local, 'your email address'))
    for token in APP_NAME_TOKENS:
        context_terms.append((_norm(token), 'the application name'))

    for term, label in context_terms:
        if term and term in haystack:
            errors.append(f'Password must not contain {label}.')
            break
    return errors


def password_reused(user, password):
    """True when the raw password matches the current one or the last N history entries."""
    from .models import PasswordHistory
    if user.password and check_password(password, user.password):
        return True
    recent = PasswordHistory.objects.filter(user=user).order_by('-created_at')[:PASSWORD_HISTORY]
    return any(check_password(password, entry.password_hash) for entry in recent)


def record_password(user):
    """Store the user's *current* hash in history and trim to the last N."""
    from .models import PasswordHistory
    PasswordHistory.objects.create(user=user, password_hash=user.password)
    keep = list(
        PasswordHistory.objects.filter(user=user)
        .order_by('-created_at')
        .values_list('id', flat=True)[:PASSWORD_HISTORY]
    )
    PasswordHistory.objects.filter(user=user).exclude(id__in=keep).delete()


def generate_default_password(length=14):
    """Strong random default password handed to a newly approved user."""
    alphabet = string.ascii_letters + string.digits + '!@#$%^&*?-_'
    while True:
        pw = ''.join(secrets.choice(alphabet) for _ in range(length))
        if _classes(pw) >= 3 and pw.strip().lower() not in COMMON_PASSWORDS:
            return pw


# ─────────────────────────────────────────────────────────────────────────────
#  Lockout
# ─────────────────────────────────────────────────────────────────────────────

def is_locked(profile):
    return bool(profile.locked_until and profile.locked_until > timezone.now())


def lock_remaining_minutes(profile):
    if not is_locked(profile):
        return 0
    delta = profile.locked_until - timezone.now()
    return max(1, int(delta.total_seconds() // 60) + 1)


def register_failure(profile):
    """Increment the failure counter; lock for the configured duration at the threshold."""
    profile.failed_attempts = (profile.failed_attempts or 0) + 1
    if profile.failed_attempts >= MAX_FAILED_ATTEMPTS:
        # Admin-configurable duration (Settings → Security), flat — no backoff.
        from .sysconfig import get_lockout_minutes
        minutes = get_lockout_minutes()
        profile.locked_until = timezone.now() + timedelta(minutes=minutes)
    profile.save(update_fields=['failed_attempts', 'locked_until'])
    return profile


def reset_failures(profile):
    if profile.failed_attempts or profile.locked_until:
        profile.failed_attempts = 0
        profile.locked_until = None
        profile.save(update_fields=['failed_attempts', 'locked_until'])
    # A successful sign-in / password reset also lifts the rate-limit block kept for the user name
    # (the block is keyed by what was typed, so clear both common spellings).
    from . import ratelimit
    user = profile.user
    for ident in {user.username, (user.email or '')}:
        if ident:
            ratelimit.clear(ratelimit.key('login:user', ident))


def lock_remaining_seconds(profile):
    if not is_locked(profile):
        return 0
    return max(1, int((profile.locked_until - timezone.now()).total_seconds()) + 1)


_DUMMY_HASH = None


def burn_password_hash(password):
    """Spend the same time a real password check would, for sign-in attempts that never reach one
    (unknown / inactive / locked account). Keeps response time from revealing whether an account exists."""
    global _DUMMY_HASH
    from django.contrib.auth.hashers import make_password
    if _DUMMY_HASH is None:
        _DUMMY_HASH = make_password(secrets.token_urlsafe(16))
    check_password(password or '', _DUMMY_HASH)


# ─────────────────────────────────────────────────────────────────────────────
#  CAPTCHA  (self-contained, dependency-free SVG)
# ─────────────────────────────────────────────────────────────────────────────

CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'   # no 0/O/1/I ambiguity


def new_captcha(length=5):
    """Returns a signed, database-independent challenge token and SVG data URI."""
    answer = ''.join(secrets.choice(CAPTCHA_ALPHABET) for _ in range(length))
    nonce = secrets.token_hex(16)
    digest = hashlib.sha256(f'{nonce}:{answer}'.encode('utf-8')).hexdigest()
    token = signing.dumps(
        {'nonce': nonce, 'digest': digest},
        salt=CAPTCHA_SIGNING_SALT,
        compress=True,
    )
    return token, render_captcha_svg(answer)


def render_captcha_svg(answer):
    """Returns a base64 data-URI SVG with warped glyphs + noise."""
    rnd = random.Random(answer + secrets.token_hex(4))
    w, h = 190, 62
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">',
        f'<rect width="{w}" height="{h}" rx="10" fill="#eef2f7"/>',
    ]
    for _ in range(6):
        x1, y1, x2, y2 = rnd.randint(0, w), rnd.randint(0, h), rnd.randint(0, w), rnd.randint(0, h)
        cx, cy = rnd.randint(0, w), rnd.randint(0, h)
        parts.append(
            f'<path d="M{x1} {y1} Q{cx} {cy} {x2} {y2}" stroke="#9db1c9" '
            f'stroke-width="{rnd.choice([1, 1.4])}" fill="none" opacity="0.55"/>'
        )
    for _ in range(45):
        parts.append(
            f'<circle cx="{rnd.randint(0, w)}" cy="{rnd.randint(0, h)}" r="{rnd.choice([1, 1.5])}" '
            f'fill="#8fa4bd" opacity="0.4"/>'
        )
    step = (w - 30) / max(1, len(answer))
    for i, ch in enumerate(answer):
        x = 20 + i * step
        y = 44 + rnd.randint(-5, 5)
        rot = rnd.randint(-24, 24)
        colour = rnd.choice(['#1f3557', '#28456e', '#123a5e', '#33507a'])
        parts.append(
            f'<text x="{x:.1f}" y="{y}" font-family="Georgia,serif" font-size="{rnd.randint(28, 34)}" '
            f'font-weight="700" fill="{colour}" transform="rotate({rot} {x:.1f} {y})">{ch}</text>'
        )
    parts.append('</svg>')
    svg = ''.join(parts)
    return 'data:image/svg+xml;base64,' + base64.b64encode(svg.encode('utf-8')).decode('ascii')


def verify_captcha(captcha_id, answer):
    """Verify a signed challenge token. Returns an error string or None.

    Comparison is case-sensitive: the answer must match the rendered
    glyphs exactly (the alphabet is uppercase-only by design).
    """
    if not captcha_id or not answer:
        return 'Please complete the CAPTCHA.'
    try:
        payload = signing.loads(
            str(captcha_id),
            salt=CAPTCHA_SIGNING_SALT,
            max_age=CAPTCHA_TTL_MINUTES * 60,
        )
        nonce = payload['nonce']
        expected = payload['digest']
        actual = hashlib.sha256(
            f'{nonce}:{str(answer).strip()}'.encode('utf-8')
        ).hexdigest()
    except (signing.BadSignature, signing.SignatureExpired, KeyError, TypeError, ValueError):
        return 'CAPTCHA expired. Please refresh it and try again.'
    # SINGLE USE: every challenge may be answered exactly once, right or wrong. Without this a solved
    # token could be replayed for the whole 10-minute lifetime and a wrong one guessed again and again.
    if not _consume_captcha(str(captcha_id)):
        return 'CAPTCHA already used. Please refresh it and try again.'
    if not hmac.compare_digest(expected, actual):
        return 'Incorrect CAPTCHA. Please try again.'
    return None


def _consume_captcha(captcha_id):
    """Atomically mark a challenge as used. False when it had been used before."""
    from django.db import IntegrityError, transaction
    from .models import UsedCaptcha
    digest = hashlib.sha256(captcha_id.encode('utf-8')).hexdigest()
    try:
        with transaction.atomic():
            UsedCaptcha.objects.create(digest=digest)
    except IntegrityError:
        return False
    if random.random() < 0.02:       # opportunistic purge: rows are only needed for the token lifetime
        UsedCaptcha.objects.filter(
            used_at__lt=timezone.now() - timedelta(minutes=CAPTCHA_TTL_MINUTES + 5)).delete()
    return True


# ─────────────────────────────────────────────────────────────────────────────
#  Authentication event logging
# ─────────────────────────────────────────────────────────────────────────────

def _is_private_ip(value):
    import ipaddress
    try:
        ip = ipaddress.ip_address(value)
    except ValueError:
        return False
    return ip.is_private or ip.is_loopback or ip.is_link_local


def client_ip(request):
    """The caller's address, resistant to a forged X-Forwarded-For header.

    ``X-Forwarded-For`` is only believed when the TCP peer (REMOTE_ADDR) is a private/loopback address,
    i.e. our own reverse proxy (nginx in Docker, the dev-server proxy). In that case the entry written by the
    trusted proxy hop(s) is used: counted from the RIGHT, ``TRUSTED_PROXY_COUNT`` hops (default 1). Anything a
    client put at the left of the header is ignored, so it can neither spoof the audit log nor dodge rate limits.
    """
    from django.conf import settings
    peer = (request.META.get('REMOTE_ADDR') or '').strip()
    fwd = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if fwd and _is_private_ip(peer):
        hops = [h.strip() for h in fwd.split(',') if h.strip()]
        n = max(1, int(getattr(settings, 'TRUSTED_PROXY_COUNT', 1)))
        if hops:
            return hops[-n if len(hops) >= n else 0][:45]
    return peer[:45]


_AUTH_TO_ACTIVITY = {
    'login_success': 'auth.login', 'login_failed': 'auth.login_failed',
    'logout': 'auth.logout', 'password_change': 'auth.password',
    'password_reset': 'auth.password', 'lockout': 'auth.lockout',
    'register': 'auth.registration', 'approved': 'auth.registration',
    'rejected': 'auth.registration', 'disabled': 'user.disabled',
    'enabled': 'user.enabled',
    'setup_email': 'auth.registration', 'setup_complete': 'auth.registration',
}


def log_auth_event(request, event, *, user=None, username='', detail=''):
    """Record an authentication / account event.

    Written to AuthEvent (the sign-in security log) AND mirrored into
    AuditActivity, which is the single consolidated audit trail for
    create / update / delete / status-change / login-logout events.
    Never let logging break the request it is observing.
    """
    from .models import AuthEvent
    ip = client_ip(request)
    ua = (request.META.get('HTTP_USER_AGENT') or '')[:400]
    uname = (username or (getattr(user, 'username', '') or ''))[:150]
    try:
        AuthEvent.objects.create(
            user=user if (user and getattr(user, 'pk', None)) else None,
            username=uname, event=event, ip_address=ip, user_agent=ua,
            detail=detail[:300],
        )
    except Exception:
        pass
    try:
        from .activity import log_activity
        mapped = _AUTH_TO_ACTIVITY.get(str(event))
        if mapped:
            req_user = getattr(request, 'user', None)
            actor = req_user if (req_user is not None and getattr(req_user, 'is_authenticated', False)) else user
            label = dict(AuthEvent.Event.choices).get(event, str(event))
            prev = new = ''
            if mapped == 'user.disabled':
                prev, new = 'active', 'disabled'
            elif mapped == 'user.enabled':
                prev, new = 'disabled', 'active'
            log_activity(
                actor if (actor and getattr(actor, 'pk', None)) else None, mapped,
                object_type='user', object_id=getattr(user, 'pk', '') or '',
                prev_value=prev, new_value=new,
                description=f'{label}: {uname or "unknown"}'[:300] + (f' — {detail}' if detail else ''),
                metadata={'username': uname, 'ip': ip, 'user_agent': ua,
                          'detail': detail, 'auth_event': str(event)})
    except Exception:
        pass


def kill_user_sessions(user, keep_session_key=None):
    """Invalidate every active DB session belonging to this user."""
    from django.contrib.sessions.models import Session
    from .events import publish
    now = timezone.now()
    killed_other_session = False
    for sess in Session.objects.filter(expire_date__gte=now):
        try:
            data = sess.get_decoded()
        except Exception:
            continue
        if str(data.get('_auth_user_id')) == str(user.pk):
            if keep_session_key and sess.session_key == keep_session_key:
                continue
            sess.delete()
            killed_other_session = True

    # Push an instant logout to any browser tab this user has open elsewhere
    # (e.g. the admin disabled them, or reset their password, while logged in).
    # exclude_session_key lets the tab that owns the *surviving* session (e.g.
    # the one that just logged in, or just changed its own password) ignore
    # the broadcast instead of logging itself out.
    if killed_other_session:
        publish(user.pk, 'force_logout', {'exclude_session_key': keep_session_key})
