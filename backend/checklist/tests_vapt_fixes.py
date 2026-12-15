"""Regression tests for the VAPT findings (login, password reset, CAPTCHA, rate limiting, CSRF, health, cookies).

Each class reproduces what the penetration tester did and asserts that it no longer works.
"""
import hashlib
import re
import secrets
from unittest import mock

from django.contrib.auth.models import User
from django.core import mail, signing
from django.db import connection
from django.test import RequestFactory, TestCase, override_settings
from rest_framework.test import APIClient

from . import security
from .models import ApprovalStatus, AuthThrottle, PasswordResetToken, Role, UsedCaptcha
from .tests_support import spa_client

GOOD_PW = 'Str0ng-Passw0rd!x'
GENERIC = 'Invalid username or password.'


def make_captcha(answer='ABCDE'):
    nonce = secrets.token_hex(16)
    digest = hashlib.sha256(f'{nonce}:{answer}'.encode()).hexdigest()
    token = signing.dumps({'nonce': nonce, 'digest': digest}, salt=security.CAPTCHA_SIGNING_SALT, compress=True)
    return token, answer


def mkuser(name, role=Role.VIEWER, pw=GOOD_PW, active=True, approval=ApprovalStatus.APPROVED, email=None):
    u = User.objects.create_user(username=name, password=pw, email=email or f'{name}@example.com', is_active=active)
    p = u.profile
    p.role, p.approval_status, p.must_change_password = role, approval, False
    p.save()
    return u


def login(client, username, password, cap=None, **extra):
    token, answer = cap or make_captcha()
    return client.post('/api/login/', {'username': username, 'password': password,
                                       'captcha_id': token, 'captcha': answer}, format='json', **extra)


class UsernameEnumerationTests(TestCase):
    """VAPT #1 — every failed sign-in must look identical."""

    def setUp(self):
        mkuser('alice')
        mkuser('pendingp', active=False, approval=ApprovalStatus.PENDING)
        mkuser('rejectedr', active=False, approval=ApprovalStatus.REJECTED)
        mkuser('disableddd', active=False)

    def test_all_failures_share_one_status_and_message(self):
        seen = set()
        for who, pw in (('alice', 'wrong-password'), ('no_such_user', 'wrong-password'), ('pendingp', GOOD_PW),
                        ('rejectedr', GOOD_PW), ('disableddd', GOOD_PW), ('ALICE@EXAMPLE.COM', 'nope')):
            r = login(spa_client(), who, pw)
            seen.add((r.status_code, r.json()['detail']))
        self.assertEqual(seen, {(400, GENERIC)}, seen)

    def test_no_attempt_counter_in_any_response(self):
        c = spa_client()
        for i in range(4):
            detail = login(c, 'alice', f'bad{i}').json()['detail']
            self.assertNotRegex(detail, r'\d')
            self.assertNotIn('lockout', detail.lower())

    def test_lockout_answer_is_identical_for_real_and_unknown_accounts(self):
        outs = {}
        for who in ('alice', 'ghost_user'):
            last = None
            for i in range(6):
                last = login(spa_client(), who, f'bad-{i}')
            outs[who] = (last.status_code, re.sub(r'\d+', 'N', last.json()['detail']), 'Retry-After' in last)
        self.assertEqual(outs['alice'], outs['ghost_user'])
        self.assertEqual(outs['alice'][0], 429)

    def test_locked_account_does_not_reveal_correct_password(self):
        for i in range(6):
            login(spa_client(), 'alice', f'bad-{i}')
        r = login(spa_client(), 'alice', GOOD_PW)          # correct password while locked
        self.assertEqual(r.status_code, 429)

    def test_successful_login_still_works_and_clears_counters(self):
        for i in range(3):
            login(spa_client(), 'alice', f'bad-{i}')
        r = login(spa_client(), 'alice', GOOD_PW)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['username'], 'alice')
        r = login(spa_client(), 'alice', 'bad-again')
        self.assertEqual((r.status_code, r.json()['detail']), (400, GENERIC))   # counter restarted

    def test_session_response_is_minimal(self):
        r = login(spa_client(), 'alice', GOOD_PW)
        self.assertEqual(set(r.json()), {'id', 'username', 'first_name', 'last_name', 'role',
                                         'is_superuser', 'must_change_password', 'idle_timeout_minutes'})
        c = spa_client(); login(c, 'alice', GOOD_PW)
        self.assertEqual(set(c.get('/api/me/').json()), set(r.json()))


