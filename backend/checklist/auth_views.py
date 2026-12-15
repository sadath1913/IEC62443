"""
checklist/auth_views.py

Authentication & user-lifecycle API for ICAT.

Endpoints
    GET  /api/captcha/                       new CAPTCHA challenge
    POST /api/login/                         username + password + CAPTCHA
    POST /api/logout/
    GET  /api/me/
    POST /api/register/                      self-registration (needs admin approval)
    POST /api/password/change/               change own password (also first-login flow)
    POST /api/password/forgot/               request a reset token
    POST /api/password/reset/                complete a reset with the token
    GET  /api/registrations/                 admin: pending registrations
    POST /api/registrations/<id>/approve/    admin: approve → issues default password
    POST /api/registrations/<id>/reject/     admin: reject
    GET  /api/auth-logs/                     admin: authentication log (search/filter/sort)
"""

from datetime import timedelta
import hashlib
import logging
import math
import secrets
import threading

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.models import User
from django.core.mail import get_connection, send_mail
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from django.db import transaction

from core.authentication import enforce_login_csrf

from . import ratelimit
from .models import AccountSetupToken, ApprovalStatus, AuthEvent, PasswordResetToken, Role, UserProfile
from .permissions import IsAdmin
from .security import (
    client_ip,
    generate_default_password,
    burn_password_hash,
    is_locked,
    kill_user_sessions,
    lock_remaining_minutes,
    lock_remaining_seconds,
    log_auth_event,
    new_captcha,
    password_reused,
    record_password,
    register_failure,
    reset_failures,
    validate_password_policy,
    validate_username,
    verify_captcha,
    username_taken,
    MAX_FAILED_ATTEMPTS,
)
from .serializers import AuthEventSerializer, PendingUserSerializer, UserSerializer

logger = logging.getLogger(__name__)

RESET_TOKEN_TTL_MINUTES = 30


def _profile(user):
    profile, _ = UserProfile.objects.get_or_create(user=user)
    return profile


def _err(message, code=status.HTTP_400_BAD_REQUEST, **extra):
    payload = {'detail': message}
    payload.update(extra)
    return Response(payload, status=code)


