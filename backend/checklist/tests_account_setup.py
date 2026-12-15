"""Admin activation → secure setup-link e-mail → user chooses password (no password is ever e-mailed)."""
import datetime
import re
import smtplib
from .tests_support import spa_client
from unittest import mock

from django.contrib.auth.models import User
from django.core import mail
from django.core.mail.backends.base import BaseEmailBackend
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from .models import AccountSetupToken, ApprovalStatus, AuditActivity, AuthEvent
from .tests_governance import mkuser

STRONG = 'Zq7!mK2#vP9@xLw'
BASE = 'https://192.168.1.20:3000'


class FailingEmailBackend(BaseEmailBackend):
    def send_messages(self, email_messages):
        raise smtplib.SMTPAuthenticationError(535, b'5.7.8 bad credentials')


def pending_user(username='newuser', email='new.user@example.com'):
    u = User(username=username, email=email, first_name='Nina', last_name='Newuser', is_active=False)
    u.set_unusable_password()
    u.save()
    u.profile.role = 'auditor'
    u.profile.approval_status = ApprovalStatus.PENDING
    u.profile.save()
    return u


def raw_token_from(message):
    m = re.search(r'/setup-account#token=([A-Za-z0-9_\-]+)', message.body)
    assert m, 'no setup link in the email'
    return m.group(1)