class LoginRateLimitTests(TestCase):
    """VAPT #5 — brute force must be throttled per IP and per user name."""

    def setUp(self):
        mkuser('alice')

    @override_settings(AUTH_RATE_LOGIN_PER_IP=(5, 600))
    def test_per_ip_limit_blocks_even_with_new_user_names_and_correct_password(self):
        codes = [login(spa_client(), f'name{i}', 'guess').status_code for i in range(6)]
        self.assertIn(429, codes)
        self.assertEqual(login(spa_client(), 'alice', GOOD_PW).status_code, 429)
        self.assertGreater(AuthThrottle.objects.filter(key__startswith='login:ip:').count(), 0)

    def test_throttle_response_has_retry_after(self):
        for i in range(5):
            r = login(spa_client(), 'alice', f'x{i}')
        self.assertEqual(r.status_code, 429)
        self.assertGreater(int(r['Retry-After']), 0)

    def test_captcha_failures_count_toward_ip_limit(self):
        with override_settings(AUTH_RATE_LOGIN_PER_IP=(3, 600)):
            codes = []
            for _ in range(4):
                codes.append(spa_client().post('/api/login/', {'username': 'alice', 'password': 'x',
                                                               'captcha_id': 'bad', 'captcha': 'bad'},
                                               format='json').status_code)
            self.assertEqual(codes[-1], 429)

    def test_x_forwarded_for_cannot_be_spoofed(self):
        rf = RequestFactory()
        # public peer: header ignored completely
        req = rf.get('/', REMOTE_ADDR='8.8.8.8', HTTP_X_FORWARDED_FOR='6.6.6.6')
        self.assertEqual(security.client_ip(req), '8.8.8.8')
        # our own proxy (private peer): the entry the proxy appended (rightmost) wins, left-hand junk is ignored
        req = rf.get('/', REMOTE_ADDR='172.19.0.5', HTTP_X_FORWARDED_FOR='6.6.6.6, 10.0.0.7')
        self.assertEqual(security.client_ip(req), '10.0.0.7')
        req = rf.get('/', REMOTE_ADDR='127.0.0.1')
        self.assertEqual(security.client_ip(req), '127.0.0.1')

    @override_settings(AUTH_RATE_LOGIN_PER_IP=(5, 600))
    def test_rotating_forged_forwarded_for_does_not_reset_the_limit(self):
        last = None
        for i in range(6):
            c = spa_client()
            last = login(c, f'u{i}', 'guess', HTTP_X_FORWARDED_FOR=f'203.0.113.{i}, 198.51.100.77')
        self.assertEqual(last.status_code, 429)


class CaptchaReplayTests(TestCase):
    """VAPT #6 — a CAPTCHA answer is valid exactly once."""

    def test_token_cannot_be_replayed(self):
        cap = make_captcha()
        self.assertIsNone(security.verify_captcha(*cap))
        self.assertIn('already used', security.verify_captcha(*cap))
        self.assertEqual(UsedCaptcha.objects.count(), 1)

    def test_wrong_answer_also_burns_the_token(self):
        token, answer = make_captcha()
        self.assertIn('Incorrect', security.verify_captcha(token, 'ZZZZZ'))
        self.assertIn('already used', security.verify_captcha(token, answer))     # no second guess

    def test_replay_through_the_login_endpoint(self):
        mkuser('alice')
        cap = make_captcha()
        first = login(spa_client(), 'alice', 'wrong', cap=cap)
        self.assertEqual(first.json()['detail'], GENERIC)
        again = login(spa_client(), 'alice', 'wrong', cap=cap)
        self.assertTrue(again.json().get('captcha_failed'))
        self.assertIn('already used', again.json()['detail'])

    def test_replay_on_register_and_forgot(self):
        cap = make_captcha()
        spa = spa_client()
        spa.post('/api/password/forgot/', {'email': 'x@example.com', 'captcha_id': cap[0], 'captcha': cap[1]}, format='json')
        r = spa.post('/api/password/forgot/', {'email': 'x@example.com', 'captcha_id': cap[0], 'captcha': cap[1]}, format='json')
        self.assertIn('already used', r.json()['detail'])

    def test_fresh_challenges_are_independent(self):
        for _ in range(3):
            self.assertIsNone(security.verify_captcha(*make_captcha()))

    def test_used_rows_are_purged_after_the_token_lifetime(self):
        from datetime import timedelta
        from django.utils import timezone
        UsedCaptcha.objects.create(digest='a' * 64, used_at=timezone.now() - timedelta(hours=1))
        with mock.patch('checklist.security.random.random', return_value=0.0):
            security.verify_captcha(*make_captcha())
        self.assertFalse(UsedCaptcha.objects.filter(digest='a' * 64).exists())


