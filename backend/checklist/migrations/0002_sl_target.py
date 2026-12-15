from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0001_initial'),
    ]

    operations = [
        # Subtype-level SL-T
        migrations.AddField(
            model_name='checklistsubtype',
            name='sl_target',
            field=models.SmallIntegerField(
                blank=True, null=True,
                help_text='IEC 62443 SL-T for this subtype/zone (1-4, or null = not set)'
            ),
        ),
        # Phase-level SL-T
        migrations.AddField(
            model_name='checklistphasetemplate',
            name='sl_target',
            field=models.SmallIntegerField(
                blank=True, null=True,
                help_text='IEC 62443 SL-T override for this phase (inherits subtype SL-T if null)'
            ),
        ),
        # Question-level SL-T
        migrations.AddField(
            model_name='questiontemplate',
            name='sl_target',
            field=models.SmallIntegerField(
                blank=True, null=True,
                help_text='IEC 62443 SL-T for this question (inherits phase SL-T if null)'
            ),
        ),
    ]
