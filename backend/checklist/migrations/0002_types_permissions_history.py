from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [

        # ── ChecklistTypeGroup ───────────────────────────────────
        migrations.CreateModel(
            name='ChecklistTypeGroup',
            fields=[
                ('id',         models.BigAutoField(auto_created=True, primary_key=True)),
                ('label',      models.CharField(max_length=200)),
                ('is_builtin', models.BooleanField(default=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(
                    null=True, blank=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='created_types',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={'ordering': ['is_builtin', 'label']},
        ),

        # ── ChecklistSubtype ─────────────────────────────────────
        migrations.CreateModel(
            name='ChecklistSubtype',
            fields=[
                ('id',         models.BigAutoField(auto_created=True, primary_key=True)),
                ('label',      models.CharField(max_length=200)),
                ('order',      models.PositiveIntegerField(default=0)),
                ('type_group', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='subtypes',
                    to='checklist.checklisttypegroup',
                )),
            ],
            options={'ordering': ['order', 'id']},
        ),

        # ── ChecklistPhaseTemplate ───────────────────────────────
        migrations.CreateModel(
            name='ChecklistPhaseTemplate',
            fields=[
                ('id',      models.BigAutoField(auto_created=True, primary_key=True)),
                ('label',   models.CharField(max_length=200)),
                ('order',   models.PositiveIntegerField(default=0)),
                ('subtype', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='phases',
                    to='checklist.checklistsubtype',
                )),
            ],
            options={'ordering': ['order', 'id']},
        ),

        # ── QuestionTemplate ─────────────────────────────────────
        migrations.CreateModel(
            name='QuestionTemplate',
            fields=[
                ('id',          models.BigAutoField(auto_created=True, primary_key=True)),
                ('ref',         models.CharField(max_length=50, blank=True)),
                ('title',       models.CharField(max_length=300)),
                ('text',        models.TextField()),
                ('field_types', models.JSONField(default=list)),
                ('options',     models.JSONField(default=list)),
                ('placeholder', models.CharField(max_length=500, blank=True)),
                ('required',    models.BooleanField(default=False)),
                ('order',       models.PositiveIntegerField(default=0)),
                ('phase',       models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='questions',
                    to='checklist.checklistphasetemplate',
                )),
            ],
            options={'ordering': ['order', 'id']},
        ),

        # ── Add subtype_obj FK to Checklist ──────────────────────
        migrations.AddField(
            model_name='checklist',
            name='subtype_obj',
            field=models.ForeignKey(
                null=True, blank=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='checklists',
                to='checklist.checklistsubtype',
            ),
        ),

        # ── ChecklistFile ────────────────────────────────────────
        migrations.CreateModel(
            name='ChecklistFile',
            fields=[
                ('id',            models.BigAutoField(auto_created=True, primary_key=True)),
                ('question_key',  models.CharField(max_length=300)),
                ('file',          models.FileField(upload_to='checklist_files/%Y/%m/')),
                ('original_name', models.CharField(max_length=500)),
                ('mime_type',     models.CharField(max_length=200, blank=True)),
                ('size_bytes',    models.PositiveBigIntegerField(default=0)),
                ('uploaded_at',   models.DateTimeField(auto_now_add=True)),
                ('checklist', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='files',
                    to='checklist.checklist',
                )),
                ('uploaded_by', models.ForeignKey(
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
        ),

        # ── ChecklistPermission ──────────────────────────────────
        migrations.CreateModel(
            name='ChecklistPermission',
            fields=[
                ('id',           models.BigAutoField(auto_created=True, primary_key=True)),
                ('access_level', models.CharField(
                    max_length=10,
                    choices=[('view', 'Can View'), ('edit', 'Can Edit')],
                    default='view',
                )),
                ('granted_at', models.DateTimeField(auto_now_add=True)),
                ('checklist', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='permissions',
                    to='checklist.checklist',
                )),
                ('user', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='checklist_permissions',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('granted_by', models.ForeignKey(
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='granted_permissions',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={'unique_together': {('checklist', 'user')}},
        ),

        # ── ChecklistRevision ────────────────────────────────────
        migrations.CreateModel(
            name='ChecklistRevision',
            fields=[
                ('id',                 models.BigAutoField(auto_created=True, primary_key=True)),
                ('edited_at',          models.DateTimeField(auto_now_add=True)),
                ('responses_snapshot', models.JSONField()),
                ('is_complete',        models.BooleanField(default=False)),
                ('note',               models.CharField(max_length=300, blank=True)),
                ('checklist', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='revisions',
                    to='checklist.checklist',
                )),
                ('edited_by', models.ForeignKey(
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={'ordering': ['-edited_at']},
        ),
    ]