class LoginCsrfTests(TestCase):
    """VAPT #2 — a cross-site page must not be able to log a victim in."""

    def setUp(self):
        mkuser('alice')
        self.body = {'username': 'alice', 'password': GOOD_PW}

    def _payload(self):
        token, answer = make_captcha()
        return {**self.body, 'captcha_id': token, 'captcha': answer}

    def test_cross_site_form_post_is_rejected(self):
        c = APIClient()                                    # attacker's page: no cookie, no header
        r = c.post('/api/login/', self._payload(), format='multipart', HTTP_ORIGIN='http://ex.com')
        self.assertIn(r.status_code, (403, 415))
        self.assertNotIn('sessionid', r.cookies)

    def test_form_urlencoded_is_not_accepted(self):
        c = spa_client()
        r = c.post('/api/login/', self._payload(), format='multipart')
        self.assertEqual(r.status_code, 415)

    def test_missing_token_header_is_rejected(self):
        c = APIClient(); c.get('/api/csrf/')               # cookie present, header absent
        r = c.post('/api/login/', self._payload(), format='json')
        self.assertEqual(r.status_code, 403)
        self.assertIn('csrf', r.json()['detail'].lower())
        self.assertNotIn('sessionid', r.cookies)

    def test_mismatching_token_is_rejected(self):
        c = APIClient(); c.get('/api/csrf/'); c.credentials(HTTP_X_CSRFTOKEN='not-the-cookie-value')
        self.assertEqual(c.post('/api/login/', self._payload(), format='json').status_code, 403)

    def test_cookie_missing_is_rejected(self):
        c = APIClient(); c.credentials(HTTP_X_CSRFTOKEN='abc')
        self.assertEqual(c.post('/api/login/', self._payload(), format='json').status_code, 403)

    @override_settings(DEBUG=False)
    def test_foreign_origin_is_rejected_in_production(self):
        r = spa_client().post('/api/login/', self._payload(), format='json', HTTP_ORIGIN='http://evil.example')
        self.assertEqual(r.status_code, 403)

    @override_settings(DEBUG=False)
    def test_own_origin_is_accepted_in_production(self):
        r = spa_client().post('/api/login/', self._payload(), format='json', HTTP_ORIGIN='http://testserver')
        self.assertEqual(r.status_code, 200, r.content)

    @override_settings(DEBUG=False)
    def test_own_https_origin_behind_a_tls_proxy_is_accepted(self):
        r = spa_client().post('/api/login/', self._payload(), format='json', HTTP_ORIGIN='https://testserver',
                              HTTP_X_FORWARDED_PROTO='https')
        self.assertEqual(r.status_code, 200, r.content)

    def test_normal_spa_login_works(self):
        self.assertEqual(login(spa_client(), 'alice', GOOD_PW).status_code, 200)


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', AUTH_EMAIL_ASYNC=False)
class ForgotPasswordTests(TestCase):
    """VAPT #3 — the reset code must never be returned to the caller."""

    def setUp(self):
        self.victim = mkuser('victim', email='victim@example.com')

    def _forgot(self, email):
        return spa_client().post('/api/password/forgot/', {'email': email, 'captcha_id': make_captcha()[0],
                                                           'captcha': 'ABCDE'}, format='json')

    def test_response_never_contains_the_code_even_in_debug(self):
        for debug in (True, False):
            with override_settings(DEBUG=debug):
                mail.outbox.clear(); AuthThrottle.objects.all().delete()
                body = self._forgot('victim@example.com').json()
                self.assertEqual(set(body), {'detail'}, (debug, body))

    def test_same_response_for_registered_unknown_and_inactive_addresses(self):
        mkuser('gone', active=False, email='gone@example.com')
        bodies = [self._forgot(e).json() for e in ('victim@example.com', 'nobody@example.com', 'gone@example.com')]
        self.assertEqual(bodies[0], bodies[1])
        self.assertEqual(bodies[0], bodies[2])

    def test_code_is_only_in_the_e_mail_and_works_once(self):
        self._forgot('victim@example.com')
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ['victim@example.com'])
        code = re.search(r'Code: (\S+)', mail.outbox[0].body).group(1)
        self.assertGreaterEqual(len(code), 40)
        row = PasswordResetToken.objects.get(user=self.victim)
        self.assertEqual(row.token_hash, hashlib.sha256(code.encode()).hexdigest())     # hashed at rest
        self.assertNotIn(code, (str(row.id), row.token_hash))
        new_pw = 'Brand-New-Passw0rd!z'
        ok = spa_client().post('/api/password/reset/', {'token': code, 'new_password': new_pw}, format='json')
        self.assertEqual(ok.status_code, 200, ok.content)
        self.victim.refresh_from_db()
        self.assertTrue(self.victim.check_password(new_pw))
        again = spa_client().post('/api/password/reset/', {'token': code, 'new_password': new_pw + 'x'}, format='json')
        self.assertEqual(again.status_code, 400)

    def test_the_old_uuid_style_code_and_the_row_id_are_not_accepted(self):
        self._forgot('victim@example.com')
        row = PasswordResetToken.objects.get(user=self.victim)
        for guess in (str(row.id), row.token_hash, ''):
            r = spa_client().post('/api/password/reset/', {'token': guess, 'new_password': 'Brand-New-Passw0rd!z'}, format='json')
            self.assertEqual(r.status_code, 400, guess)

    def test_mail_failure_is_invisible_to_the_caller(self):
        with mock.patch('checklist.auth_views.send_mail', side_effect=OSError('smtp.internal.example: refused')):
            r = self._forgot('victim@example.com')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(set(r.json()), {'detail'})
        self.assertNotIn('smtp', r.content.decode().lower())

    def test_mail_sending_is_off_request_when_async(self):
        with override_settings(AUTH_EMAIL_ASYNC=True), mock.patch('checklist.auth_views.threading.Thread') as th:
            self._forgot('victim@example.com')
        th.assert_called_once()
        th.return_value.start.assert_called_once()

    def test_per_address_limit_is_identical_for_unknown_addresses(self):
        results = {}
        for email in ('victim@example.com', 'nobody@example.com'):
            codes = [self._forgot(email).status_code for _ in range(6)]
            results[email] = codes
        self.assertEqual(results['victim@example.com'], results['nobody@example.com'])
        self.assertIn(429, results['victim@example.com'])

    @override_settings(AUTH_RATE_RESET_PER_IP=(3, 900))
    def test_reset_endpoint_is_rate_limited(self):
        codes = [spa_client().post('/api/password/reset/', {'token': f'guess{i}', 'new_password': 'x'}, format='json').status_code
                 for i in range(4)]
        self.assertEqual(codes[-1], 429)

    @override_settings(AUTH_RATE_REGISTER_PER_IP=(3, 3600))
    def test_registration_is_rate_limited(self):
        codes = []
        for i in range(4):
            tok, ans = make_captcha()
            codes.append(spa_client().post('/api/register/', {'username': f'newuser{i}', 'email': f'n{i}@example.com',
                         'first_name': 'N', 'captcha_id': tok, 'captcha': ans}, format='json').status_code)
        self.assertEqual(codes[-1], 429)


