"""Tests for the requirements baseline (Requirements.xlsx): NFR-08/10/12/13, BR-04/07/11,
UR-09, FR-15, NFR-02/15."""
import base64
import datetime
import io

from .tests_support import spa_client
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient, APITestCase

from . import crypto, mfa
from .models import (Asset, AuditActivity, BackupRun, Checklist, ChecklistFile, ChecklistTypeGroup, Company,
                     Finding, PasswordPolicy, QuestionTemplate)
from .security import validate_password_policy
from .tests_governance import mkbank, mkuser


class PasswordPolicyTests(TestCase):
    def test_min_12_chars_and_complexity(self):
        self.assertTrue(validate_password_policy('Abcdef1!xyz'))            # 11 chars
        self.assertFalse(validate_password_policy('Zq7!mK2#vP9@'))          # 12 chars, 4 classes
        self.assertTrue(validate_password_policy('alllowercaseletters'))    # complexity fails

    def test_default_expiry_is_90_days(self):
        self.assertEqual(PasswordPolicy.current().expiry_days, 90)


class CryptoTests(TestCase):
    def test_roundtrip_and_tamper_detection(self):
        blob = crypto.encrypt_bytes(b'secret evidence')
        self.assertTrue(crypto.is_encrypted(blob))
        self.assertNotIn(b'secret', blob)
        self.assertEqual(crypto.decrypt_bytes(blob), b'secret evidence')
        bad = blob[:-1] + bytes([blob[-1] ^ 1])
        with self.assertRaises(crypto.IntegrityError):
            crypto.decrypt_bytes(bad)

    def test_legacy_plaintext_passthrough(self):
        self.assertEqual(crypto.decrypt_bytes(b'plain'), b'plain')

    def test_explicit_key(self):
        from django.test import override_settings
        key = base64.b64encode(b'k' * 32).decode()
        with override_settings(EVIDENCE_ENCRYPTION_KEY=key):
            self.assertEqual(crypto.decrypt_bytes(crypto.encrypt_bytes(b'x')), b'x')
        with override_settings(EVIDENCE_ENCRYPTION_KEY=base64.b64encode(b'short').decode()):
            with self.assertRaises(ValueError):
                crypto.encrypt_bytes(b'x')


class TotpTests(TestCase):
    def test_rfc6238_vector(self):
        # RFC 6238 appendix B (SHA-1), secret "12345678901234567890", T=59 -> 94287082 (8 digits) => last 6 = 287082
        secret = base64.b32encode(b'12345678901234567890').decode().rstrip('=')
        self.assertEqual(mfa.totp(secret, at=59), '287082')

    def test_replay_rejected(self):
        secret = mfa.new_secret()
        code = mfa.totp(secret, at=1_000_000)
        step = mfa.verify(secret, code, 0, at=1_000_000)
        self.assertIsNotNone(step)
        self.assertIsNone(mfa.verify(secret, code, step, at=1_000_000))


class MfaLoginTests(APITestCase):
    def setUp(self):
        self.u = mkuser('mfauser', 'auditor')
        self.client.force_authenticate(self.u)

    def test_enrol_login_disable(self):
        r = self.client.post('/api/mfa/enroll/')
        secret = r.json()['secret']
        self.assertTrue(r.json()['otpauth_uri'].startswith('otpauth://totp/'))
        self.assertFalse(self.client.post('/api/mfa/confirm/', {'code': '000000'}, format='json').status_code == 200)
        code = mfa.totp(secret)
        self.assertEqual(self.client.post('/api/mfa/confirm/', {'code': code}, format='json').status_code, 200)
        self.u.profile.refresh_from_db()
        self.assertTrue(self.u.profile.mfa_enabled)
        self.assertNotIn(secret, self.u.profile.mfa_secret)            # stored encrypted
        self.assertTrue(AuditActivity.objects.filter(event='auth.mfa').exists())
        # password alone is no longer enough
        anon = APIClient()
        self.assertTrue(anon.post('/api/login/', {'username': 'mfauser', 'password': 'pass12345'}, format='json')
                        .status_code in (400, 401, 403))   # captcha may reject first; MFA path tested below

    def test_login_requires_otp(self):
        from .auth_views import login_view  # noqa: F401
        self.u.profile.mfa_enabled = True
        mfa.store_secret(self.u.profile, 'JBSWY3DPEHPK3PXP')
        self.u.profile.save()
        from django.test import RequestFactory, override_settings
        from rest_framework.test import force_authenticate  # noqa: F401
        from unittest import mock
        with mock.patch('checklist.auth_views.verify_captcha', return_value=None):
            c = spa_client()
            r = c.post('/api/login/', {'username': 'mfauser', 'password': 'pass12345'}, format='json')
            self.assertEqual(r.status_code, 401)
            self.assertTrue(r.json()['mfa_required'])
            r = c.post('/api/login/', {'username': 'mfauser', 'password': 'pass12345', 'otp': '123456'}, format='json')
            self.assertEqual(r.status_code, 401)
            r = c.post('/api/login/', {'username': 'mfauser', 'password': 'pass12345',
                                       'otp': mfa.totp('JBSWY3DPEHPK3PXP')}, format='json')
            self.assertEqual(r.status_code, 200, r.content)

    def test_admin_can_reset(self):
        admin = mkuser('adm', 'admin')
        self.u.profile.mfa_enabled = True
        self.u.profile.save()
        self.client.force_authenticate(admin)
        self.assertEqual(self.client.post(f'/api/users/{self.u.pk}/mfa/reset/').status_code, 200)
        self.u.profile.refresh_from_db()
        self.assertFalse(self.u.profile.mfa_enabled)


