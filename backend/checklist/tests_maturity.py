"""Phase 1 (ML) tests: pure scoring, API permissions/gating, cache, golden output."""

import json

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from .maturity import aggregate, evidence_gate, suggest_ml, highest_gate_satisfied
from .models import (
    AuditActivity, Checklist, ChecklistFile, ChecklistPhaseTemplate,
    ChecklistSubtype, ChecklistTypeGroup, QuestionTemplate, Requirement,
    RequirementMaturity, normalize_features,
)


class EvidenceGateTests(TestCase):
    def test_ml1_needs_nothing(self):
        ok, missing = evidence_gate(1, [])
        self.assertTrue(ok)
        self.assertEqual(missing, [])

    def test_ml2_needs_procedure(self):
        ok, _ = evidence_gate(2, ['procedure'])
        self.assertTrue(ok)
        ok, missing = evidence_gate(2, ['record'])
        self.assertFalse(ok)
        self.assertTrue(any('Procedure' in m for m in missing))

    def test_ml3_needs_procedure_and_record(self):
        ok, _ = evidence_gate(3, ['procedure', 'record'])
        self.assertTrue(ok)
        ok, missing = evidence_gate(3, ['procedure'])
        self.assertFalse(ok)
        self.assertTrue(any('record' in m.lower() or 'Record' in m for m in missing))

    def test_ml4_needs_all_three(self):
        self.assertTrue(evidence_gate(4, ['procedure', 'record', 'metric'])[0])
        self.assertFalse(evidence_gate(4, ['procedure', 'record'])[0])

    def test_highest_gate(self):
        self.assertEqual(highest_gate_satisfied([]), 1)
        self.assertEqual(highest_gate_satisfied(['procedure']), 2)
        self.assertEqual(highest_gate_satisfied(['procedure', 'record']), 3)
        self.assertEqual(highest_gate_satisfied(['procedure', 'record', 'metric']), 4)


class SuggestMlTests(TestCase):
    def test_all_no_is_zero(self):
        self.assertEqual(suggest_ml(['no', None], ['procedure', 'record']), 0)
        self.assertEqual(suggest_ml([], []), 0)

    def test_positive_capped_by_gate(self):
        self.assertEqual(suggest_ml(['yes'], []), 1)
        self.assertEqual(suggest_ml(['partially'], ['procedure']), 2)
        self.assertEqual(suggest_ml(['yes'], ['procedure', 'record', 'metric']), 4)


class AggregateTests(TestCase):
    def _rec(self, rid, achieved, target=None, na=False, phase=1, label='P'):
        return {'requirement_id': rid, 'requirement_label': f'R{rid}',
                'phase_id': phase, 'phase_label': label,
                'ml_achieved': achieved, 'ml_target': target,
                'not_applicable': na, 'compliance_states': ['yes'],
                'kinds_present': ['procedure'], 'rationale': 'r',
                'override_reason': ''}

    def test_mean_min_distribution(self):
        out = aggregate([self._rec(1, 2, 2), self._rec(2, 4, 2)], default_target=2)
        self.assertEqual(out['total']['mean'], 3.0)
        self.assertEqual(out['total']['min'], 2)
        self.assertEqual(out['total']['counts'], {'0': 0, '1': 0, '2': 1, '3': 0, '4': 1})
        self.assertEqual(out['overall_ml_weakest_link'], 2)
        self.assertTrue(out['complete'])
        self.assertEqual(out['total']['pct_at_or_above_target'], 100.0)

    def test_na_excluded(self):
        out = aggregate([self._rec(1, 2, 2), self._rec(2, None, na=True)])
        self.assertEqual(out['total']['applicable'], 1)
        self.assertEqual(out['total']['na'], 1)
        self.assertEqual(out['overall_ml_weakest_link'], 2)
        self.assertTrue(out['complete'])

    def test_incomplete_no_headline(self):
        out = aggregate([self._rec(1, 2, 2), self._rec(2, None, 2)])
        self.assertFalse(out['complete'])
        self.assertIsNone(out['overall_ml_weakest_link'])
        self.assertEqual(out['total']['assessed'], 1)
        self.assertEqual(out['total']['applicable'], 2)

    def test_gaps_sorted(self):
        out = aggregate([self._rec(1, 1, 3), self._rec(2, 2, 2)])
        self.assertEqual([g['gap'] for g in out['gaps']], [-2, 0])

    def test_warnings(self):
        rec = self._rec(1, 3, None)
        rec['compliance_states'] = ['no']
        out = aggregate([rec])
        codes = {w['code'] for w in out['warnings']}
        self.assertIn('ml_no_answers', codes)
        self.assertIn('ml_target_missing', codes)


