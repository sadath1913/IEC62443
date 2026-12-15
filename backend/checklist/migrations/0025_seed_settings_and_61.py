"""Seed the SystemSettings singleton and register an (empty) IEC 62443-6-1
standard so Admins can import its question bank. No licensed content is added."""
from django.db import migrations


def seed(apps, schema_editor):
    SystemSettings = apps.get_model('checklist', 'SystemSettings')
    SystemSettings.objects.get_or_create(pk=1, defaults={'lockout_minutes': 30, 'idle_timeout_minutes': 30})
    TypeGroup = apps.get_model('checklist', 'ChecklistTypeGroup')
    import re
    for tg in TypeGroup.objects.all().iterator():
        if re.search(r'62443[-\s]?6[-\s]?1', f'{tg.standard_code} {tg.label}', re.I):
            return
    TypeGroup.objects.create(label='IEC 62443-6-1', standard_code='IEC 62443-6-1',
                             features={'evidence_upload': True, 'evidence_versioning': True,
                                       'ml_enabled': True, 'sl_enabled': False},
                             is_builtin=False)


class Migration(migrations.Migration):
    dependencies = [('checklist', '0024_governance_settings_findings_archive')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