class EvidenceTests(APITestCase):
    def setUp(self):
        self.admin = mkuser('adm', 'admin')
        self.tg, self.st, self.ph, self.req, self.q = mkbank()
        co = Company.objects.create(name='Acme', created_by=self.admin)
        self.cl = Checklist.objects.create(title='A', client='Acme', company=co, author=self.admin,
                                           subtype_obj=self.st, responses={}, date=datetime.date.today())
        self.client.force_authenticate(self.admin)

    def _upload(self, **extra):
        f = SimpleUploadedFile('policy.txt', b'Access control policy v1', content_type='text/plain')
        r = self.client.post(f'/api/checklists/{self.cl.pk}/files/',
                             {'file': f, 'question_key': str(self.q.pk), 'title': 'Access policy',
                              'description': 'Signed copy', 'evidence_kind': 'procedure', **extra}, format='multipart')
        self.assertIn(r.status_code, (200, 201), r.content)
        return ChecklistFile.objects.get(pk=r.json()['id'])

    def test_encrypted_at_rest_hash_verified_on_download(self):
        obj = self._upload()
        self.assertEqual((obj.title, obj.description, obj.encrypted), ('Access policy', 'Signed copy', True))
        raw = obj.file.open('rb').read()
        self.assertTrue(raw.startswith(b'ICATENC1'))
        self.assertNotIn(b'Access control', raw)
        import hashlib
        self.assertEqual(obj.sha256, hashlib.sha256(b'Access control policy v1').hexdigest())
        r = self.client.get(f'/api/checklists/{self.cl.pk}/files/{obj.pk}/download/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(b''.join(r.streaming_content), b'Access control policy v1')
        obj.refresh_from_db()
        self.assertEqual(obj.integrity_status, 'ok')

    def test_tampered_file_is_flagged_and_blocked(self):
        obj = self._upload()
        path = obj.file.path
        data = bytearray(open(path, 'rb').read())
        data[-1] ^= 0xFF
        open(path, 'wb').write(bytes(data))
        r = self.client.get(f'/api/checklists/{self.cl.pk}/files/{obj.pk}/download/')
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.json()['integrity'], 'mismatch')
        obj.refresh_from_db()
        self.assertEqual(obj.integrity_status, 'mismatch')
        self.assertTrue(AuditActivity.objects.filter(event='evidence.integrity').exists())

    def test_hash_mismatch_with_valid_ciphertext_flagged(self):
        obj = self._upload()
        ChecklistFile.objects.filter(pk=obj.pk).update(sha256='0' * 64)
        r = self.client.get(f'/api/checklists/{self.cl.pk}/files/{obj.pk}/download/')
        self.assertEqual(r.status_code, 409)

    def test_edit_title_description(self):
        obj = self._upload()
        r = self.client.patch(f'/api/checklists/{self.cl.pk}/files/{obj.pk}/', {'title': 'New', 'description': 'D2'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        obj.refresh_from_db()
        self.assertEqual((obj.title, obj.description), ('New', 'D2'))


class StarterBankTests(TestCase):
    def test_6_1_standard_removed(self):
        self.assertFalse([t for t in ChecklistTypeGroup.objects.all() if t.part == '6-1'])


class ConsolidatedAndTrendTests(APITestCase):
    def setUp(self):
        self.aud = mkuser('aud', 'auditor')
        self.viewer = mkuser('vw', 'viewer')
        self.tg, self.st, self.ph, self.req, self.q = mkbank()
        self.c1 = Company.objects.create(name='Acme', site='Plant 1', created_by=self.aud)
        self.c2 = Company.objects.create(name='Beta', site='Plant 2', created_by=self.aud)
        qid = str(self.q.pk)
        for co, cyc, ans in ((self.c1, '2025', 'no'), (self.c1, '2026', 'yes'), (self.c2, '2026', 'yes')):
            Checklist.objects.create(title=f'{co.name} {cyc}', client=co.name, company=co, author=self.aud,
                                     subtype_obj=self.st, audit_cycle=cyc, site=co.site,
                                     date=datetime.date(int(cyc), 6, 1),
                                     responses={f'{qid}_compliance': ans})
        self.client.force_authenticate(self.aud)

    def test_consolidated_xlsx_and_pdf(self):
        import openpyxl
        r = self.client.get('/api/reports/consolidated/?fmt=xlsx')
        self.assertEqual(r.status_code, 200)
        wb = openpyxl.load_workbook(io.BytesIO(r.content))
        self.assertEqual(set(wb.sheetnames), {'Overview', 'Facilities', 'Assessments', 'Findings', 'Remediation'})
        self.assertEqual(wb['Overview']['B4'].value, 3)          # 3 assessments
        self.assertEqual(wb['Overview']['B5'].value, 2)          # 2 facilities
        r = self.client.get('/api/reports/consolidated/?fmt=pdf')
        self.assertTrue(r.content.startswith(b'%PDF'))
        r = self.client.get('/api/reports/consolidated/?fmt=xlsx&site=Plant 2')
        self.assertEqual(openpyxl.load_workbook(io.BytesIO(r.content))['Overview']['B4'].value, 1)

    def test_viewer_cannot_export_consolidated(self):
        self.client.force_authenticate(self.viewer)
        self.assertEqual(self.client.get('/api/reports/consolidated/').status_code, 403)

    def test_dashboard_score_and_cycle_trend(self):
        d = self.client.get('/api/dashboard/').json()
        self.assertIsNotNone(d['kpis']['compliance_pct'])
        t = [x for x in d['trend'] if x['company'] == 'Acme'][0]
        self.assertEqual([p['cycle'] for p in t['points']], ['2025', '2026'])
        self.assertEqual(t['change'], 100.0)


class AssetIngestionTests(APITestCase):
    def setUp(self):
        self.aud = mkuser('aud', 'auditor')
        self.viewer = mkuser('vw', 'viewer')
        self.co = Company.objects.create(name='Acme', created_by=self.aud)
        self.url = f'/api/companies/{self.co.pk}/assets/'

    def test_json_import_upsert_and_csv(self):
        self.client.force_authenticate(self.aud)
        body = {'source': 'Claroty', 'assets': [
            {'id': 'A1', 'hostname': 'PLC-01', 'type': 'PLC', 'ip': '10.0.0.5', 'vendor': 'Siemens', 'rack': 'R3'},
            {'id': 'A2', 'name': 'HMI-02'}, {'type': 'orphan'}]}
        r = self.client.post(self.url, body, format='json')
        self.assertEqual((r.json()['created'], r.json()['updated'], len(r.json()['rejected'])), (2, 0, 1))
        body['assets'][0]['vendor'] = 'Rockwell'
        r = self.client.post(self.url, body, format='json')
        self.assertEqual((r.json()['created'], r.json()['updated']), (0, 2))
        self.assertEqual(Asset.objects.get(external_id='A1').vendor, 'Rockwell')
        self.assertEqual(Asset.objects.get(external_id='A1').attributes, {'rack': 'R3'})
        csv_file = SimpleUploadedFile('assets.csv', b'asset_id,name,ip\nB1,Switch-1,10.0.1.1\n', content_type='text/csv')
        r = self.client.post(self.url, {'file': csv_file, 'source': 'cmdb'}, format='multipart')
        self.assertEqual(r.json()['created'], 1)
        self.assertEqual(self.client.get(self.url + '?search=switch').json()['count'], 1)
        self.assertTrue(AuditActivity.objects.filter(event='asset.imported').exists())

    def test_viewer_read_only(self):
        self.client.force_authenticate(self.viewer)
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(self.client.post(self.url, {'assets': [{'name': 'x'}]}, format='json').status_code, 403)


class BackupStatusTests(APITestCase):
    def test_success_rate(self):
        admin = mkuser('adm', 'admin')
        BackupRun.objects.create(status='ok')
        BackupRun.objects.create(status='ok')
        BackupRun.objects.create(status='failed', error='disk full')
        self.client.force_authenticate(admin)
        d = self.client.get('/api/admin/backups/').json()
        self.assertEqual((d['runs'], d['succeeded']), (3, 2))
        self.assertEqual(d['success_rate_pct'], 66.67)
        self.client.force_authenticate(mkuser('aud', 'auditor'))
        self.assertEqual(self.client.get('/api/admin/backups/').status_code, 403)