def _make_hierarchy(label='IEC 62443-2-4 Test', ml_enabled=True):
    tg = ChecklistTypeGroup.objects.create(
        label=label, standard_code='IEC 62443-2-4',
        features={'evidence_upload': True, 'evidence_versioning': True,
                  'ml_enabled': ml_enabled, 'sl_enabled': False})
    st = ChecklistSubtype.objects.create(type_group=tg, label='SP', order=0)
    ph = ChecklistPhaseTemplate.objects.create(subtype=st, label='Function A', order=0)
    req = Requirement.objects.create(phase=ph, code='SP.01.01', kind='br',
                                     re_number=0, title='Staffing', order=0)
    q1 = QuestionTemplate.objects.create(
        phase=ph, requirement=req, ref='SP.01.01-BR-1', title='Q1', text='Q1 text',
        field_types=['compliance'],
        options=[{'label': 'Yes', 'value': 'yes', '_for': 'compliance', 'score': 1.0},
                 {'label': 'Partially', 'value': 'partially', '_for': 'compliance', 'score': 0.5},
                 {'label': 'No', 'value': 'no', '_for': 'compliance', 'score': 0.0},
                 {'label': 'N/A', 'value': 'na', '_for': 'compliance', 'score': None}],
        order=0)
    q2 = QuestionTemplate.objects.create(
        phase=ph, requirement=req, ref='SP.01.01-BR-2', title='Q2', text='Q2 text',
        field_types=['compliance'],
        options=[{'label': 'Yes', 'value': 'yes', '_for': 'compliance', 'score': 1.0},
                 {'label': 'Partially', 'value': 'partially', '_for': 'compliance', 'score': 0.5},
                 {'label': 'No', 'value': 'no', '_for': 'compliance', 'score': 0.0},
                 {'label': 'N/A', 'value': 'na', '_for': 'compliance', 'score': None}],
        order=1)
    return tg, st, ph, req, q1, q2


def _make_user(username, role):
    u = User.objects.create_user(username=username, password='pass12345')
    u.profile.role = role
    u.profile.save(update_fields=['role'])
    return u