# ─────────────────────────────────────────────────────────────────────────────
#  CAPTCHA
# ─────────────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def captcha_view(request):
    try:
        challenge_token, image = new_captcha()
    except Exception as exc:                                    # noqa: BLE001
        # Surface a readable reason (e.g. database not migrated / unreachable)
        # instead of an opaque 500 that the login page shows as "unavailable".
        return _err(
            f'Could not generate a CAPTCHA: {exc}.',
            code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    response = Response({'captcha_id': challenge_token, 'image': image})
    response['Cache-Control'] = 'no-store'
    return response


# ─────────────────────────────────────────────────────────────────────────────
#  Login / logout / me
# ─────────────────────────────────────────────────────────────────────────────

# Every way a sign-in can fail (unknown user, wrong password, pending / rejected / disabled / locked account)
# gets THIS message and the same status, so a caller cannot tell which usernames exist or what state they are in.
GENERIC_LOGIN_ERROR = 'Invalid username or password.'


def _throttled(seconds, *, what='failed sign-in attempts'):
    """429 response with a Retry-After header. The text is identical for every identifier."""
    minutes = max(1, math.ceil(int(seconds) / 60))
    response = _err(f'Too many {what}. Please wait {minutes} minute(s) and try again.',
                    status.HTTP_429_TOO_MANY_REQUESTS)
    response['Retry-After'] = str(int(seconds))
    return response


def _find_account(identifier):
    """Account for a typed user name or (unique) e-mail address, or None."""
    account = User.objects.filter(username__iexact=identifier).first()
    if account is None and '@' in identifier:
        by_email = list(User.objects.filter(email__iexact=identifier)[:2])
        if len(by_email) == 1:
            account = by_email[0]
    return account


def _sha256(text):
    return hashlib.sha256(str(text or '').encode('utf-8')).hexdigest()


@api_view(['POST'])
@permission_classes([AllowAny])
@parser_classes([JSONParser])          # no form-encoded / multipart logins (those are what cross-site forms send)
def login_view(request):
    from .sysconfig import get_lockout_minutes
    enforce_login_csrf(request)        # cookie + X-CSRFToken header (+ Origin in production) — see core/authentication.py

    ip = client_ip(request)
    ip_key = ratelimit.key('login:ip', ip)
    ip_threshold, ip_window = ratelimit.rate('AUTH_RATE_LOGIN_PER_IP', (20, 600))
    retry = ratelimit.blocked_for(ip_key)
    if retry:
        return _throttled(retry)

    username = (request.data.get('username') or '').strip()
    # Strip stray leading/trailing whitespace — a very common source of
    # "my password doesn't work" when a credential is copy-pasted from
    # chat/email and picks up a trailing newline or space.
    password = (request.data.get('password') or '').strip()

    captcha_error = verify_captcha(request.data.get('captcha_id'), request.data.get('captcha'))
    if captcha_error:
        ratelimit.hit(ip_key, threshold=ip_threshold, window=ip_window)
        log_auth_event(request, AuthEvent.Event.LOGIN_FAILED, username=username, detail='CAPTCHA failed')
        return _err(captcha_error, captcha_failed=True)

    if not username or not password:
        return _err('Enter your username or email address and your password.')

    lock_seconds = get_lockout_minutes() * 60
    user_key = ratelimit.key('login:user', username)
    existing = _find_account(username)
    profile = _profile(existing) if existing else None

    # ── Is this identifier currently blocked? Unknown names are tracked exactly like real accounts, so the
    #    "too many attempts" answer appears for both after the same number of failures.
    retry = ratelimit.blocked_for(user_key)
    if not retry and profile and is_locked(profile):
        retry = lock_remaining_seconds(profile)
    if retry:
        burn_password_hash(password)
        ratelimit.hit(ip_key, threshold=ip_threshold, window=ip_window)
        log_auth_event(request, AuthEvent.Event.LOGIN_FAILED, user=existing, username=username,
                       detail='Attempt while locked / rate-limited')
        return _throttled(retry)

    can_authenticate = bool(existing and existing.is_active
                            and profile.approval_status == ApprovalStatus.APPROVED)
    user = None
    if can_authenticate:
        user = authenticate(request, username=existing.username, password=password)
    else:
        burn_password_hash(password)          # same cost as a real check → no timing oracle

    if user is None:
        # Server-side detail for administrators (never sent to the caller).
        if existing is None:
            reason = 'Unknown user'
        elif profile.approval_status == ApprovalStatus.PENDING:
            reason = 'Attempt on a pending registration'
        elif profile.approval_status == ApprovalStatus.REJECTED:
            reason = 'Attempt on a rejected registration'
        elif not existing.is_active:
            reason = 'Disabled account'
        else:
            profile = register_failure(profile)
            reason = f'Bad password ({profile.failed_attempts} consecutive)'
            if is_locked(profile):
                log_auth_event(request, AuthEvent.Event.LOCKOUT, user=existing, username=username,
                               detail=f'Locked after {profile.failed_attempts} failed attempts')
        log_auth_event(request, AuthEvent.Event.LOGIN_FAILED, user=existing, username=username, detail=reason)

        blocked = max(
            ratelimit.hit(user_key, threshold=MAX_FAILED_ATTEMPTS, window=lock_seconds, block=lock_seconds),
            ratelimit.hit(ip_key, threshold=ip_threshold, window=ip_window),
            lock_remaining_seconds(profile) if profile else 0,
        )
        if blocked:
            return _throttled(blocked)
        return _err(GENERIC_LOGIN_ERROR)

    profile = _profile(user)
    # Optional second factor (TOTP). Password was correct; now require the code.
    if profile.mfa_enabled:
        from .mfa import check_code
        otp = (request.data.get('otp') or '').strip()
        if not otp:
            return Response({'detail': 'Enter the 6-digit code from your authenticator app.',
                             'mfa_required': True}, status=status.HTTP_401_UNAUTHORIZED)
        if not check_code(profile, otp):
            profile = register_failure(profile)
            log_auth_event(request, AuthEvent.Event.LOGIN_FAILED, user=user, username=username,
                           detail='Invalid two-factor code')
            ratelimit.hit(ip_key, threshold=ip_threshold, window=ip_window)
            if is_locked(profile):
                return _throttled(lock_remaining_seconds(profile))
            return Response({'detail': 'Invalid authentication code.', 'mfa_required': True},
                            status=status.HTTP_401_UNAUTHORIZED)
    reset_failures(profile)
    ratelimit.clear(user_key)
    login(request, user)
    request.session['auth_started_at'] = timezone.now().isoformat()
    # Single active session per user — signing in elsewhere signs out every
    # other device/browser for this account.
    kill_user_sessions(user, keep_session_key=request.session.session_key)
    log_auth_event(request, AuthEvent.Event.LOGIN_SUCCESS, user=user)
    return Response(UserSerializer(user).data)


@api_view(['POST'])
def logout_view(request):
    user = request.user
    log_auth_event(request, AuthEvent.Event.LOGOUT, user=user)
    logout(request)
    if user and user.is_authenticated:
        kill_user_sessions(user)
    return Response({'detail': 'Logged out.'})


@api_view(['GET'])
def me_view(request):
    return Response(UserSerializer(request.user).data)


# ─────────────────────────────────────────────────────────────────────────────
#  Self-registration
# ─────────────────────────────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([AllowAny])
def register_view(request):
    data = request.data
    threshold, window = ratelimit.rate('AUTH_RATE_REGISTER_PER_IP', (10, 3600))
    retry = ratelimit.hit(ratelimit.key('register:ip', client_ip(request)), threshold=threshold, window=window)
    if retry:
        return _throttled(retry, what='registration requests')
    captcha_error = verify_captcha(data.get('captcha_id'), data.get('captcha'))
    if captcha_error:
        return _err(captcha_error, captcha_failed=True)

    username, error = validate_username(data.get('username'))
    if error:
        return _err(error)
    if username_taken(username):
        return _err('That username is already taken.')

    email = (data.get('email') or '').strip()
    if not email or '@' not in email:
        return _err('A valid email address is required.')
    if User.objects.filter(email__iexact=email).exists():
        return _err('An account with that email address already exists.')

    first_name = (data.get('first_name') or '').strip()
    if not first_name:
        return _err('First name is required.')

    user = User(
        username=username,
        email=email,
        first_name=first_name[:150],
        last_name=(data.get('last_name') or '').strip()[:150],
        is_active=False,                      # cannot sign in until approved
    )
    user.set_unusable_password()
    user.save()

    profile = _profile(user)
    profile.role            = Role.AUDITOR    # requested role; admin can change on approval
    profile.employee_id     = (data.get('employee_id') or '').strip()[:60]
    profile.approval_status = ApprovalStatus.PENDING
    profile.save()

    log_auth_event(request, AuthEvent.Event.REGISTER, user=user, username=username,
                   detail='Self-registration submitted')
    return Response(
        {'detail': 'Registration submitted. An administrator must approve your account '
                   'before you can sign in.'},
        status=status.HTTP_201_CREATED,
    )


# ─────────────────────────────────────────────────────────────────────────────
#  Password change / reset
# ─────────────────────────────────────────────────────────────────────────────

def _apply_new_password(request, user, new_password, *, event_detail):
    profile = _profile(user)
    errors = validate_password_policy(
        new_password,
        username=user.username, email=user.email,
        employee_id=profile.employee_id,
        first_name=user.first_name, last_name=user.last_name,
    )
    if errors:
        return _err(errors[0], errors=errors)
    if password_reused(user, new_password):
        return _err('You cannot reuse any of your last 10 passwords.')

    record_password(user)                      # archive the *old* hash
    user.set_password(new_password)
    user.save(update_fields=['password'])

    profile.must_change_password = False
    profile.password_changed_at  = timezone.now()
    profile.save(update_fields=['must_change_password', 'password_changed_at'])

    log_auth_event(request, AuthEvent.Event.PASSWORD_CHANGE, user=user, detail=event_detail)
    return None


def _send_reset_email(*, to_email, username, reset_code, reset_link):
    """Send the password-reset mail with a bounded SMTP timeout.

    The reset code is delivered as a separate code the user types in —
    it is never embedded in the link URL (avoids leaking the bearer
    token via browser history, referers, or server access logs).

    Returns (emailed: bool, error: str). Console/file backends count as
    "sent" for local development — Django renders the message instead of
    contacting a relay. Any relay failure is logged with the backend/host
    so an operator can diagnose it from `docker compose logs api`.
    """
    subject = 'ICAT password reset'
    body = (
        f'Hello {username},\n\n'
        f'Open the page below, then enter your reset code to set a new '
        f'password for your ICAT account.\n'
        f'The code expires in {RESET_TOKEN_TTL_MINUTES} minutes and can only be used once.\n\n'
        f'Page: {reset_link}\n'
        f'Code: {reset_code}\n\n'
        f'If you did not request this, contact your administrator.'
    )
    backend = getattr(settings, 'EMAIL_BACKEND', '')
    if 'console' in backend or 'file' in backend or 'locmem' in backend:
        send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [to_email],
                  fail_silently=False)
        logger.info('Password-reset mail rendered via %s to %s', backend, to_email)
        return True, ''
    try:
        connection = get_connection(timeout=getattr(settings, 'EMAIL_TIMEOUT', 10))
        send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [to_email],
                  fail_silently=False, connection=connection)
        logger.info('Password-reset email sent to %s via %s:%s (TLS=%s SSL=%s)',
                    to_email, settings.EMAIL_HOST, settings.EMAIL_PORT,
                    settings.EMAIL_USE_TLS, getattr(settings, 'EMAIL_USE_SSL', False))
        return True, ''
    except Exception as exc:                                    # noqa: BLE001
        # Include backend + host: "connection refused on localhost:25" almost
        # always means SMTP was never configured in backend/.env.
        logger.warning('Password-reset email to %s via %s (%s:%s) failed: %s',
                       to_email, backend, settings.EMAIL_HOST,
                       settings.EMAIL_PORT, exc)
        return False, str(exc)


