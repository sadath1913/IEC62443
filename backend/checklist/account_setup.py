"""
checklist/account_setup.py — secure account activation + first-password setup.

Flow: admin activates a pending registration → a single-use token (stored only as a SHA-256 hash) is created →
an e-mail with a time-limited link goes to the REGISTERED address → the user opens the link and chooses their own
password. No password (default or otherwise) is ever e-mailed or returned to the admin.

The raw token travels only inside the link's URL *fragment* (…/setup-account#token=…): fragments are not sent to
the server, not written to access logs and not sent in Referer headers. The page removes it from the address bar
as soon as it has read it.
"""
import hashlib
import logging
import secrets
from datetime import timedelta
from html import escape
from urllib.parse import urlparse

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection
from django.db import transaction
from django.utils import timezone

from .models import AccountSetupToken, ApprovalStatus

logger = logging.getLogger(__name__)


def _hash(raw: str) -> str:
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


def ttl_hours() -> int:
    return max(1, int(getattr(settings, 'ACCOUNT_SETUP_TOKEN_TTL_HOURS', 48)))


def ttl_text() -> str:
    h = ttl_hours()
    return f'{h // 24} day(s)' if h % 24 == 0 and h >= 24 else f'{h} hour(s)'


def build_setup_link(raw_token: str) -> str:
    return f"{settings.APP_BASE_URL.rstrip('/')}/setup-account#token={raw_token}"


def link_warnings() -> list:
    """Configuration problems that would make the e-mailed link unusable for the recipient."""
    out = []
    host = (urlparse(settings.APP_BASE_URL).hostname or '').lower()
    scheme = urlparse(settings.APP_BASE_URL).scheme
    if host in ('localhost', '127.0.0.1', '::1'):
        out.append('APP_BASE_URL points to localhost: the e-mailed link only works on the server computer. '
                   'Set APP_BASE_URL in backend/.env to the address users open (for example https://192.168.1.20:3000).')
    if scheme != 'https':
        out.append('APP_BASE_URL is not https:// — the password-setup page should be served over HTTPS.')
    return out


def mask_email(email: str) -> str:
    local, _, domain = (email or '').partition('@')
    if not domain:
        return ''
    return f"{local[:1]}{'*' * max(2, len(local) - 1)}@{domain}"


def issue_token(user, created_by=None):
    """Invalidate older unused tokens and create a fresh one. Returns (raw_token, token_row)."""
    AccountSetupToken.objects.filter(user=user, used_at__isnull=True).delete()
    raw = secrets.token_urlsafe(32)                        # 256 bits of randomness
    row = AccountSetupToken.objects.create(
        user=user, token_hash=_hash(raw), created_by=created_by,
        expires_at=timezone.now() + timedelta(hours=ttl_hours()),
        last_sent_at=timezone.now(), email_status=AccountSetupToken.EmailStatus.PENDING)
    return raw, row


def find_valid_token(raw):
    """Return (token_row, error). Generic errors: never reveal whether a token ever existed."""
    if not raw or not isinstance(raw, str) or len(raw) > 200:
        return None, 'This setup link is invalid or has expired.'
    row = (AccountSetupToken.objects.select_related('user__profile')
           .filter(token_hash=_hash(raw.strip())).first())
    if row is None or row.used_at is not None or row.expires_at <= timezone.now():
        return None, 'This setup link is invalid, has already been used, or has expired. Ask your administrator to resend it.'
    user = row.user
    if not user.is_active or user.profile.approval_status != ApprovalStatus.APPROVED:
        return None, 'This account is not active. Contact your administrator.'
    return row, ''


def _bodies(user, link):
    name = (user.get_full_name() or user.first_name or user.username).strip()
    app = settings.APP_NAME
    text = (
        f'Hello {name},\n\n'
        f'Your account has been activated by the administrator.\n\n'
        f'You can now complete your account setup by opening the secure link below and creating your password:\n\n'
        f'{link}\n\n'
        f'For your security, this link expires after {ttl_text()} and can only be used once.\n\n'
        f'If you did not request this account, please contact the administrator.\n\n'
        f'Regards,\n{app} Team\n')
    html = (
        '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1f2937">'
        f'<h2 style="color:#1f3b57;margin-bottom:4px">{escape(app)}</h2>'
        f'<p>Hello {escape(name)},</p>'
        '<p>Your account has been activated by the administrator.</p>'
        '<p>You can now complete your account setup by clicking the secure link below and creating your password.</p>'
        f'<p style="margin:24px 0"><a href="{escape(link)}" style="background:#2563eb;color:#ffffff;text-decoration:none;'
        'padding:12px 22px;border-radius:8px;font-weight:bold;display:inline-block">Complete Account Setup</a></p>'
        f'<p style="font-size:13px;color:#4b5563">For your security, this link expires after {escape(ttl_text())} '
        'and can only be used once.</p>'
        '<p style="font-size:13px;color:#4b5563">If you did not request this account, please contact the administrator.</p>'
        f'<p>Regards,<br>{escape(app)} Team</p></div>')
    return text, html