class MaturityApiTests(APITestCase):
    def setUp(self):
        self.admin = _make_user('ml_admin', 'admin')
        self.owner = _make_user('ml_owner', 'auditor')
        self.other_auditor = _make_user('ml_other', 'auditor')
        self.viewer = _make_user('ml_viewer', 'viewer')
        _, st, _, self.req, self.q1, self.q2 = _make_hierarchy()
        self.checklist = Checklist.objects.create(
            title='ML audit', client='Acme', author=self.owner,
            date=timezone.now().date(), subtype_obj=st,
            responses={f'{self.q1.pk}_compliance': 'yes',
                       f'{self.q2.pk}_compliance': 'yes'})

    def _evidence(self, kind, qid):
        import tempfile
        from django.core.files.uploadedfile import SimpleUploadedFile
        f = SimpleUploadedFile(f'{kind or "unspec"}.pdf', b'%PDF-1.4 fake',
                               content_type='application/pdf')
        return ChecklistFile.objects.create(
            checklist=self.checklist, question_key=str(qid),
            scope='question', file=f, original_name=f'{kind or "unspec"}.pdf',
            mime_type='application/pdf', size_bytes=12,
            uploaded_by=self.owner, sha256='x', evidence_kind=kind or '')

    def test_get_requires_ml_enabled(self):
        self.checklist.subtype_obj.type_group.features['ml_enabled'] = False
        self.checklist.subtype_obj.type_group.save(update_fields=['features'])
        self.client.force_authenticate(self.owner)
        r = self.client.get(f'/api/checklists/{self.checklist.pk}/maturity/')
        self.assertEqual(r.status_code, 404)

    def test_viewer_cannot_write(self):
        self.client.force_authenticate(self.viewer)
        r = self.client.get(f'/api/checklists/{self.checklist.pk}/maturity/')
        self.assertEqual(r.status_code, 200)
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 1, 'rationale': 'ad hoc done'}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_non_owner_auditor_gets_404(self):
        self.client.force_authenticate(self.other_auditor)
        r = self.client.get(f'/api/checklists/{self.checklist.pk}/maturity/')
        self.assertEqual(r.status_code, 404)
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 1, 'rationale': 'x'}, format='json')
        self.assertEqual(r.status_code, 404)

    def test_gate_rejection_and_override(self):
        self.client.force_authenticate(self.owner)
        # ML2 with no evidence -> 400 naming the missing kind.
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 2, 'rationale': 'we have a procedure (trust us)'},
            format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('Procedure', r.data['detail'])
        # Attach procedure evidence -> gate passes.
        self._evidence('procedure', self.q1.pk)
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 2, 'rationale': 'procedure v3 approved + training records'},
            format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['ml_achieved'], 2)
        # ML3 without a record, with override by the owner -> allowed + logged.
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 3, 'rationale': 'practiced daily',
             'override_reason': 'records in paper archive, digitising next month'},
            format='json')
        self.assertEqual(r.status_code, 200)
        acts = AuditActivity.objects.filter(
            checklist=self.checklist, event='maturity.changed')
        self.assertTrue(acts.exists())
        self.assertTrue(AuditActivity.objects.filter(
            checklist=self.checklist, event='maturity.changed',
            requirement_id=str(self.req.pk)).exists())

    def test_override_forbidden_for_granted_non_owner(self):
        from .models import ChecklistPermission
        ChecklistPermission.objects.create(
            checklist=self.checklist, user=self.other_auditor,
            access_level='edit', granted_by=self.admin)
        self.client.force_authenticate(self.other_auditor)
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 2, 'rationale': 'x', 'override_reason': 'no evidence yet'},
            format='json')
        # Gate fails and actor is not admin/owner -> 403 (not 400).
        self.assertEqual(r.status_code, 403)

    def test_rationale_required_and_na_excludes_level(self):
        self.client.force_authenticate(self.owner)
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 1}, format='json')
        self.assertEqual(r.status_code, 400)
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 1, 'not_applicable': True, 'rationale': 'x'},
            format='json')
        self.assertEqual(r.status_code, 400)

    def test_target_change_logs_event(self):
        self.client.force_authenticate(self.owner)
        r = self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_target': 3, 'rationale': ''}, format='json')
        # No achieved level: rationale not required, target change logged.
        self.assertEqual(r.status_code, 200)
        self.assertTrue(AuditActivity.objects.filter(
            checklist=self.checklist,
            event='maturity.target_changed').exists())

    def test_cache_invalidated_after_write(self):
        self.client.force_authenticate(self.owner)
        before = self.client.get(
            f'/api/checklists/{self.checklist.pk}/assessment/').data
        self.assertIn('maturity', before)
        n_before = len(before['maturity']['requirements'])
        self._evidence('procedure', self.q1.pk)
        self.client.put(
            f'/api/checklists/{self.checklist.pk}/maturity/{self.req.pk}/',
            {'ml_achieved': 2, 'rationale': 'procedure approved'},
            format='json')
        after = self.client.get(
            f'/api/checklists/{self.checklist.pk}/assessment/').data
        got = [r for r in after['maturity']['requirements']
               if str(r['requirement_id']) == str(self.req.pk)]
        self.assertEqual(len(got), n_before)
        self.assertEqual(got[0]['ml_achieved'], 2)

    def test_patch_default_target(self):
        self.client.force_authenticate(self.owner)
        r = self.client.patch(f'/api/checklists/{self.checklist.pk}/',
                              {'ml_target_default': 3}, format='json')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data['ml_target_default'], 3)
        self.assertTrue(AuditActivity.objects.filter(
            checklist=self.checklist,
            event='maturity.target_changed').exists())

    def test_golden_ml_disabled_byte_identical(self):
        """With ML disabled, assess_checklist() has no 'maturity' key and the
        compliance shape is untouched."""
        from .assessment import assess_checklist
        tg, st, ph, req, q1, q2 = _make_hierarchy(label='Golden standard',
                                                  ml_enabled=False)
        cl = Checklist.objects.create(
            title='Golden', client='G', author=self.owner,
            date=timezone.now().date(), subtype_obj=st,
            responses={f'{q1.pk}_compliance': 'yes',
                       f'{q2.pk}_compliance': 'partially'})
        out = assess_checklist(cl)
        self.assertNotIn('maturity', out)
        self.assertEqual(set(out.keys()),
                         {'phases', 'totals', 'distribution', 'findings', 'evidence'})
        # Compliance math unchanged: (1.0 + 0.5) / 2 = 75.0.
        self.assertEqual(out['totals']['compliance_pct'], 75.0)
        blob = json.dumps(out, sort_keys=True, default=str)
        out2 = assess_checklist(cl)
        self.assertEqual(blob, json.dumps(out2, sort_keys=True, default=str))


class FeatureFlagTests(TestCase):
    def test_normalize_defaults_false(self):
        self.assertEqual(normalize_features(None),
                         {'evidence_upload': True, 'evidence_versioning': True,
                          'ml_enabled': False, 'sl_enabled': False})

    def test_legacy_flags_reset_by_migration(self):
        tg = ChecklistTypeGroup.objects.create(
            label='Legacy', features={'ml_enabled': True, 'sl_enabled': True,
                                      'auto_ml': True, 'evidence_upload': True,
                                      'evidence_versioning': True})
        # Simulate migration 0022 logic.
        features = dict(tg.features or {})
        features['ml_enabled'] = False
        features['sl_enabled'] = False
        features.pop('auto_ml', None)
        features.pop('auto_sl', None)
        tg.features = features
        tg.save(update_fields=['features'])
        tg.refresh_from_db()
        self.assertFalse(tg.resolved_features['ml_enabled'])
        self.assertFalse(tg.resolved_features['sl_enabled'])
