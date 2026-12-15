"""Governance-layer tests: lockout/idle settings, last-Admin guard, archive,
finalisation scope, N/A justification, findings/remediation, retire,
search, dashboard breakdowns, consolidated audit trail, reports."""
import datetime

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient, APITestCase

from . import sysconfig
from .models import (AuditActivity, Checklist, ChecklistPhaseTemplate, ChecklistSubtype,
                     ChecklistTypeGroup, Company, Finding, QuestionTemplate,
                     RemediationAction, Requirement, SystemSettings)
from .security import MAX_FAILED_ATTEMPTS, is_locked, register_failure

OPTS = [{'label': 'Yes', 'value': 'yes', '_for': 'compliance', 'score': 1.0},
        {'label': 'Partially', 'value': 'partially', '_for': 'compliance', 'score': 0.5},
        {'label': 'No', 'value': 'no', '_for': 'compliance', 'score': 0.0},
        {'label': 'N/A', 'value': 'na', '_for': 'compliance', 'score': None}]


def mkuser(name, role):
    u = User.objects.create_user(username=name, password='pass12345', email=f'{name}@x.io')
    u.profile.role = role
    u.profile.save(update_fields=['role'])
    return u


def mkbank(code='IEC 62443-2-4', with_req=True):
    tg = ChecklistTypeGroup.objects.create(
        label=code, standard_code=code,
        features={'evidence_upload': True, 'evidence_versioning': True,
                  'ml_enabled': True, 'sl_enabled': False})
    st = ChecklistSubtype.objects.create(type_group=tg, label='Bank', order=0)
    ph = ChecklistPhaseTemplate.objects.create(subtype=st, label='Function A', order=0)
    req = None
    if with_req:
        req = Requirement.objects.create(phase=ph, code='SP.01.01', kind='br', re_number=0,
                                         title='Staffing', order=0)
    q = QuestionTemplate.objects.create(phase=ph, requirement=req, ref='Q1', title='Q1',
                                        text='Q1', field_types=['compliance'], options=OPTS, order=0)
    return tg, st, ph, req, q


