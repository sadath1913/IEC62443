from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0002_types_permissions_history'),
    ]

    operations = [
        # Scoring field on QuestionTemplate
        migrations.AddField(
            model_name='questiontemplate',
            name='max_score',
            field=models.PositiveIntegerField(default=0),
        ),

        # File config fields on QuestionTemplate
        migrations.AddField(
            model_name='questiontemplate',
            name='file_required',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='questiontemplate',
            name='allowed_types',
            field=models.JSONField(default=list),
        ),
        migrations.AddField(
            model_name='questiontemplate',
            name='max_file_size_mb',
            field=models.PositiveIntegerField(default=10),
        ),
        migrations.AddField(
            model_name='questiontemplate',
            name='max_files',
            field=models.PositiveIntegerField(default=5),
        ),

        # scope on ChecklistFile
        migrations.AddField(
            model_name='checklistfile',
            name='scope',
            field=models.CharField(
                choices=[
                    ('question',  'Linked to a question'),
                    ('phase',     'Linked to a phase'),
                    ('checklist', 'Linked to entire checklist'),
                ],
                default='question',
                max_length=20,
            ),
        ),
    ]