def _send_password_changed_email(*, to_email, username, context, request=None):
    """Send a password-change confirmation. Fail-open: never raise.

    The new password itself is never included — this is only a
    "your password was changed" notice so account takeover is visible.
    Returns (sent: bool, error: str), mirroring _send_reset_email.
    """
    if not (to_email or '').strip():
        return False, 'no email address'
    subject = 'ICAT password changed'
    when = timezone.now().strftime('%Y-%m-%d %H:%M UTC')
    ip = ''
    try:
        ip = client_ip(request) if request is not None else ''
    except Exception:  # noqa: BLE001
        ip = ''
    body = (
        f'Hello {username},\n\n'
        f'Your ICAT password was {context} on {when}'
        f'{f" from {ip}" if ip else ""}.\n\n'
        f'If this was you, no further action is needed. '
        f'If you did not make this change, contact your administrator immediately.'
    )
    backend = getattr(settings, 'EMAIL_BACKEND', '')
    try:
        if 'console' in backend or 'file' in backend or 'locmem' in backend:
            send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [to_email],
                      fail_silently=False)
            logger.info('Password-change mail rendered via %s to %s', backend, to_email)
            return True, ''
        connection = get_connection(timeout=getattr(settings, 'EMAIL_TIMEOUT', 10))
        send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [to_email],
                  fail_silently=False, connection=connection)
        logger.info('Password-change email sent to %s (%s)', to_email, context)
        return True, ''
    except Exception as exc:  # noqa: BLE001
        logger.warning('Password-change email to %s failed: %s', to_email, exc)
        return False, str(exc)


