"""Phase 2 (SL) tests: pure SL-A/gap logic, zones API, import, cache, golden output."""

import io
import json

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from .security_levels import (
    NOT_ASSESSED, build_result, compute_sl_achieved, gap_vector,
    lowest_fr_sl_a, meets_target, normalize_vector,
)
from .models import (
    AuditActivity, Checklist, ChecklistPhaseTemplate, ChecklistSubtype,
    ChecklistTypeGroup, Company, QuestionTemplate, Requirement, Zone,
)


def _req(code, fr, min_sl, met, na=False):
    return {'code': code, 'fr': fr, 'min_sl': min_sl, 'met': met, 'na': na}


class SlAchievedTests(TestCase):
    def test_contiguous_levels(self):
        sl_a, blocking, warnings = compute_sl_achieved([
            _req('SR 1.1', 1, 1, True),
            _req('SR 1.2', 1, 2, True),
            _req('SR 1.3', 1, 3, True),
            _req('SR 1.4', 1, 4, True),
        ])
        self.assertEqual(sl_a['FR1'], 4)
        self.assertEqual(blocking['FR1'], [])
        self.assertEqual(warnings, [])

    def test_first_failure_caps_level(self):
        # Unmet at min_sl=2 -> SL-A 1 even though SL3/SL4 reqs are met.
        sl_a, blocking, _ = compute_sl_achieved([
            _req('SR 1.1', 1, 1, True),
            _req('SR 1.2', 1, 2, False),
            _req('SR 1.3', 1, 3, True),
        ])
        self.assertEqual(sl_a['FR1'], 1)
        self.assertEqual(blocking['FR1'], ['SR 1.2'])

    def test_level1_failure_is_zero(self):
        sl_a, blocking, _ = compute_sl_achieved([_req('SR 2.1', 2, 1, False)])
        self.assertEqual(sl_a['FR2'], 0)
        self.assertEqual(blocking['FR2'], ['SR 2.1'])

    def test_partial_and_unanswered_not_met(self):
        # met=False covers Partially + unanswered (caller maps them).
        sl_a, _, _ = compute_sl_achieved([
            _req('SR 3.1', 3, 1, False),
            _req('SR 3.2', 3, 1, False),
        ])
        self.assertEqual(sl_a['FR3'], 0)

    def test_na_excluded(self):
        sl_a, blocking, _ = compute_sl_achieved([
            _req('SR 4.1', 4, 1, True),
            _req('SR 4.2', 4, 1, False, na=True),
        ])
        self.assertEqual(sl_a['FR4'], 1)
        self.assertEqual(blocking['FR4'], [])

    def test_fr_with_no_requirements_is_none(self):
        sl_a, blocking, _ = compute_sl_achieved([_req('SR 1.1', 1, 1, True)])
        self.assertEqual(sl_a['FR5'], None)
        self.assertEqual(blocking['FR5'], [])

    def test_missing_min_sl_excluded_with_warning(self):
        sl_a, _, warnings = compute_sl_achieved([
            _req('SR 6.1', 6, None, True),
            _req('SR 6.2', 6, 1, True),
        ])
        self.assertEqual(sl_a['FR6'], 1)
        self.assertTrue(any('SR 6.1' in w and 'Min SL' in w for w in warnings))

    def test_missing_fr_excluded_with_warning(self):
        sl_a, _, warnings = compute_sl_achieved([
            _req('SR X', None, 1, True),
        ])
        self.assertTrue(all(v is None for v in sl_a.values()))
        self.assertTrue(any('SR X' in w for w in warnings))

    def test_blocking_only_first_failed_level(self):
        # FR fails at level 2; the min_sl=4 failure is not (yet) blocking.
        sl_a, blocking, _ = compute_sl_achieved([
            _req('SR 7.1', 7, 2, False),
            _req('SR 7.2', 7, 4, False),
        ])
        self.assertEqual(sl_a['FR7'], 1)
        self.assertEqual(blocking['FR7'], ['SR 7.1'])