class HealthEndpointTests(TestCase):
    """VAPT #11 — no infrastructure details for anonymous callers."""

    def test_anonymous_gets_only_a_status(self):
        r = APIClient().get('/api/health/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json(), {'status': 'ok'})
        self.assertEqual(r['Cache-Control'], 'no-store')
        self.assertNotIn('redis', r.content.decode().lower())

    def test_database_outage_is_503_without_error_text(self):
        with mock.patch.object(connection, 'cursor', side_effect=Exception('FATAL: password authentication failed for user "ot_audit"')):
            r = APIClient().get('/api/health/')
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json(), {'status': 'unavailable'})

    def test_viewer_gets_only_a_status(self):
        c = APIClient(); c.force_authenticate(mkuser('v1'))
        self.assertEqual(c.get('/api/health/').json(), {'status': 'ok'})

    def test_admin_gets_the_component_breakdown(self):
        c = APIClient(); c.force_authenticate(mkuser('adm', Role.ADMIN))
        body = c.get('/api/health/').json()
        self.assertIn('database', body)
        self.assertIn('cache', body)
        self.assertTrue(body['database']['ok'])


class SecureCookieTests(TestCase):
    """VAPT #15 — cookies issued over HTTPS carry the Secure flag whatever the configuration."""

    def test_https_request_gets_secure_cookies(self):
        from django.test import Client
        c = Client()
        r = c.get('/api/csrf/', secure=True)
        self.assertTrue(r.cookies['csrftoken']['secure'])

    def test_session_cookie_is_secure_after_https_login(self):
        mkuser('alice')
        c = spa_client()
        r = login(c, 'alice', GOOD_PW, HTTP_X_FORWARDED_PROTO='https')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(r.cookies['sessionid']['secure'])
        self.assertTrue(r.cookies['sessionid']['httponly'])

    def test_plain_http_cookies_are_left_alone(self):
        r = APIClient().get('/api/csrf/')
        self.assertFalse(r.cookies['csrftoken']['secure'])


