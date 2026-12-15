from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('checklist', '0011_question_guidance_evidence'),
    ]

    operations = [
        migrations.CreateModel(
            name='BackgroundJob',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True,
                                           serialize=False, verbose_name='ID')),
                ('task_id', models.CharField(blank=True, db_index=True, max_length=64)),
                ('job_type', models.CharField(choices=[
                    ('report_pdf', 'Assessment report (PDF)'),
                    ('report_csv', 'Assessment report (CSV)'),
                    ('checklist_import', 'Checklist template import'),
                    ('assessment_recalc', 'Assessment recalculation'),
                    ('evidence_process', 'Evidence processing'),
                    ('notification', 'Notification delivery'),
                    ('maintenance', 'Maintenance job'),
                ], db_index=True, max_length=32)),
                ('status', models.CharField(choices=[
                    ('QUEUED', 'Queued'), ('STARTED', 'Started'), ('RETRY', 'Retrying'),
                    ('SUCCESS', 'Success'), ('FAILED', 'Failed'),
                ], db_index=True, default='QUEUED', max_length=16)),
                ('operation', models.CharField(blank=True, max_length=200)),
                ('parameters', models.JSONField(blank=True, default=dict)),
                ('progress', models.PositiveSmallIntegerField(default=0)),
                ('progress_note', models.CharField(blank=True, max_length=200)),
                ('result_reference', models.CharField(blank=True, max_length=500)),
                ('result_meta', models.JSONField(blank=True, default=dict)),
                ('error_message', models.TextField(blank=True)),
                ('retries', models.PositiveSmallIntegerField(default=0)),
                ('worker', models.CharField(blank=True, max_length=200)),
                ('dedupe_key', models.CharField(blank=True, db_index=True, max_length=200)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('started_at', models.DateTimeField(blank=True, null=True)),
                ('completed_at', models.DateTimeField(blank=True, null=True)),
                ('checklist', models.ForeignKey(blank=True, null=True,
                                                on_delete=django.db.models.deletion.SET_NULL,
                                                related_name='background_jobs',
                                                to='checklist.checklist')),
                ('requested_by', models.ForeignKey(blank=True, null=True,
                                                   on_delete=django.db.models.deletion.SET_NULL,
                                                   related_name='background_jobs',
                                                   to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='backgroundjob',
            index=models.Index(fields=['job_type', 'status'],
                               name='checklist_job_type_status_idx'),
        ),
    ]
