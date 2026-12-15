"""Reports/imports must still work when no Celery worker is answering."""
import datetime
import tempfile
from unittest import mock

from django.test import override_settings
from rest_framework.test import APITestCase

from .models import BackgroundJob, Checklist
from .tests_governance import mkuser


class NoWorkerFallbackTests(APITestCase):
    def setUp(self):
        self.admin = mkuser('adm', 'admin')
        self.checklist = Checklist.objects.create(title='Fallback audit', client='ACME', author=self.admin,
                                              date=datetime.date(2026, 1, 1))
        self.client.force_authenticate(self.admin)

    def _generate(self, fmt):
        with tempfile.TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            with mock.patch('checklist.jobs.worker_available', return_value=False):
                with self.captureOnCommitCallbacks(execute=True):
                    r = self.client.post('/api/reports/generate/',
                                         {'checklist_id': self.checklist.pk, 'format': fmt}, format='json')
            self.assertEqual(r.status_code, 202, r.content)
            job = BackgroundJob.objects.get(pk=r.json()['id'])
            self.assertEqual(job.status, BackgroundJob.Status.SUCCESS, job.error_message)
            d = self.client.get(f'/api/jobs/{job.pk}/download/')
            self.assertEqual(d.status_code, 200)
            return b''.join(d.streaming_content)

    def test_pdf_report_is_generated_without_a_worker(self):
        self.assertTrue(self._generate('pdf').startswith(b'%PDF'))

    def test_excel_report_is_generated_without_a_worker(self):
        self.assertTrue(self._generate('xlsx').startswith(b'PK'))

    def test_inline_failure_is_recorded_not_left_queued(self):
        with mock.patch('checklist.jobs.worker_available', return_value=False):
            with self.captureOnCommitCallbacks(execute=True):
                from .jobs import enqueue_job
                from .tasks import generate_audit_report_task
                job, _ = enqueue_job(job_type=BackgroundJob.JobType.REPORT_PDF,
                                     task=generate_audit_report_task, operation='x',
                                     task_kwargs={'checklist_id': 999999, 'fmt': 'pdf'})
        job.refresh_from_db()
        self.assertEqual(job.status, BackgroundJob.Status.FAILED)
        self.assertIn('does not exist', job.error_message)
