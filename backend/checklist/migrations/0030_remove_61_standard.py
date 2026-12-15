"""Remove the IEC 62443-6-1 standard (and its starter question bank) from the application.
Existing audits that referenced it are kept (their subtype link is set to NULL)."""
import re
from django.db import migrations


def remove(apps, schema_editor):
    TG = apps.get_model('checklist', 'ChecklistTypeGroup')
    for tg in TG.objects.all():
        if re.search(r'62443[-\s]?6[-\s]?1', f'{tg.standard_code} {tg.label}', re.I) \
                or (tg.standard_code or '').strip() in ('6-1', '6 1'):
            tg.delete()


class Migration(migrations.Migration):
    dependencies = [('checklist', '0029_vapt_hardening')]
    operations = [migrations.RunPython(remove, migrations.RunPython.noop)]