def _notify_password_changed(user, *, context, request=None):
    """Best-effort wrapper: mail failure must never break the password change."""
    try:
        if user and getattr(user, 'email', ''):
            _send_password_changed_email(
                to_email=user.email, username=user.username,
                context=context, request=request)
    except Exception:  # noqa: BLE001
        pass


@api_view(['POST'])
def change_password_view(request):
    user = request.user
    current = (request.data.get('current_password') or '').strip()
    new_password = (request.data.get('new_password') or '').strip()

    if not user.check_password(current):
        return _err('Your current password is incorrect.')
    if current == new_password:
        return _err('The new password must be different from the current one.')

    failure = _apply_new_password(request, user, new_password, event_detail='Changed by user')
    if failure:
        return failure

    # set_password() changes the hash the session was created with. Without
    # this call Django treats the very next request (e.g. the frontend's
    # immediate GET /api/me/ refresh) as anonymous, so a successful password
    # change looked like a dead session right afterwards.
    update_session_auth_hash(request, user)

    # Password change invalidates every other session, keeping this one alive.
    current_key = request.session.session_key
    kill_user_sessions(user, keep_session_key=current_key)
    _notify_password_changed(user, context='changed by you', request=request)
    return Response({'detail': 'Password updated. Other active sessions were signed out.'})