@override_settings(APP_BASE_URL=BASE, FRONTEND_URL=BASE)
class ActivationFlowTests(APITestCase):
    def setUp(self):
        from django.core.cache import cache
        cache.clear()                      # the setup endpoints are rate limited per IP
        self.admin = mkuser('adm', 'admin')
        self.aud = mkuser('aud', 'auditor')
        self.user = pending_user()
        self.client.force_authenticate(self.admin)

    def _approve(self, **extra):
        return self.client.post(f'/api/registrations/{self.user.pk}/approve/', extra, format='json')

    # ── registration stays pending; nobody but an admin can activate ───────────────────────────
    def test_registration_is_pending_and_cannot_sign_in(self):
        anon = APIClient()
        with mock.patch('checklist.auth_views.verify_captcha', return_value=None):
            r = anon.post('/api/register/', {'username': 'selfreg', 'email': 'self@example.com', 'first_name': 'Sam'}, format='json')
            self.assertEqual(r.status_code, 201, r.content)
            u = User.objects.get(username='selfreg')
            self.assertEqual(u.profile.approval_status, ApprovalStatus.PENDING)
            self.assertFalse(u.is_active)
            for ident in ('selfreg', 'self@example.com'):
                for pw in (STRONG, '', 'anything'):
                    r = anon.post('/api/login/', {'username': ident, 'password': pw or 'x'}, format='json')
                    self.assertIn(r.status_code, (400, 403), (ident, pw))
                    self.assertNotIn('sessionid', r.cookies)

    def test_only_admin_can_activate(self):
        for who in (None, self.aud):
            c = APIClient()
            if who:
                c.force_authenticate(who)
            r = c.post(f'/api/registrations/{self.user.pk}/approve/', {}, format='json')
            self.assertIn(r.status_code, (401, 403))
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_active)
        self.assertEqual(len(mail.outbox), 0)

    # ── activation sends a secure, single-use link to the registered address ───────────────────
    def test_activation_emails_registered_address_with_https_link_and_no_password(self):
        r = self._approve(role='viewer')
        self.assertEqual(r.status_code, 200, r.content)
        d = r.json()
        self.assertTrue(d['emailed'])
        self.assertNotIn('default_password', d)
        self.assertEqual(d['link_warnings'], [])
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)
        self.assertEqual(self.user.profile.role, 'viewer')
        self.assertFalse(self.user.has_usable_password())          # no password exists until the user sets one
        self.assertEqual(len(mail.outbox), 1)
        m = mail.outbox[0]
        self.assertEqual(m.to, ['new.user@example.com'])
        self.assertIn('Your Account Has Been Activated', m.subject)
        self.assertIn('Hello Nina Newuser', m.body)
        self.assertIn(f'{BASE}/setup-account#token=', m.body)
        self.assertIn('expires after 2 day(s) and can only be used once', m.body)
        self.assertNotIn('?token=', m.body)                         # token lives in the URL fragment, not the query
        html = m.alternatives[0][0]
        self.assertIn('Complete Account Setup', html)
        raw = raw_token_from(m)
        self.assertFalse(AccountSetupToken.objects.filter(token_hash=raw).exists())     # only a hash is stored
        self.assertEqual(AccountSetupToken.objects.get().email_status, 'sent')
        self.assertTrue(AuthEvent.objects.filter(event='setup_email', user=self.user).exists())
        self.assertTrue(AuditActivity.objects.filter(event='auth.registration').exists())

    @override_settings(APP_BASE_URL='http://localhost:3000')
    def test_warns_when_link_would_point_to_localhost_or_http(self):
        w = ' '.join(self._approve().json()['link_warnings'])
        self.assertIn('localhost', w)
        self.assertIn('https', w)

    def test_second_activation_click_is_rejected_without_a_second_email(self):
        self.assertEqual(self._approve().status_code, 200)
        self.assertEqual(self._approve().status_code, 409)
        self.assertEqual(len(mail.outbox), 1)

    # ── choosing a password ─────────────────────────────────────────────────────────────────────
    def test_user_sets_password_once_and_signs_in_with_email(self):
        self._approve()
        raw = raw_token_from(mail.outbox[0])
        anon = APIClient()
        chk = anon.post('/api/auth/setup-account/check/', {'token': raw}, format='json')
        self.assertEqual(chk.status_code, 200)
        self.assertEqual(chk.json()['email'], 'n*******@example.com')
        weak = anon.post('/api/auth/setup-account/', {'token': raw, 'new_password': 'short'}, format='json')
        self.assertEqual(weak.status_code, 400)                                       # policy enforced…
        self.assertEqual(anon.post('/api/auth/setup-account/check/', {'token': raw}, format='json').status_code, 200)  # …link not burned
        mism = anon.post('/api/auth/setup-account/', {'token': raw, 'new_password': STRONG, 'confirm_password': STRONG + 'x'}, format='json')
        self.assertEqual(mism.status_code, 400)
        ok = anon.post('/api/auth/setup-account/', {'token': raw, 'new_password': STRONG, 'confirm_password': STRONG}, format='json')
        self.assertEqual(ok.status_code, 200, ok.content)
        self.user.refresh_from_db()
        self.assertTrue(self.user.has_usable_password())
        self.assertTrue(self.user.check_password(STRONG))
        self.assertFalse(self.user.profile.must_change_password)
        # reused token is rejected
        again = anon.post('/api/auth/setup-account/', {'token': raw, 'new_password': STRONG + '2'}, format='json')
        self.assertEqual(again.status_code, 400)
        self.assertEqual(anon.post('/api/auth/setup-account/check/', {'token': raw}, format='json').status_code, 400)
        # can sign in with e-mail address AND username
        with mock.patch('checklist.auth_views.verify_captcha', return_value=None):
            for ident in ('new.user@example.com', 'NEW.USER@example.com', 'newuser'):
                c = spa_client()
                r = c.post('/api/login/', {'username': ident, 'password': STRONG}, format='json')
                self.assertEqual(r.status_code, 200, (ident, r.content))
            r = spa_client().post('/api/login/', {'username': 'new.user@example.com', 'password': 'wrong'}, format='json')
            self.assertIn(r.status_code, (400, 401))

    def test_expired_and_unknown_tokens_rejected(self):
        self._approve()
        raw = raw_token_from(mail.outbox[0])
        AccountSetupToken.objects.update(expires_at=timezone.now() - datetime.timedelta(seconds=1))
        anon = APIClient()
        for tok in (raw, 'x' * 43, '', None):
            r = anon.post('/api/auth/setup-account/', {'token': tok, 'new_password': STRONG}, format='json')
            self.assertEqual(r.status_code, 400, tok)
        self.user.refresh_from_db()
        self.assertFalse(self.user.has_usable_password())

    def test_token_for_disabled_account_is_rejected(self):
        self._approve()
        raw = raw_token_from(mail.outbox[0])
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        r = APIClient().post('/api/auth/setup-account/', {'token': raw, 'new_password': STRONG}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_no_secret_in_logs(self):
        with self.assertLogs('checklist.account_setup', level='INFO') as cm:
            self._approve()
        raw = raw_token_from(mail.outbox[0])
        self.assertNotIn(raw, '\n'.join(cm.output))
        self.assertFalse(AuthEvent.objects.filter(detail__contains=raw).exists())

    # ── delivery failure + safe resend ──────────────────────────────────────────────────────────
    def test_email_failure_is_reported_and_resend_works_once(self):
        with override_settings(EMAIL_BACKEND='checklist.tests_account_setup.FailingEmailBackend'):
            r = self._approve()
        self.assertEqual(r.status_code, 200)
        d = r.json()
        self.assertFalse(d['emailed'])
        self.assertIn('bad credentials', d['email_error'])
        self.assertIn('could NOT be sent', d['detail'])
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)                                  # state is consistent: approved, awaiting setup
        self.assertEqual(self.user.profile.approval_status, ApprovalStatus.APPROVED)
        self.assertEqual(AccountSetupToken.objects.get().email_status, 'failed')
        listing = [u for u in self.client.get('/api/users/').json() if u['id'] == self.user.pk][0]
        self.assertEqual(listing['setup']['state'], 'email_failed')
        # retry (allowed immediately after a failure), then a double click is blocked
        r1 = self.client.post(f'/api/users/{self.user.pk}/resend-setup/')
        self.assertEqual(r1.status_code, 200, r1.content)
        self.assertEqual(len(mail.outbox), 1)
        r2 = self.client.post(f'/api/users/{self.user.pk}/resend-setup/')
        self.assertEqual(r2.status_code, 429)
        self.assertGreater(r2.json()['retry_after'], 0)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(AccountSetupToken.objects.filter(used_at__isnull=True).count(), 1)   # older links invalidated
        listing = [u for u in self.client.get('/api/users/').json() if u['id'] == self.user.pk][0]
        self.assertEqual(listing['setup']['state'], 'awaiting_setup')

    def test_resend_invalidates_previous_link(self):
        self._approve()
        old = raw_token_from(mail.outbox[0])
        AccountSetupToken.objects.update(last_sent_at=timezone.now() - datetime.timedelta(minutes=5))
        self.assertEqual(self.client.post(f'/api/users/{self.user.pk}/resend-setup/').status_code, 200)
        self.assertEqual(len(mail.outbox), 2)
        new = raw_token_from(mail.outbox[1])
        self.assertNotEqual(old, new)
        anon = APIClient()
        self.assertEqual(anon.post('/api/auth/setup-account/check/', {'token': old}, format='json').status_code, 400)
        self.assertEqual(anon.post('/api/auth/setup-account/check/', {'token': new}, format='json').status_code, 200)

    def test_resend_permissions_and_eligibility(self):
        c = APIClient()
        c.force_authenticate(self.aud)
        self.assertEqual(c.post(f'/api/users/{self.user.pk}/resend-setup/').status_code, 403)
        self.assertEqual(self.client.post(f'/api/users/{self.user.pk}/resend-setup/').status_code, 400)   # still pending
        done = mkuser('done', 'viewer')
        self.assertEqual(self.client.post(f'/api/users/{done.pk}/resend-setup/').status_code, 400)        # has a password

    def test_activation_via_user_management_patch_uses_the_same_secure_flow(self):
        r = self.client.patch(f'/api/users/{self.user.pk}/', {'is_active': True}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(r.json()['emailed'])
        self.assertNotIn('default_password', r.json())
        self.assertEqual(len(mail.outbox), 1)
        self.user.refresh_from_db()
        self.assertEqual(self.user.profile.approval_status, ApprovalStatus.APPROVED)
        self.assertFalse(self.user.has_usable_password())

    def test_setup_endpoint_is_rate_limited(self):
        anon = APIClient()
        codes = [anon.post('/api/auth/setup-account/check/', {'token': f'bad{i}'}, format='json').status_code for i in range(25)]
        self.assertEqual(codes[-1], 429)
