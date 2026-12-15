# Allow empty BR/RE kind (hidden in the app, no default BR).
# Empty cells or a missing BR/RE column now store kind='' instead of 'br'.
# Existing br/re rows are untouched.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0019_requirement_code_question_ref_lengths'),
    ]

    operations = [
        migrations.AlterField(
            model_name='requirement',
            name='kind',
            field=models.CharField(
                blank=True,
                choices=[('', 'Not applicable'), ('br', 'Base Requirement'), ('re', 'Requirement Enhancement')],
                default='',
                max_length=4,
            ),
        ),
    ]
