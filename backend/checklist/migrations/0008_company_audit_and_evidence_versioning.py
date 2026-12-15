import django.db.models.deletion
from django.db import migrations, models


def backfill_companies(apps, schema_editor):
    """Create a Company for every distinct client name already in use and link
    existing audits to it, so no historical data is lost."""
    Company   = apps.get_model('checklist', 'Company')
    Checklist = apps.get_model('checklist', 'Checklist')
    for cl in Checklist.objects.all().iterator():
        name = (cl.client or '').strip()
        if not name:
            continue
        company = Company.objects.filter(name__iexact=name).first()
        if company is None:
            company = Company.objects.create(name=name)
        cl.company = company
        cl.save(update_fields=['company'])


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0007_auth_hardening_and_company'),
    ]

    operations = [
        # ── Audit ↔ Company link + multi-checklist audit grouping ────────────
        migrations.AddField(
            model_name='checklist',
            name='company',
            field=models.ForeignKey(blank=True, null=True,
                                    on_delete=django.db.models.deletion.SET_NULL,
                                    related_name='checklists', to='checklist.company'),
        ),
        migrations.AddField(
            model_name='checklist',
            name='audit_group',
            field=models.UUIDField(blank=True, db_index=True, null=True),
        ),

        # ── Evidence integrity & versioning ──────────────────────────────────
        migrations.AddField(
            model_name='checklistfile',
            name='sha256',
            field=models.CharField(blank=True, db_index=True, max_length=64),
        ),
        migrations.AddField(
            model_name='checklistfile',
            name='version',
            field=models.PositiveIntegerField(default=1),
        ),
        migrations.AddField(
            model_name='checklistfile',
            name='is_current',
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name='checklistfile',
            name='replaces',
            field=models.ForeignKey(blank=True, null=True,
                                    on_delete=django.db.models.deletion.SET_NULL,
                                    related_name='superseded_by', to='checklist.checklistfile'),
        ),
        migrations.AlterModelOptions(
            name='checklistfile',
            options={'ordering': ['-uploaded_at']},
        ),
        migrations.AddIndex(
            model_name='checklistfile',
            index=models.Index(fields=['checklist', 'question_key'],
                               name='checklist_c_checkli_9f1c1c_idx'),
        ),
        migrations.RunPython(backfill_companies, noop),
    ]