class GapVectorTests(TestCase):
    def test_gaps_and_not_assessed(self):
        gaps = gap_vector(
            {'FR1': 2, 'FR2': None, 'FR3': 1, 'FR4': None, 'FR5': None,
             'FR6': None, 'FR7': None},
            {'FR1': 1, 'FR2': 3, 'FR3': None, 'FR4': None, 'FR5': None,
             'FR6': None, 'FR7': None})
        self.assertEqual(gaps['FR1'], 1)
        self.assertEqual(gaps['FR2'], None)
        self.assertEqual(gaps['FR3'], NOT_ASSESSED)

    def test_meets_target(self):
        self.assertTrue(meets_target({'FR1': 0, 'FR2': -2, 'FR3': None}))
        self.assertFalse(meets_target({'FR1': 1}))
        self.assertFalse(meets_target({'FR1': NOT_ASSESSED}))
        self.assertFalse(meets_target({'FR1': None}))

    def test_lowest(self):
        self.assertEqual(lowest_fr_sl_a({'FR1': 2, 'FR2': None}), 2)
        self.assertEqual(lowest_fr_sl_a({'FR1': None}), None)

    def test_normalize_vector(self):
        out = normalize_vector({'fr1': 2, '7': 3, 'FR8': 1, 'nope': 2})
        self.assertEqual(out['FR1'], 2)
        self.assertEqual(out['FR7'], 3)
        self.assertEqual(out['FR2'], None)
        with self.assertRaises(ValueError):
            normalize_vector({'FR1': 9})
        with self.assertRaises(ValueError):
            normalize_vector({'FR1': 'high'})

    def test_build_result_shape(self):
        res = build_result({'id': 1, 'name': 'Z', 'kind': 'zone'},
                           {'FR1': 1}, {},
                           [_req('SR 1.1', 1, 1, True)])
        self.assertEqual(set(res.keys()),
                         {'enabled', 'zone', 'sl_t', 'sl_c', 'sl_a', 'gap',
                          'meets_target', 'lowest_fr_sl_a', 'per_fr', 'warnings'})
        self.assertEqual(len(res['per_fr']), 7)
        self.assertEqual(res['per_fr'][0]['blocking'], [])
        self.assertTrue(res['meets_target'])
        self.assertEqual(res['lowest_fr_sl_a'], 1)


def _make_user(username, role):
    u = User.objects.create_user(username=username, password='pass12345')
    u.profile.role = role
    u.profile.save(update_fields=['role'])
    return u


_OPTS = [
    {'label': 'Yes', 'value': 'yes', '_for': 'compliance', 'score': 1.0},
    {'label': 'Partially', 'value': 'partially', '_for': 'compliance', 'score': 0.5},
    {'label': 'No', 'value': 'no', '_for': 'compliance', 'score': 0.0},
    {'label': 'N/A', 'value': 'na', '_for': 'compliance', 'score': None},
]


def _make_sl_hierarchy(label='SL standard', sl_enabled=True):
    tg = ChecklistTypeGroup.objects.create(
        label=label, standard_code='IEC 62443-3-3',
        features={'evidence_upload': True, 'evidence_versioning': True,
                  'ml_enabled': False, 'sl_enabled': sl_enabled})
    st = ChecklistSubtype.objects.create(type_group=tg, label='System', order=0)
    ph = ChecklistPhaseTemplate.objects.create(subtype=st, label='FR1 IAC', order=0)
    req1 = Requirement.objects.create(phase=ph, code='SR 1.1', kind='', title='t1',
                                      order=0, foundational_req=1, min_sl=1)
    req2 = Requirement.objects.create(phase=ph, code='SR 1.2', kind='', title='t2',
                                      order=1, foundational_req=1, min_sl=2)
    q1 = QuestionTemplate.objects.create(
        phase=ph, requirement=req1, ref='SR1.1-1', title='Q1', text='Q1',
        field_types=['compliance'], options=list(_OPTS), order=0)
    q2 = QuestionTemplate.objects.create(
        phase=ph, requirement=req2, ref='SR1.2-1', title='Q2', text='Q2',
        field_types=['compliance'], options=list(_OPTS), order=1)
    return tg, st, ph, req1, req2, q1, q2