class SettingsTests(APITestCase):
    def setUp(self):
        self.admin = mkuser('adm', 'admin')
        self.aud = mkuser('aud', 'auditor')

    def test_lockout_after_5_for_configured_minutes(self):
        s = SystemSettings.current()
        s.lockout_minutes = 7
        s.save()
        sysconfig.invalidate()
        prof = self.aud.profile
        for _ in range(MAX_FAILED_ATTEMPTS - 1):
            register_failure(prof)
            self.assertFalse(is_locked(prof))
        register_failure(prof)
        self.assertTrue(is_locked(prof))
        mins = (prof.locked_until - datetime.datetime.now(datetime.timezone.utc)).total_seconds() / 60
        self.assertTrue(6 < mins <= 7.1)

    def test_admin_updates_settings_and_it_is_audited(self):
        self.client.force_authenticate(self.admin)
        r = self.client.put('/api/settings/security/', {'lockout_minutes': 15, 'idle_timeout_minutes': 10}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(sysconfig.get_idle_timeout_minutes(), 10)
        self.assertEqual(sysconfig.get_lockout_minutes(), 15)
        ev = AuditActivity.objects.filter(event='settings.changed').first()
        self.assertIsNotNone(ev)
        self.assertIn('30', ev.prev_value)
        self.assertIn('15', ev.new_value)

    def test_validation_and_permissions(self):
        self.client.force_authenticate(self.aud)
        self.assertEqual(self.client.get('/api/settings/security/').status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.put('/api/settings/security/', {'idle_timeout_minutes': 0}, format='json').status_code, 400)
        self.assertEqual(self.client.put('/api/settings/security/', {'lockout_minutes': 99999}, format='json').status_code, 400)

    def test_idle_timeout_applied_to_session(self):
        SystemSettings.objects.filter(pk=1).update(idle_timeout_minutes=12)
        sysconfig.invalidate()
        c = APIClient()
        self.assertTrue(c.login(username='aud', password='pass12345'))
        c.get('/api/me/')
        self.assertEqual(c.session.get_expiry_age(), 12 * 60)
        me = c.get('/api/me/').json()
        self.assertEqual(me['idle_timeout_minutes'], 12)

    def test_default_idle_is_30(self):
        sysconfig.invalidate()
        self.assertEqual(SystemSettings.current().idle_timeout_minutes, 30)


class LastAdminTests(APITestCase):
    def setUp(self):
        self.a1 = mkuser('a1', 'admin')
        self.a2 = mkuser('a2', 'admin')
        self.client.force_authenticate(self.a1)

    def test_can_demote_when_another_admin_exists(self):
        r = self.client.patch(f'/api/users/{self.a2.pk}/', {'role': 'auditor'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(AuditActivity.objects.filter(event='user.role_changed').exists())

    def test_cannot_demote_or_disable_last_admin(self):
        self.a2.is_active = False
        self.a2.save()
        for payload in ({'role': 'viewer'}, {'is_active': False}):
            r = self.client.patch(f'/api/users/{self.a1.pk}/', payload, format='json')
            self.assertEqual(r.status_code, 400, payload)
        self.a1.refresh_from_db()
        self.assertTrue(self.a1.is_active)

    def test_cannot_delete_last_admin(self):
        from .governance import would_remove_last_admin
        self.a2.is_active = False
        self.a2.save()
        self.assertTrue(would_remove_last_admin(self.a1, deleting=True))
        self.assertTrue(would_remove_last_admin(self.a1, new_role='viewer'))
        self.assertFalse(would_remove_last_admin(self.a1, new_role='admin'))

    def test_user_create_is_logged(self):
        r = self.client.post('/api/users/', {'username': 'newbie', 'password': 'Str0ng!Passw0rd',
                                             'email': 'n@x.io', 'role': 'viewer', 'first_name': 'New', 'last_name': 'User'}, format='json')
        self.assertIn(r.status_code, (200, 201), r.content)
        self.assertTrue(AuditActivity.objects.filter(event='user.created').exists())


class AuditTrailTests(APITestCase):
    def test_login_logout_in_consolidated_trail(self):
        mkuser('u1', 'auditor')
        self.client.get('/api/csrf/')
        # drive log_auth_event directly through the view layer helper
        from django.test import RequestFactory
        from .security import log_auth_event
        rf = RequestFactory().post('/api/login/')
        rf.user = User.objects.get(username='u1')
        log_auth_event(rf, 'login_success', user=rf.user)
        log_auth_event(rf, 'logout', user=rf.user)
        evs = set(AuditActivity.objects.values_list('event', flat=True))
        self.assertIn('auth.login', evs)
        self.assertIn('auth.logout', evs)
        row = AuditActivity.objects.get(event='auth.login')
        self.assertEqual(row.actor.username, 'u1')
        self.assertTrue(row.created_at)

    def test_disable_has_before_after(self):
        from django.test import RequestFactory
        from .security import log_auth_event
        u = mkuser('u2', 'viewer')
        rf = RequestFactory().post('/x')
        rf.user = mkuser('adm2', 'admin')
        log_auth_event(rf, 'disabled', user=u)
        row = AuditActivity.objects.get(event='user.disabled')
        self.assertEqual((row.prev_value, row.new_value), ('active', 'disabled'))
        self.assertEqual(row.actor.username, 'adm2')


class AuditLifecycleTests(APITestCase):
    def setUp(self):
        self.admin = mkuser('adm', 'admin')
        self.aud = mkuser('aud', 'auditor')
        self.tg, self.st, self.ph, self.req, self.q = mkbank()
        self.co = Company.objects.create(name='Acme', site='Plant 1', created_by=self.admin)
        self.client.force_authenticate(self.aud)

    def _start(self, **extra):
        r = self.client.post('/api/audits/start/', {
            'company_id': self.co.pk, 'subtypes': [self.st.pk], 'title': 'A1',
            'system_name': 'SCADA-1', 'business_unit': 'Ops', 'audit_cycle': '2026-H2', **extra},
            format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()['checklists'][0]

    def test_tags_saved_and_filterable(self):
        cl = self._start()
        self.assertEqual(cl['system_name'], 'SCADA-1')
        self.assertEqual(cl['effective_site'], 'Plant 1')
        r = self.client.get('/api/checklists/?system=scada-1&audit_cycle=2026-H2')
        self.assertEqual(len(r.json()), 1)
        self.assertEqual(len(self.client.get('/api/checklists/?system=nope').json()), 0)

    def test_audit_site_tag_is_separate_from_company_site(self):
        cl = self._start(site='Company HQ', audit_site='Plant 7')
        self.assertEqual(cl['effective_site'], 'Plant 7')
        self.assertEqual(Company.objects.get(pk=self.co.pk).site, 'Plant 1')   # company untouched

    def test_cannot_finalise_without_requirement(self):
        tg, st, ph, req, q = mkbank('IEC 62443-2-1', with_req=False)
        ph.questions.all().delete()
        cl = Checklist.objects.create(title='Empty', client='Acme', company=self.co, author=self.aud,
                                      subtype_obj=st, responses={}, date=datetime.date.today())
        r = self.client.patch(f'/api/checklists/{cl.pk}/', {'is_complete': True}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('requirement', str(r.json()).lower())

    def test_finalise_with_requirement_ok_then_archive_readonly_and_undeletable(self):
        cl = self._start()
        r = self.client.patch(f"/api/checklists/{cl['id']}/", {'is_complete': True}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        # archive requires completion; archive
        r = self.client.post(f"/api/checklists/{cl['id']}/archive/")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(r.json()['is_archived'])
        self.assertTrue(AuditActivity.objects.filter(event='audit.archived').exists())
        # read-only for the owner
        r = self.client.patch(f"/api/checklists/{cl['id']}/", {'remarks': 'x'}, format='json')
        self.assertIn(r.status_code, (403, 409))
        # nobody — not even an Admin — can delete or modify
        self.client.force_authenticate(self.admin)
        self.assertIn(self.client.delete(f"/api/checklists/{cl['id']}/").status_code, (403, 409))
        self.assertIn(self.client.patch(f"/api/checklists/{cl['id']}/", {'title': 'z'}, format='json').status_code, (403, 409))
        self.assertEqual(self.client.post(f"/api/checklists/{cl['id']}/findings/",
                                          {'title': 't', 'severity': 'low'}, format='json').status_code, 409)
        self.assertTrue(Checklist.objects.filter(pk=cl['id']).exists())
        # model-level safety net (cascade/ORM/admin site)
        from django.db.models import ProtectedError
        from django.db import transaction
        with self.assertRaises(ProtectedError), transaction.atomic():
            Checklist.objects.get(pk=cl['id']).delete()
        with self.assertRaises(ProtectedError), transaction.atomic():
            Checklist.objects.filter(pk=cl['id']).delete()
        # deleting the author is blocked too
        self.assertEqual(self.client.delete(f'/api/users/{self.aud.pk}/').status_code, 400)

    def test_only_completed_can_archive(self):
        cl = self._start()
        self.assertEqual(self.client.post(f"/api/checklists/{cl['id']}/archive/").status_code, 400)

    def test_na_requires_justification(self):
        cl = self._start()
        qid = str(self.q.pk)
        url = f"/api/checklists/{cl['id']}/"
        r = self.client.patch(url, {'responses': {f'{qid}_compliance': 'na'}}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('justification', str(r.json()).lower())
        r = self.client.patch(url, {'responses': {f'{qid}_compliance': 'na', f'{qid}_obs': 'Not in scope: no wireless'}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        # other edits on an audit that already has a justified N/A still save
        r = self.client.patch(url, {'responses': {f'{qid}_compliance': 'na', f'{qid}_obs': 'Not in scope: no wireless', 'x_compliance': 'yes'}}, format='json')
        self.assertEqual(r.status_code, 200, r.content)

    def test_retire_question_hidden_from_new_audits_kept_for_old(self):
        cl = self._start()
        cid = cl['id']
        qid = str(self.q.pk)
        extra = QuestionTemplate.objects.create(phase=self.ph, requirement=self.req, ref='Q2', title='Q2',
                                                text='Q2', field_types=['compliance'], options=OPTS, order=1)
        self.client.patch(f'/api/checklists/{cid}/', {'responses': {f'{qid}_compliance': 'yes'}}, format='json')
        self.client.force_authenticate(self.admin)
        r = self.client.delete(f'/api/questions/{self.q.pk}/')
        self.assertIn(r.status_code, (200, 204))
        self.client.delete(f'/api/questions/{extra.pk}/')
        self.q.refresh_from_db()
        self.assertFalse(self.q.is_active)
        self.assertTrue(QuestionTemplate.objects.filter(pk=extra.pk).exists())  # soft delete
        self.assertTrue(AuditActivity.objects.filter(event='question.retired').exists())
        a = self.client.get(f'/api/checklists/{cid}/assessment/').json()
        ids = [str(q['id']) for p in a['phases'] for rq in p['requirements'] for q in rq['questions']]
        self.assertIn(qid, ids)             # answered → history preserved
        self.assertNotIn(str(extra.pk), ids)  # unanswered retired → hidden
        r = self.client.patch(f'/api/questions/{extra.pk}/', {'is_active': True}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(AuditActivity.objects.filter(event='question.restored').exists())


class FindingsTests(APITestCase):
    def setUp(self):
        self.admin = mkuser('adm', 'admin')
        self.aud = mkuser('aud', 'auditor')
        self.other = mkuser('aud2', 'auditor')
        self.viewer = mkuser('vw', 'viewer')
        self.tg, self.st, self.ph, self.req, self.q = mkbank()
        self.co = Company.objects.create(name='Acme', created_by=self.admin)
        self.cl = Checklist.objects.create(title='A', client='Acme', company=self.co, author=self.aud,
                                           subtype_obj=self.st, responses={}, date=datetime.date.today())
        self.client.force_authenticate(self.aud)
        self.url = f'/api/checklists/{self.cl.pk}/findings/'

    def _finding(self, **kw):
        body = {'title': 'Weak password policy', 'severity': 'high', 'observation': 'obs',
                'recommendation': 'fix', 'requirement': self.req.pk, **kw}
        r = self.client.post(self.url, body, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    def test_severity_mandatory(self):
        r = self.client.post(self.url, {'title': 'x'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('severity', r.json())
        r = self.client.post(self.url, {'title': 'x', 'severity': 'bogus'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_na_status_needs_justification(self):
        f = self._finding()
        u = f'{self.url}{f["id"]}/'
        r = self.client.patch(u, {'status': 'not_applicable'}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(u, {'status': 'not_applicable', 'justification': '   '}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(u, {'status': 'not_applicable', 'justification': 'Feature absent'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        ev = AuditActivity.objects.get(event='finding.status')
        self.assertEqual((ev.prev_value, ev.new_value), ('open', 'not_applicable'))

    def test_remediation_lifecycle(self):
        f = self._finding()
        au = f'{self.url}{f["id"]}/actions/'
        bad = self.client.post(au, {'title': 'Rotate creds'}, format='json')
        self.assertEqual(bad.status_code, 400)  # owner + due date required
        due = (datetime.date.today() - datetime.timedelta(days=2)).isoformat()
        r = self.client.post(au, {'title': 'Rotate creds', 'owner': self.aud.pk, 'due_date': due}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        act = r.json()
        self.assertTrue(act['is_overdue'])
        self.assertEqual(Finding.objects.get(pk=f['id']).status, 'in_remediation')
        # cannot close finding while actions open
        r = self.client.patch(f'{self.url}{f["id"]}/', {'status': 'closed'}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.patch(f'/api/checklists/{self.cl.pk}/remediation/{act["id"]}/',
                              {'status': 'closed', 'closure_note': 'done'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIsNotNone(RemediationAction.objects.get(pk=act['id']).closed_at)
        self.assertFalse(r.json()['is_overdue'])
        r = self.client.patch(f'{self.url}{f["id"]}/', {'status': 'closed'}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(AuditActivity.objects.filter(event='remediation.status').exists())
        # external (client) owner by name
        r = self.client.post(au, {'title': 'x', 'owner_name': 'Client IT', 'due_date': due}, format='json')
        self.assertEqual(r.status_code, 201)

    def test_access_control(self):
        f = self._finding()
        self.client.force_authenticate(self.viewer)
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(self.client.post(self.url, {'title': 'x', 'severity': 'low'}, format='json').status_code, 403)
        self.client.force_authenticate(self.other)  # auditor who does not own the audit
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.client.delete(f'{self.url}{f["id"]}/').status_code, 404)

    def test_generate_from_no_answers(self):
        qid = str(self.q.pk)
        self.cl.responses = {f'{qid}_compliance': 'no', f'{qid}_obs': 'seen open port'}
        self.cl.save()
        r = self.client.post(f'{self.url}generate/', {'severity': 'high'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['created'], 1)
        self.assertEqual(r.json()['findings'][0]['severity'], 'high')
        r = self.client.post(f'{self.url}generate/', {}, format='json')
        self.assertEqual(r.json()['created'], 0)  # idempotent

    def test_search_across_entities(self):
        self._finding(title='Unique-Zebra finding')
        r = self.client.get('/api/search/?q=zebra').json()
        self.assertEqual(r['counts']['findings'], 1)
        r = self.client.get('/api/search/?q=SP.01.01&types=requirements').json()
        self.assertEqual(r['counts']['requirements'], 1)
        self.assertEqual(r['results']['requirements'][0]['part'], '2-4')
        r = self.client.get('/api/search/?q=A&types=assessments').json()
        self.assertEqual(r['counts']['assessments'], 1)
        self.assertEqual(self.client.get('/api/search/?q=zebra&severity=low&types=findings').json()['counts']['findings'], 0)
        self.assertEqual(len(self.client.get('/api/findings/?severity=high').json()['results']), 1)

    def test_dashboard_breakdowns_and_filters(self):
        Checklist.objects.filter(pk=self.cl.pk).update(system_name='SCADA', audit_cycle='2026', site='P1')
        self._finding()
        d = self.client.get('/api/dashboard/').json()
        self.assertIn('breakdowns', d)
        self.assertEqual(d['breakdowns']['system'][0]['key'], 'SCADA')
        self.assertEqual(d['breakdowns']['system'][0]['open_findings'], 1)
        self.assertEqual(d['kpis']['findings_open'], 1)
        self.assertIn('SCADA', d['filter_options']['system'])
        d = self.client.get('/api/dashboard/?system=other').json()
        self.assertEqual(d['kpis']['total'], 0)

    def test_report_contains_findings(self):
        from .reporting import build_report_data, render_excel, render_pdf
        f = self._finding()
        self.client.post(f'{self.url}{f["id"]}/actions/', {
            'title': 'Fix it', 'owner_name': 'Client IT', 'due_date': '2030-01-01'}, format='json')
        data = build_report_data(Checklist.objects.get(pk=self.cl.pk))
        self.assertEqual(data['findings_summary']['total'], 1)
        self.assertEqual(data['remediation_rows'][0]['owner'], 'Client IT')
        import io, openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(render_excel(data)))
        self.assertIn('Findings', wb.sheetnames)
        self.assertIn('Remediation', wb.sheetnames)
        self.assertEqual(wb['Findings']['B2'].value, 'High')
        self.assertTrue(render_pdf(data).startswith(b'%PDF'))


class StandardPartsTests(APITestCase):
    def test_parts_catalogue_lists_2_1_2_4(self):
        mkbank('IEC 62443-2-1')
        self.client.force_authenticate(mkuser('a', 'admin'))
        parts = {p['part']: p for p in self.client.get('/api/standards/parts/').json()}
        self.assertTrue({'2-1', '2-4'} <= set(parts))
        self.assertNotIn('6-1', parts)
        self.assertTrue(parts['2-1']['available'])


class MaturityClientInputTests(APITestCase):
    def test_decision_source_and_sl_target(self):
        admin = mkuser('adm', 'admin')
        tg, st, ph, req, q = mkbank()
        co = Company.objects.create(name='C', created_by=admin)
        cl = Checklist.objects.create(title='A', client='C', company=co, author=admin, subtype_obj=st, responses={}, date=datetime.date.today())
        self.client.force_authenticate(admin)
        r = self.client.put(f'/api/checklists/{cl.pk}/maturity/{req.pk}/', {
            'ml_achieved': 1, 'rationale': 'ad hoc', 'ml_target': 3, 'sl_target': 2,
            'decision_source': 'client_input', 'client_contact': 'J. Smith (CISO)',
            'client_input_note': 'Client wants SL2 for the DMZ'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertEqual((body['decision_source'], body['sl_target'], body['client_contact']),
                         ('client_input', 2, 'J. Smith (CISO)'))
        bad = self.client.put(f'/api/checklists/{cl.pk}/maturity/{req.pk}/', {'sl_target': 9}, format='json')
        self.assertEqual(bad.status_code, 400)


class QuestionEditCacheTests(APITestCase):
    """Regression: editing a question (e.g. enabling the evidence-upload field) must be
    visible immediately in the cached /subtypes/<id>/ payload that the audit page reads."""

    def test_adding_file_type_is_visible_in_subtype_payload(self):
        admin = mkuser('cacheadm', 'admin')
        _tg, st, _ph, _req, q = mkbank()
        self.client.force_authenticate(admin)

        before = self.client.get(f'/api/subtypes/{st.id}/').json()
        qs = [x for p in before['phases'] for x in p['questions']]
        self.assertNotIn('file', qs[0]['field_types'])          # primes the cache

        r = self.client.patch(f'/api/questions/{q.id}/', {
            'field_types': ['compliance', 'file'], 'file_required': True,
            'allowed_types': ['pdf'], 'max_files': 3, 'max_file_size_mb': 7,
        }, format='json')
        self.assertEqual(r.status_code, 200, r.content)

        after = self.client.get(f'/api/subtypes/{st.id}/').json()
        q2 = [x for p in after['phases'] for x in p['questions']][0]
        self.assertIn('file', q2['field_types'])
        self.assertTrue(q2['file_required'])
        self.assertEqual(q2['allowed_types'], ['pdf'])
        self.assertEqual(q2['max_files'], 3)
