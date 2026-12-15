# Generated for evidence mapping-note audit trail (who/when edited).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0017_delete_captchachallenge'),
    ]

    operations = [
        migrations.AlterField(
            model_name='auditactivity',
            name='event',
            field=models.CharField(choices=[('audit.created', 'Audit created'), ('audit.updated', 'Audit updated'), ('audit.completed', 'Audit completed'), ('audit.reopened', 'Audit reopened'), ('audit.deleted', 'Audit deleted'), ('response.changed', 'Response changed'), ('compliance.changed', 'Compliance status changed'), ('note.changed', 'Question note changed'), ('question.added', 'Question template added'), ('question.updated', 'Question template updated'), ('question.deleted', 'Question template deleted'), ('evidence.uploaded', 'Evidence uploaded'), ('evidence.versioned', 'Evidence version updated'), ('evidence.deleted', 'Evidence deleted'), ('evidence.restored', 'Evidence restored'), ('evidence.mapped', 'Evidence mapped to question'), ('evidence.unmapped', 'Evidence unmapped from question'), ('evidence.note_changed', 'Evidence mapping note updated'), ('permission.granted', 'Permission granted'), ('permission.revoked', 'Permission revoked'), ('requirement.added', 'Requirement added'), ('requirement.updated', 'Requirement updated'), ('requirement.deleted', 'Requirement deleted'), ('report.generated', 'Report generated')], db_index=True, max_length=32),
        ),
    ]