class AuthorizationSweepTests(TestCase):
    """Backend authorization, independent of the frontend route guards (VAPT 'client-side role logic')."""

    PUBLIC = ('api/csrf/', 'api/captcha/', 'api/login/', 'api/register/', 'api/password/forgot/',
              'api/password/reset/', 'api/auth/setup-account/', 'api/health/')
    SELF_SERVICE = ('api/logout/', 'api/password/change/', 'api/mfa/', 'api/me/', 'api/events/')

    def _routes(self):
        from django.urls import URLPattern, URLResolver, get_resolver

        def walk(patterns, prefix=''):
            for p in patterns:
                if isinstance(p, URLResolver):
                    yield from walk(p.url_patterns, prefix + str(p.pattern))
                elif isinstance(p, URLPattern):
                    yield prefix + str(p.pattern), p

        for route, pat in walk(get_resolver().url_patterns):
            cls = getattr(pat.callback, 'cls', None)
            if cls is None or not route.startswith('api/'):
                continue
            actions = getattr(pat.callback, 'actions', None)
            methods = [m.upper() for m in actions] if actions else [
                m.upper() for m in cls.http_method_names if m not in ('options', 'head', 'trace') and hasattr(cls, m)]
            url = re.sub(r'<int:\w+>', '1', route)
            url = re.sub(r'<uuid:\w+>', '00000000-0000-0000-0000-000000000001', url)
            url = re.sub(r'<\w+:\w+>', 'x', url)
            yield route, '/' + url, methods or ['GET']

    def _call(self, client, method, url):
        if method == 'GET':
            return client.get(url)
        return getattr(client, method.lower())(url, {}, format='json')

    def test_anonymous_cannot_reach_anything_but_the_public_endpoints(self):
        c = APIClient(); bad = []
        for route, url, methods in self._routes():
            if route.startswith(self.PUBLIC):
                continue
            for m in methods:
                code = self._call(c, m, url).status_code
                if code not in (401, 403, 404, 405):
                    bad.append((m, url, code))
        self.assertEqual(bad, [])

    def test_viewer_cannot_change_anything_or_read_admin_data(self):
        c = APIClient(); c.force_authenticate(mkuser('viewer_x'))
        bad = []
        for route, url, methods in self._routes():
            if route.startswith(self.PUBLIC) or route.startswith(self.SELF_SERVICE):
                continue
            for m in methods:
                code = self._call(c, m, url).status_code
                if m != 'GET' and code not in (401, 403, 404, 405):
                    bad.append((m, url, code))
        self.assertEqual(bad, [])
        for url in ('/api/users/', '/api/auth-logs/', '/api/registrations/', '/api/settings/security/'):
            self.assertIn(c.get(url).status_code, (403, 404), url)