def _deliver_reset_email(**kwargs):
    """Send the reset mail without ever raising. Failures are logged for the operator only."""
    try:
        emailed, error = _send_reset_email(**kwargs)
        if not emailed:
            logger.warning('Password-reset e-mail to %s could not be delivered: %s', kwargs.get('to_email'), error[:200])
    except Exception:                                           # noqa: BLE001
        logger.exception('Password-reset e-mail to %s failed', kwargs.get('to_email'))


@api_view(['POST'])
@permission_classes([AllowAny])
def forgot_password_view(request):
    """Request a password-reset code.

    The reset code is delivered ONLY to the e-mail address registered on the account. The HTTP response is the
    same for every address — registered or not, mail delivered or not — and never contains the code, the
    delivery result or any mail-server error text. (Earlier versions returned the code in the response when
    DEBUG was on, which let anyone who knew an e-mail address take over that account.)
    """
    ip_threshold, ip_window = ratelimit.rate('AUTH_RATE_FORGOT_PER_IP', (10, 900))
    retry = ratelimit.hit(ratelimit.key('forgot:ip', client_ip(request)), threshold=ip_threshold, window=ip_window)
    if retry:
        return _throttled(retry, what='password-reset requests')

    captcha_error = verify_captcha(request.data.get('captcha_id'), request.data.get('captcha'))
    if captcha_error:
        return _err(captcha_error, captcha_failed=True)

    identifier = (request.data.get('email') or request.data.get('identifier') or '').strip()
    generic = {'detail': 'If that email address is registered, a password reset code has been sent to it. '
                         'Contact your administrator if you do not receive it.'}
    if not identifier or '@' not in identifier:
        return _err('Enter a valid email address.')

    mail_threshold, mail_window = ratelimit.rate('AUTH_RATE_FORGOT_PER_MAIL', (5, 3600))
    retry = ratelimit.hit(ratelimit.key('forgot:mail', identifier), threshold=mail_threshold, window=mail_window)
    if retry:
        return _throttled(retry, what='password-reset requests')

    user = User.objects.filter(email__iexact=identifier, is_active=True).first()
    if user is not None and _profile(user).approval_status == ApprovalStatus.APPROVED:
        PasswordResetToken.objects.filter(user=user, used_at__isnull=True).delete()
        raw_code = secrets.token_urlsafe(32)
        PasswordResetToken.objects.create(user=user, token_hash=_sha256(raw_code))
        log_auth_event(request, AuthEvent.Event.PASSWORD_RESET, user=user, detail='Reset token issued')
        # The link carries no token — the code travels only inside the e-mail body, never in a URL, and is
        # never logged (server logs are often shipped to aggregators with broad read access).
        reset_link = f'{settings.FRONTEND_URL.rstrip("/")}/login?mode=reset'
        logger.info('Password-reset code issued for %s', user.username)
        mail_args = dict(to_email=user.email, username=user.username, reset_code=raw_code, reset_link=reset_link)
        if getattr(settings, 'AUTH_EMAIL_ASYNC', True):
            # Sending can take seconds (SMTP). Do it off-request so response time does not reveal whether the
            # address is registered.
            threading.Thread(target=_deliver_reset_email, kwargs=mail_args, daemon=True).start()
        else:
            _deliver_reset_email(**mail_args)
    return Response(generic)


@api_view(['POST'])
@permission_classes([AllowAny])
def reset_password_view(request):
    threshold, window = ratelimit.rate('AUTH_RATE_RESET_PER_IP', (10, 900))
    retry = ratelimit.hit(ratelimit.key('reset:ip', client_ip(request)), threshold=threshold, window=window)
    if retry:
        return _throttled(retry, what='reset attempts')

    raw_code = str(request.data.get('token') or '').strip()
    new_password = (request.data.get('new_password') or '').strip()
    try:
        if not raw_code:
            raise PasswordResetToken.DoesNotExist
        token = PasswordResetToken.objects.select_related('user').get(
            token_hash=_sha256(raw_code), used_at__isnull=True)
    except PasswordResetToken.DoesNotExist:
        return _err('This reset code is invalid or has already been used.')

    if token.created_at < timezone.now() - timedelta(minutes=RESET_TOKEN_TTL_MINUTES):
        token.delete()
        return _err('This reset code has expired. Please request a new one.')

    user = token.user
    failure = _apply_new_password(request, user, new_password, event_detail='Reset via token')
    if failure:
        return failure

    token.used_at = timezone.now()
    token.save(update_fields=['used_at'])
    reset_failures(_profile(user))
    kill_user_sessions(user)
    _notify_password_changed(user, context='reset via email link', request=request)
    return Response({'detail': 'Password reset. You can now sign in with your new password.'})


