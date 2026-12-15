"""
core/middleware.py

Session lifetime + first-login password gate.

  • ConfigurableIdleTimeoutMiddleware applies the Admin-set idle timeout
    (default 30 min, sliding because SESSION_SAVE_EVERY_REQUEST is on). This middleware adds the absolute cap:
    a session is force-expired MAX_SESSION_HOURS after sign-in regardless of
    activity.
  • A user flagged must_change_password can only reach the auth endpoints
    until they set a new password.
"""

from datetime import timedelta

from django.contrib.auth import logout
from django.http import JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime

MAX_SESSION_HOURS = 12          # absolute session lifetime (requirement: 8–12h)

# Paths a user with must_change_password may still call.
PASSWORD_GATE_ALLOWLIST = (
    '/api/csrf/',
    '/api/captcha/',
    '/api/login/',
    '/api/logout/',
    '/api/me/',
    '/api/password/change/',
    '/api/password/forgot/',
    '/api/password/reset/',
)


class AbsoluteSessionLifetimeMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, 'user', None)
        if user is not None and user.is_authenticated:
            started_raw = request.session.get('auth_started_at')
            started = parse_datetime(started_raw) if started_raw else None
            if started is None:
                request.session['auth_started_at'] = timezone.now().isoformat()
            elif timezone.now() - started > timedelta(hours=MAX_SESSION_HOURS):
                logout(request)
                return JsonResponse(
                    {'detail': 'Session expired. Please sign in again.', 'session_expired': True},
                    status=401,
                )
        return self.get_response(request)


class ConfigurableIdleTimeoutMiddleware:
    """Sliding idle timeout driven by the Admin-configurable setting
    (SystemSettings.idle_timeout_minutes, default 30). Every authenticated
    request pushes the session expiry out by that many minutes, so active use
    resets the timer; an idle session simply expires server-side."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, 'user', None)
        if user is not None and user.is_authenticated and request.path.startswith('/api/'):
            try:
                from checklist.sysconfig import get_idle_timeout_minutes
                request.session.set_expiry(get_idle_timeout_minutes() * 60)
            except Exception:                           # never break a request over this
                pass
        return self.get_response(request)


class ForcePasswordChangeMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, 'user', None)
        path = request.path
        if (user is not None and user.is_authenticated
                and path.startswith('/api/')
                and not path.startswith(PASSWORD_GATE_ALLOWLIST)):
            profile = getattr(user, 'profile', None)
            if profile is not None and not profile.must_change_password:
                if self._password_expired(user, profile):
                    profile.must_change_password = True
                    profile.save(update_fields=['must_change_password'])
            if profile is not None and profile.must_change_password:
                return JsonResponse(
                    {'detail': 'You must change your password before using the system.',
                     'must_change_password': True},
                    status=403,
                )
        return self.get_response(request)

    @staticmethod
    def _password_expired(user, profile):
        from checklist.models import PasswordPolicy
        policy = PasswordPolicy.current()
        if not policy.expiry_days:
            return False
        changed_at = profile.password_changed_at or user.date_joined
        if changed_at is None:
            return False
        return timezone.now() - changed_at > timedelta(days=policy.expiry_days)



class SecureCookiesOnHttpsMiddleware:
    """Mark every cookie issued over HTTPS as ``Secure``.

    SESSION_COOKIE_SECURE / CSRF_COOKIE_SECURE only switch on with SECURE_SSL=1 or DEV_HTTPS=1. If the site is
    nevertheless reached over HTTPS (TLS terminated by a proxy, a forgotten setting, a LAN-IP dev server) the
    session cookie used to be issued without the Secure flag and could later be sent over plain HTTP. Forcing the
    flag whenever the request itself arrived over TLS closes that gap regardless of configuration. Plain-HTTP
    requests are untouched (a Secure cookie would simply never be stored there).

    Must be listed BEFORE SessionMiddleware so that it sees the cookies that middleware sets.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        proto = request.META.get('HTTP_X_FORWARDED_PROTO', '').split(',')[0].strip()
        if request.is_secure() or proto == 'https':
            for morsel in response.cookies.values():
                morsel['secure'] = True
        return response