class ZoneApiTests(APITestCase):
    def setUp(self):
        self.admin = _make_user('sl_admin', 'admin')
        self.auditor = _make_user('sl_auditor', 'auditor')
        self.viewer = _make_user('sl_viewer', 'viewer')
        self.company = Company.objects.create(name='SL Co', created_by=self.admin)
        self.zone = Zone.objects.create(
            company=self.company, name='Control net', kind='zone',
            sl_t={'FR1': 2}, created_by=self.admin)

    def test_viewer_can_read_cannot_write(self):
        self.client.force_authenticate(self.viewer)
        r = self.client.get(f'/api/companies/{self.company.pk}/zones/')
        self.assertEqual(r.status_code, 200)
        r = self.client.get(f'/api/zones/{self.zone.pk}/')
        self.assertEqual(r.status_code, 200)
        r = self.client.post(f'/api/companies/{self.company.pk}/zones/',
                             {'name': 'X', 'sl_t': {}}, format='json')
        self.assertEqual(r.status_code, 403)
        r = self.client.patch(f'/api/zones/{self.zone.pk}/',
                              {'description': 'x'}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_auditor_create_and_validation(self):
        self.client.force_authenticate(self.auditor)
        r = self.client.post(f'/api/companies/{self.company.pk}/zones/',
                             {'name': 'Office', 'kind': 'zone',
                              'sl_t': {'FR1': 2, 'FR7': 3}},
                             format='json')
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data['sl_t']['FR1'], 2)
        # Invalid vector rejected.
        r = self.client.post(f'/api/companies/{self.company.pk}/zones/',
                             {'name': 'Bad', 'sl_t': {'FR1': 9}}, format='json')
        self.assertEqual(r.status_code, 400)
        # Duplicate name rejected.
        r = self.client.post(f'/api/companies/{self.company.pk}/zones/',
                             {'name': 'Control net'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertTrue(AuditActivity.objects.filter(
            event='zone.created').exists())

    def test_sl_t_change_logs_event(self):
        self.client.force_authenticate(self.admin)
        r = self.client.patch(f'/api/zones/{self.zone.pk}/',
                              {'sl_t': {'FR1': 3}}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(AuditActivity.objects.filter(
            event='zone.sl_t_changed').exists())

    def test_delete_blocked_while_referenced(self):
        _, st, _, _, _, q1, _ = _make_sl_hierarchy()
        owner = _make_user('sl_owner', 'auditor')
        cl = Checklist.objects.create(
            title='SL audit', client='SL Co', author=owner,
            company=self.company, date=timezone.now().date(),
            subtype_obj=st, zone=self.zone, responses={})
        self.client.force_authenticate(self.admin)
        r = self.client.delete(f'/api/zones/{self.zone.pk}/')
        self.assertEqual(r.status_code, 400)
        self.assertIn('referenced', r.data['detail'])
        cl.delete()
        r = self.client.delete(f'/api/zones/{self.zone.pk}/')
        self.assertEqual(r.status_code, 204)
        self.assertTrue(AuditActivity.objects.filter(
            event='zone.deleted').exists())


class StartAuditZoneTests(APITestCase):
    def setUp(self):
        self.admin = _make_user('slstart_admin', 'admin')
        self.owner = _make_user('slstart_owner', 'auditor')
        self.company = Company.objects.create(name='SL Start Co',
                                              created_by=self.admin)
        _, self.st, _, _, _, self.q1, self.q2 = _make_sl_hierarchy()
        self.zone_a = Zone.objects.create(
            company=self.company, name='Zone A', sl_t={'FR1': 2},
            created_by=self.admin)
        self.zone_b = Zone.objects.create(
            company=self.company, name='Zone B', sl_t={'FR1': 1},
            created_by=self.admin)

    def _start(self, payload):
        self.client.force_authenticate(self.owner)
        return self.client.post('/api/audits/start/', payload, format='json')

    def test_zone_required_for_sl(self):
        r = self._start({'company_id': self.company.pk, 'title': 'T',
                         'subtypes': [self.st.pk]})
        self.assertEqual(r.status_code, 400)
        self.assertIn('zone', r.data['detail'].lower())

    def test_one_checklist_per_zone(self):
        r = self._start({'company_id': self.company.pk, 'title': 'T',
                         'subtypes': [self.st.pk],
                         'zone_ids': [self.zone_a.pk, self.zone_b.pk]})
        self.assertEqual(r.status_code, 201, r.content[:400])
        checklists = r.data['checklists']
        self.assertEqual(len(checklists), 2)
        self.assertEqual({c['zone_name'] for c in checklists},
                         {'Zone A', 'Zone B'})
        # Same audit group, one per zone.
        groups = {c['audit_group'] for c in checklists}
        self.assertEqual(len(groups), 1)

    def test_inline_new_zone(self):
        r = self._start({'company_id': self.company.pk, 'title': 'T2',
                         'subtypes': [self.st.pk],
                         'new_zones': [{'name': 'Zone C', 'sl_t': {'FR2': 3}}]})
        self.assertEqual(r.status_code, 201, r.content[:400])
        self.assertEqual(len(r.data['checklists']), 1)
        self.assertEqual(r.data['checklists'][0]['zone_name'], 'Zone C')
        self.assertTrue(Zone.objects.filter(
            company=self.company, name='Zone C').exists())

    def test_foreign_zone_rejected(self):
        other = Company.objects.create(name='Other Co', created_by=self.admin)
        foreign = Zone.objects.create(company=other, name='FZ',
                                      created_by=self.admin)
        r = self._start({'company_id': self.company.pk, 'title': 'T',
                         'subtypes': [self.st.pk],
                         'zone_ids': [foreign.pk]})
        self.assertEqual(r.status_code, 400)

    def test_zones_rejected_without_sl_subtypes(self):
        tg = ChecklistTypeGroup.objects.create(
            label='Plain', features={'evidence_upload': True,
                                     'evidence_versioning': True,
                                     'ml_enabled': False, 'sl_enabled': False})
        st = ChecklistSubtype.objects.create(type_group=tg, label='P', order=0)
        r = self._start({'company_id': self.company.pk, 'title': 'T',
                         'subtypes': [st.pk],
                         'zone_ids': [self.zone_a.pk]})
        self.assertEqual(r.status_code, 400)


class SlAssessmentTests(APITestCase):
    def setUp(self):
        self.owner = _make_user('slassess_owner', 'auditor')
        self.viewer = _make_user('slassess_viewer', 'viewer')
        self.company = Company.objects.create(name='SL Assess Co')
        _, self.st, _, _, _, self.q1, self.q2 = _make_sl_hierarchy()
        self.zone = Zone.objects.create(
            company=self.company, name='Plant', kind='zone',
            sl_t={'FR1': 2}, created_by=self.owner)
        self.checklist = Checklist.objects.create(
            title='SL assess', client='SL Assess Co', author=self.owner,
            company=self.company, date=timezone.now().date(),
            subtype_obj=self.st, zone=self.zone,
            responses={f'{self.q1.pk}_compliance': 'yes',
                       f'{self.q2.pk}_compliance': 'no'})

    def test_sl_a_gap_blocking(self):
        from .assessment import assess_checklist
        out = assess_checklist(self.checklist)
        sl = out['security_level']
        self.assertEqual(sl['sl_a']['FR1'], 1)
        self.assertEqual(sl['gap']['FR1'], 1)
        self.assertFalse(sl['meets_target'])
        self.assertEqual(sl['per_fr'][0]['blocking'], ['SR 1.2'])
        self.assertEqual(sl['lowest_fr_sl_a'], 1)
        self.assertEqual(sl['zone']['name'], 'Plant')
        # Compliance untouched.
        self.assertEqual(out['totals']['compliance_pct'], 50.0)

    def test_partial_is_not_met(self):
        self.checklist.responses = {f'{self.q1.pk}_compliance': 'yes',
                                    f'{self.q2.pk}_compliance': 'partially'}
        self.checklist.save(update_fields=['responses'])
        from .assessment import assess_checklist
        out = assess_checklist(self.checklist)
        self.assertEqual(out['security_level']['sl_a']['FR1'], 1)

    def test_cache_invalidated_on_answer_change(self):
        self.client.force_authenticate(self.owner)
        before = self.client.get(
            f'/api/checklists/{self.checklist.pk}/assessment/').data
        self.assertEqual(before['security_level']['sl_a']['FR1'], 1)
        self.client.patch(f'/api/checklists/{self.checklist.pk}/',
                          {'responses': {
                              f'{self.q1.pk}_compliance': 'yes',
                              f'{self.q2.pk}_compliance': 'yes'}},
                          format='json')
        after = self.client.get(
            f'/api/checklists/{self.checklist.pk}/assessment/').data
        self.assertEqual(after['security_level']['sl_a']['FR1'], 2)
        self.assertTrue(after['security_level']['meets_target'])

    def test_zone_edit_invalidates_checklist_cache(self):
        self.client.force_authenticate(self.owner)
        before = self.client.get(
            f'/api/checklists/{self.checklist.pk}/assessment/').data
        self.assertEqual(before['security_level']['gap']['FR1'], 1)
        admin = _make_user('slassess_admin', 'admin')
        self.client.force_authenticate(admin)
        r = self.client.patch(f'/api/zones/{self.zone.pk}/',
                              {'sl_t': {'FR1': 1}}, format='json')
        self.assertEqual(r.status_code, 200)
        self.client.force_authenticate(self.owner)
        after = self.client.get(
            f'/api/checklists/{self.checklist.pk}/assessment/').data
        self.assertEqual(after['security_level']['gap']['FR1'], 0)
        self.assertTrue(after['security_level']['meets_target'])


class ImportSlTests(APITestCase):
    def setUp(self):
        self.admin = _make_user('slimport_admin', 'admin')
        tg = ChecklistTypeGroup.objects.create(label='SL import bank')
        self.st = ChecklistSubtype.objects.create(type_group=tg, label='S',
                                                  order=0)

    def _upload(self, rows, name='bank.xlsx'):
        import openpyxl
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(['Summary/Function', 'Requirement', 'Question',
                   'Response Type', 'FR', 'Min SL'])
        for row in rows:
            ws.append(row)
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        buf.name = name
        return buf

    def test_fr_min_sl_imported(self):
        self.client.force_authenticate(self.admin)
        buf = self._upload([['Area', 'SR 1.1', 'Is auth enforced?',
                             'Yes/No', 'FR1', '2']])
        from django.core.files.uploadedfile import SimpleUploadedFile
        up = SimpleUploadedFile('bank.xlsx', buf.getvalue(),
                                content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        r = self.client.post(f'/api/subtypes/{self.st.pk}/import/',
                             {'file': up}, format='multipart')
        self.assertEqual(r.status_code, 201, r.content[:400])
        req = Requirement.objects.get(phase__subtype=self.st, code='SR 1.1')
        self.assertEqual(req.foundational_req, 1)
        self.assertEqual(req.min_sl, 2)

    def test_invalid_fr_row_error(self):
        self.client.force_authenticate(self.admin)
        buf = self._upload([['Area', 'SR 1.1', 'Q?', 'Yes/No', 'FR9', '2']])
        from django.core.files.uploadedfile import SimpleUploadedFile
        up = SimpleUploadedFile('bank.xlsx', buf.getvalue(),
                                content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        r = self.client.post(f'/api/subtypes/{self.st.pk}/import/',
                             {'file': up}, format='multipart')
        self.assertEqual(r.status_code, 400)
        self.assertIn('row 2', r.data['detail'].lower())

    def test_invalid_min_sl_row_error(self):
        self.client.force_authenticate(self.admin)
        buf = self._upload([['Area', 'SR 1.1', 'Q?', 'Yes/No', '1', '7']])
        from django.core.files.uploadedfile import SimpleUploadedFile
        up = SimpleUploadedFile('bank.xlsx', buf.getvalue(),
                                content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        r = self.client.post(f'/api/subtypes/{self.st.pk}/import/',
                             {'file': up}, format='multipart')
        self.assertEqual(r.status_code, 400)
        self.assertIn('row 2', r.data['detail'].lower())

    def test_existing_files_still_import(self):
        self.client.force_authenticate(self.admin)
        buf = self._upload([['Area', 'SP.01', 'Is it done?', 'Yes/No', '', '']])
        from django.core.files.uploadedfile import SimpleUploadedFile
        up = SimpleUploadedFile('bank.xlsx', buf.getvalue(),
                                content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        r = self.client.post(f'/api/subtypes/{self.st.pk}/import/',
                             {'file': up}, format='multipart')
        self.assertEqual(r.status_code, 201, r.content[:400])
        req = Requirement.objects.get(phase__subtype=self.st, code='SP.01')
        self.assertEqual(req.foundational_req, None)
        self.assertEqual(req.min_sl, None)


class GoldenNoSlTests(APITestCase):
    def test_non_sl_standards_unchanged(self):
        """No security_level key without sl_enabled+zone; shape intact."""
        from .assessment import assess_checklist
        owner = _make_user('slgold_owner', 'auditor')
        tg, st, _, _, _, q1, q2 = _make_sl_hierarchy(label='Golden SL',
                                                     sl_enabled=False)
        cl = Checklist.objects.create(
            title='Golden', client='G', author=owner,
            date=timezone.now().date(), subtype_obj=st,
            responses={f'{q1.pk}_compliance': 'yes',
                       f'{q2.pk}_compliance': 'partially'})
        out = assess_checklist(cl)
        self.assertNotIn('security_level', out)
        self.assertEqual(set(out.keys()),
                         {'phases', 'totals', 'distribution', 'findings',
                          'evidence'})
        blob = json.dumps(out, sort_keys=True, default=str)
        self.assertEqual(blob, json.dumps(assess_checklist(cl),
                                          sort_keys=True, default=str))

    def test_sl_enabled_without_zone_has_no_key(self):
        from .assessment import assess_checklist
        owner = _make_user('slgold_owner2', 'auditor')
        _, st, _, _, _, q1, _ = _make_sl_hierarchy(label='Golden SL2')
        cl = Checklist.objects.create(
            title='Golden2', client='G', author=owner,
            date=timezone.now().date(), subtype_obj=st,
            responses={f'{q1.pk}_compliance': 'yes'})
        out = assess_checklist(cl)
        self.assertNotIn('security_level', out)