# ─────────────────────────────────────────────────────────────────────────────
#  Admin: registration approvals
# ─────────────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([IsAdmin])
def registrations_view(request):
    qs = User.objects.select_related('profile').filter(
        profile__approval_status=ApprovalStatus.PENDING
    ).order_by('-date_joined')
    search = (request.query_params.get('search') or '').strip()
    if search:
        qs = qs.filter(Q(username__icontains=search) | Q(email__icontains=search) |
                       Q(first_name__icontains=search) | Q(last_name__icontains=search))
    return Response(PendingUserSerializer(qs, many=True).data)


def activate_pending_user(request, user, role=None, *, via='approval'):
    """Approve a pending/rejected registration and e-mail the secure setup link.

    The account is activated in one transaction (status, role, audit trail). The e-mail is sent AFTER the commit:
    if delivery fails the account stays consistently "approved, awaiting setup" and the admin can resend.
    Returns (payload_dict, error_response_or_None).
    """
    from . import account_setup
    with transaction.atomic():
        user = User.objects.select_for_update(of=('self',)).select_related('profile').get(pk=user.pk)
        profile = _profile(user)
        if profile.approval_status == ApprovalStatus.APPROVED:
            return None, _err('This account is already approved. If the user has not finished setup, use '
                              '"Resend setup email".', status.HTTP_409_CONFLICT, already_approved=True)
        role = role or profile.role or Role.AUDITOR
        if role not in dict(Role.choices):
            return None, _err('Invalid role.')
        if not user.email:
            return None, _err('This account has no email address, so a setup link cannot be sent.')
        if user.has_usable_password():
            user.set_unusable_password()          # the user chooses their own password through the secure link
        user.is_active = True
        user.save()
        profile.role = role
        profile.approval_status = ApprovalStatus.APPROVED
        profile.approved_by = request.user
        profile.approved_at = timezone.now()
        profile.must_change_password = False
        profile.rejection_reason = ''
        profile.save()
        log_auth_event(request, AuthEvent.Event.APPROVED, user=user,
                       detail=f'Approved ({via}) by {request.user.username} as {role}')

    try:
        result = account_setup.send_setup_for(user, created_by=request.user)
    except account_setup.CooldownError as exc:        # cannot normally happen on first activation
        result = {'emailed': False, 'error': str(exc), 'expires_at': None}
    log_auth_event(request, AuthEvent.Event.SETUP_EMAIL, user=user,
                   detail=('Setup email sent' if result['emailed'] else f'Setup email FAILED: {result["error"][:150]}'))
    return {
        'username': user.username, 'role': role,
        'emailed': result['emailed'], 'email_error': result['error'],
        'email': account_setup.mask_email(user.email),
        'expires_at': result['expires_at'],
        'link_warnings': account_setup.link_warnings(),
        'detail': (f'{user.username} activated. A setup link was emailed to {account_setup.mask_email(user.email)}.'
                   if result['emailed'] else
                   f'{user.username} was activated, but the setup email could NOT be sent '
                   f'({result["error"][:160] or "unknown error"}). Fix the email settings and use "Resend setup email".'),
    }, None


@api_view(['POST'])
@permission_classes([IsAdmin])
def approve_registration_view(request, user_id):
    try:
        user = User.objects.select_related('profile').get(pk=user_id)
    except User.DoesNotExist:
        return _err('User not found.', status.HTTP_404_NOT_FOUND)
    payload, error = activate_pending_user(request, user, request.data.get('role'))
    return error or Response(payload)


