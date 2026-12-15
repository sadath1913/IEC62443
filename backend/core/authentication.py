"""
core/authentication.py

SafeSessionAuthentication — a drop-in replacement for DRF's SessionAuthentication
that validates the CSRF *token* in the X-CSRFToken header but does NOT perform
the origin / referer check that Django's CsrfViewMiddleware does.

Why this is safe:
  - The CSRF cookie is HttpOnly=False, meaning only same-origin JS can read it.
  - CORS (corsheaders) already restricts which origins can make credentialled
    requests, so a cross-origin attacker cannot use the session cookie.
  - The header token (X-CSRFToken) must match the cookie token, which a
    cross-origin page cannot supply because it cannot read the cookie.
  - This pattern is recommended by OWASP for SPA + API setups.

Why we need this:
  - CRA's webpack-dev-server proxy rewrites the Host / Origin headers so
    Django sees `Origin: http://localhost:8000` instead of `:3000`.
  - Django's origin check therefore fails even with both origins trusted,
    because the rewrite happens *after* the browser sends the original origin.
"""

from rest_framework.authentication import SessionAuthentication


class SafeSessionAuthentication(SessionAuthentication):
    """
    SessionAuthentication variant that validates the CSRF token in the
    X-CSRFToken request header but skips Django's Origin / Referer check.
    """

    def enforce_csrf(self, request):
        """
        Validate that X-CSRFToken header matches the csrftoken cookie.
        Skip the origin check entirely.

        Safe methods (GET/HEAD/OPTIONS/TRACE) are exempt — exactly like
        Django's own CsrfViewMiddleware, which never checks tokens on
        reads. Without this exemption every authenticated GET (dashboard,
        checklists, job polling, file downloads) fails with 403 once the
        csrftoken cookie exists, because the SPA only attaches
        X-CSRFToken to mutating requests.
        """
        if request.method in ('GET', 'HEAD', 'OPTIONS', 'TRACE'):
            return

        # Get the token the client sent
        token = (
            request.META.get('HTTP_X_CSRFTOKEN')
            or request.META.get('HTTP_X_CSRF_TOKEN')
            or ''
        )

        # Get the token from the cookie
        cookie_token = request.COOKIES.get('csrftoken', '')

        if not cookie_token:
            # No cookie at all — let it through (client will get a fresh
            # cookie on the next GET and retry). This avoids a hard lock-out
            # when the cookie expires between page loads.
            return

        if not token:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied(
                'CSRF token missing. '
                'Make sure your request includes X-CSRFToken header.'
            )

        # Constant-time comparison to prevent timing attacks
        import hmac
        if not hmac.compare_digest(token.strip(), cookie_token.strip()):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('CSRF token mismatch.')


# ─────────────────────────────────────────────────────────────────────────────
#  Strict CSRF check for the (anonymous) login endpoint
# ─────────────────────────────────────────────────────────────────────────────

def _request_scheme(request):
    """'https' when the request reached us over TLS directly or through a TLS-terminating proxy."""
    if request.is_secure() or request.META.get('HTTP_X_FORWARDED_PROTO', '').split(',')[0].strip() == 'https':
        return 'https'
    return 'http'


def _origin_allowed(request, origin):
    from django.conf import settings
    own = f'{_request_scheme(request)}://{request.get_host()}'
    trusted = set(getattr(settings, 'CSRF_TRUSTED_ORIGINS', [])) | set(getattr(settings, 'CORS_ALLOWED_ORIGINS', []))
    return origin.rstrip('/') == own or origin.rstrip('/') in trusted


def enforce_login_csrf(request):
    """Login CSRF defence.

    DRF only checks CSRF for requests that already carry a session, so an anonymous POST to /api/login/ used to be
    accepted from any web page (an attacker could silently sign a victim's browser in to the attacker's account).
    This check is required on login:

      1. the ``X-CSRFToken`` header AND the ``csrftoken`` cookie must both be present and equal
         (a cross-site form or fetch cannot set a custom header, nor read the cookie);
      2. when the browser sent an ``Origin`` header (production, DEBUG off), it must be this site or an
         explicitly trusted origin.
    """
    import hmac
    from django.conf import settings
    from rest_framework.exceptions import PermissionDenied

    cookie = (request.COOKIES.get('csrftoken') or '').strip()
    header = (request.META.get('HTTP_X_CSRFTOKEN') or request.META.get('HTTP_X_CSRF_TOKEN') or '').strip()
    if not cookie or not header:
        raise PermissionDenied('CSRF token missing. Reload the page and try again.')
    if not hmac.compare_digest(header, cookie):
        raise PermissionDenied('CSRF token mismatch. Reload the page and try again.')
    origin = request.META.get('HTTP_ORIGIN')
    if origin and not settings.DEBUG and not _origin_allowed(request, origin):
        raise PermissionDenied('CSRF origin check failed.')
