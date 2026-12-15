# Generated to fix 500 on IEC 62443-2-1 template import.
# Long Requirement IDs (e.g. "NET 1.2 (Documentation of zones and network
# zone interconnections)", 66 chars) overflowed code(60) and derived
# ref "{code}-{BR|REn}-{n}" overflowed ref(50).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0018_evidence_note_changed'),
    ]

    operations = [
        migrations.AlterField(
            model_name='requirement',
            name='code',
            field=models.CharField(blank=True, max_length=128),
        ),
        migrations.AlterField(
            model_name='questiontemplate',
            name='ref',
            field=models.CharField(blank=True, max_length=128),
        ),
    ]