@api_view(['POST'])
@permission_classes([IsAdmin])
def resend_setup_email_view(request, user_id):
    """Safely (re)send the account-setup email: new single-use link, old ones invalidated, rate-limited."""
    from . import account_setup
    try:
        user = User.objects.select_related('profile').get(pk=user_id)
    except User.DoesNotExist:
        return _err('User not found.', status.HTTP_404_NOT_FOUND)
    profile = _profile(user)
    if profile.approval_status != ApprovalStatus.APPROVED or not user.is_active:
        return _err('Only approved, active accounts can receive a setup email.')
    if user.has_usable_password():
        return _err('This user has already set a password. Use "Forgot password" if they are locked out.')
    try:
        result = account_setup.send_setup_for(user, created_by=request.user)
    except account_setup.CooldownError as exc:
        return _err(str(exc), status.HTTP_429_TOO_MANY_REQUESTS, retry_after=exc.seconds)
    log_auth_event(request, AuthEvent.Event.SETUP_EMAIL, user=user,
                   detail=('Setup email re-sent' if result['emailed'] else f'Setup email FAILED: {result["error"][:150]}'))
    return Response({
        'emailed': result['emailed'], 'email_error': result['error'], 'email': account_setup.mask_email(user.email),
        'expires_at': result['expires_at'], 'link_warnings': account_setup.link_warnings(),
        'detail': (f'Setup email sent to {account_setup.mask_email(user.email)}.' if result['emailed']
                   else f'The email could not be sent ({result["error"][:160]}). Check the email settings and try again.'),
    }, status=200 if result['emailed'] else 502)


def _setup_rate_limited(request):
    """Brute-force guard for the unauthenticated setup endpoints: 20 requests / 10 min / IP."""
    from django.core.cache import cache
    from .security import client_ip
    key = f'setup-rl:{client_ip(request)}'
    n = cache.get(key, 0) + 1
    cache.set(key, n, 600)
    return n > 20


@api_view(['POST'])
@permission_classes([AllowAny])
def setup_account_check_view(request):
    """Validate a setup link before showing the password form (no side effects)."""
    from . import account_setup
    if _setup_rate_limited(request):
        return _err('Too many attempts. Please wait a few minutes.', status.HTTP_429_TOO_MANY_REQUESTS)
    row, error = account_setup.find_valid_token(request.data.get('token'))
    if error:
        return _err(error)
    u = row.user
    return Response({'valid': True, 'first_name': u.first_name, 'username': u.username,
                     'email': account_setup.mask_email(u.email), 'expires_at': row.expires_at})


@api_view(['POST'])
@permission_classes([AllowAny])
def setup_account_complete_view(request):
    """Let an admin-activated user choose their first password with the single-use link."""
    from . import account_setup
    if _setup_rate_limited(request):
        return _err('Too many attempts. Please wait a few minutes.', status.HTTP_429_TOO_MANY_REQUESTS)
    new_password = (request.data.get('new_password') or '').strip()
    confirm = request.data.get('confirm_password')
    if confirm is not None and str(confirm).strip() != new_password:
        return _err('The two passwords do not match.')
    row, error = account_setup.find_valid_token(request.data.get('token'))
    if error:
        return _err(error)
    user = row.user
    with transaction.atomic():
        # Claim the token atomically: only one request can ever win (single use, race-safe).
        claimed = AccountSetupToken.objects.filter(pk=row.pk, used_at__isnull=True).update(used_at=timezone.now())
        if not claimed:
            return _err('This setup link has already been used.')
        failure = _apply_new_password(request, user, new_password, event_detail='Account setup (first password)')
        if failure:
            transaction.set_rollback(True)          # a rejected password must not burn the link
            return failure
    reset_failures(_profile(user))
    log_auth_event(request, AuthEvent.Event.SETUP_COMPLETE, user=user, detail='Password chosen via setup link')
    return Response({'detail': 'Your password has been set. You can now sign in with your username or email address '
                               'and your new password.', 'username': user.username})


