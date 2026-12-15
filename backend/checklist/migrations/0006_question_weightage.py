from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0005_alter_checklist_checklist_type_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='questiontemplate',
            name='weightage',
            field=models.FloatField(default=1.0),
        ),
    ]