def send_setup_email(user, raw_token):
    """Send the setup mail to the user's REGISTERED address. Returns (ok, error_text). Never logs the link/token."""
    if not user.email:
        return False, 'The account has no email address.'
    link = build_setup_link(raw_token)
    text, html = _bodies(user, link)
    backend = getattr(settings, 'EMAIL_BACKEND', '')
    try:
        kwargs = {}
        if not any(k in backend for k in ('console', 'file', 'locmem', 'dummy')):
            kwargs['connection'] = get_connection(timeout=getattr(settings, 'EMAIL_TIMEOUT', 10))
        msg = EmailMultiAlternatives(f'Your Account Has Been Activated — {settings.APP_NAME}', text,
                                     settings.DEFAULT_FROM_EMAIL, [user.email], **kwargs)
        msg.attach_alternative(html, 'text/html')
        msg.send(fail_silently=False)
        logger.info('Account-setup email sent to user id=%s via %s', user.pk, backend)
        return True, ''
    except Exception as exc:                                         # noqa: BLE001 — report, never crash the admin action
        logger.warning('Account-setup email for user id=%s failed via %s (%s:%s): %s', user.pk, backend,
                       getattr(settings, 'EMAIL_HOST', ''), getattr(settings, 'EMAIL_PORT', ''), exc)
        return False, str(exc) or exc.__class__.__name__


class CooldownError(Exception):
    def __init__(self, seconds):
        super().__init__(f'A setup email was sent moments ago. Try again in {seconds} second(s).')
        self.seconds = seconds


def send_setup_for(user, created_by):
    """Issue a fresh token and e-mail it. Serialised per user so double-clicks cannot send twice.

    Returns {'emailed': bool, 'error': str, 'expires_at': dt}. Raises CooldownError when an e-mail was sent
    (or is being sent) within SETUP_EMAIL_COOLDOWN_SECONDS. A previously FAILED attempt can be retried at once.
    """
    from .models import UserProfile
    cooldown = int(getattr(settings, 'SETUP_EMAIL_COOLDOWN_SECONDS', 60))
    with transaction.atomic():
        UserProfile.objects.select_for_update().get(user=user)         # row lock = per-user mutex
        last = AccountSetupToken.objects.filter(user=user, used_at__isnull=True).order_by('-created_at').first()
        if last and last.email_status != AccountSetupToken.EmailStatus.FAILED and last.last_sent_at:
            wait = cooldown - int((timezone.now() - last.last_sent_at).total_seconds())
            if wait > 0:
                raise CooldownError(wait)
        raw, row = issue_token(user, created_by)
    ok, err = send_setup_email(user, raw)
    row.email_status = AccountSetupToken.EmailStatus.SENT if ok else AccountSetupToken.EmailStatus.FAILED
    row.send_error = '' if ok else err[:300]
    row.send_count += 1 if ok else 0
    row.last_sent_at = timezone.now() if ok else row.last_sent_at
    row.save(update_fields=['email_status', 'send_error', 'send_count', 'last_sent_at'])
    return {'emailed': ok, 'error': err, 'expires_at': row.expires_at}


def setup_state(user):
    """Compact status for the admin UI."""
    prof = getattr(user, 'profile', None)
    if prof is None or prof.approval_status != ApprovalStatus.APPROVED:
        return {'state': 'not_applicable'}
    if user.has_usable_password():
        return {'state': 'complete'}
    row = user.setup_tokens.order_by('-created_at').first()
    if row is None:
        return {'state': 'no_setup_email', 'email_status': None}
    base = {'email_status': row.email_status, 'sent_at': row.last_sent_at, 'send_count': row.send_count,
            'expires_at': row.expires_at, 'error': row.send_error}
    if row.used_at is None and row.expires_at <= timezone.now():
        return {**base, 'state': 'expired'}
    if row.email_status == AccountSetupToken.EmailStatus.FAILED:
        return {**base, 'state': 'email_failed'}
    return {**base, 'state': 'awaiting_setup'}