@api_view(['POST'])
@permission_classes([IsAdmin])
def reject_registration_view(request, user_id):
    try:
        user = User.objects.select_related('profile').get(pk=user_id)
    except User.DoesNotExist:
        return _err('User not found.', status.HTTP_404_NOT_FOUND)

    profile = _profile(user)
    profile.approval_status  = ApprovalStatus.REJECTED
    profile.rejection_reason = (request.data.get('reason') or '')[:300]
    profile.save()
    user.is_active = False
    user.save(update_fields=['is_active'])
    kill_user_sessions(user)

    log_auth_event(request, AuthEvent.Event.REJECTED, user=user,
                   detail=f'Rejected by {request.user.username}')
    return Response({'detail': f'{user.username} rejected.'})


# ─────────────────────────────────────────────────────────────────────────────
#  Admin: authentication log
# ─────────────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([IsAdmin])
def auth_logs_view(request):
    qs = AuthEvent.objects.select_related('user').all()

    search = (request.query_params.get('search') or '').strip()
    if search:
        qs = qs.filter(Q(username__icontains=search) | Q(ip_address__icontains=search) |
                       Q(detail__icontains=search) | Q(user_agent__icontains=search))

    event = (request.query_params.get('event') or '').strip()
    if event:
        qs = qs.filter(event=event)

    days = request.query_params.get('days')
    if days:
        try:
            qs = qs.filter(created_at__gte=timezone.now() - timedelta(days=int(days)))
        except ValueError:
            pass

    ordering = request.query_params.get('ordering') or '-created_at'
    if ordering.lstrip('-') in ('created_at', 'username', 'event', 'ip_address'):
        qs = qs.order_by(ordering)

    try:
        limit = min(int(request.query_params.get('limit', 300)), 2000)
    except ValueError:
        limit = 300

    return Response({
        'count': qs.count(),
        'results': AuthEventSerializer(qs[:limit], many=True).data,
        'events': [{'value': v, 'label': l} for v, l in AuthEvent.Event.choices],
    })


# ── Two-factor authentication (TOTP) management ──────────────────────────────

@api_view(['GET'])
def mfa_status_view(request):
    prof = _profile(request.user)
    return Response({'enabled': prof.mfa_enabled,
                     'pending': bool(prof.mfa_secret) and not prof.mfa_enabled})


@api_view(['POST'])
def mfa_enroll_view(request):
    """Start enrolment: returns a new secret + otpauth:// URI (not active until confirmed)."""
    from .mfa import new_secret, provisioning_uri, store_secret
    prof = _profile(request.user)
    if prof.mfa_enabled:
        return _err('Two-factor authentication is already enabled. Disable it first to re-enrol.')
    secret = new_secret()
    store_secret(prof, secret)
    prof.mfa_last_step = 0
    prof.save(update_fields=['mfa_secret', 'mfa_last_step'])
    return Response({'secret': secret, 'otpauth_uri': provisioning_uri(secret, request.user.username)})


@api_view(['POST'])
def mfa_confirm_view(request):
    from .mfa import check_code
    prof = _profile(request.user)
    if prof.mfa_enabled or not prof.mfa_secret:
        return _err('No enrolment in progress.')
    if not check_code(prof, request.data.get('code')):
        return _err('That code is not valid. Check your device clock and try again.')
    prof.mfa_enabled = True
    prof.save(update_fields=['mfa_enabled'])
    from .activity import log_activity
    log_activity(request.user, 'auth.mfa', object_type='user', object_id=request.user.pk,
                 prev_value='disabled', new_value='enabled',
                 description=f'Two-factor authentication enabled for {request.user.username}')
    return Response({'enabled': True})


@api_view(['POST'])
def mfa_disable_view(request):
    """Disable 2FA — needs the account password AND a current code."""
    from .mfa import check_code
    prof = _profile(request.user)
    if not prof.mfa_enabled:
        return _err('Two-factor authentication is not enabled.')
    if not request.user.check_password(request.data.get('password') or ''):
        return _err('Password is incorrect.')
    if not check_code(prof, request.data.get('code')):
        return _err('That code is not valid.')
    prof.mfa_enabled, prof.mfa_secret, prof.mfa_last_step = False, '', 0
    prof.save(update_fields=['mfa_enabled', 'mfa_secret', 'mfa_last_step'])
    from .activity import log_activity
    log_activity(request.user, 'auth.mfa', object_type='user', object_id=request.user.pk,
                 prev_value='enabled', new_value='disabled',
                 description=f'Two-factor authentication disabled for {request.user.username}')
    return Response({'enabled': False})
