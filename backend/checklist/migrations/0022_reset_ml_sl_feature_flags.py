"""Phase 1 (ML): reset legacy ML/SL feature flags explicitly.

Migration 0009 seeded ``features.ml_enabled`` / ``sl_enabled`` (2-4-type
standards -> ML on, everything else -> SL on). Those values must not be
trusted: re-enabling the keys in normalize_features() would otherwise
silently switch features on for existing standards. Every standard ends
up with both flags set deliberately to False here; enable them from the
UI (TypeBuilder / EditChecklistType) per standard.

Reversible: reverse re-applies the same explicit-False state.
"""

from django.db import migrations


def reset_flags(apps, schema_editor):
    TypeGroup = apps.get_model('checklist', 'ChecklistTypeGroup')
    for tg in TypeGroup.objects.all().iterator():
        features = dict(tg.features or {})
        features['ml_enabled'] = False
        features['sl_enabled'] = False
        # Drop retired auto_* keys if present.
        features.pop('auto_ml', None)
        features.pop('auto_sl', None)
        # Keep evidence flags with safe defaults.
        features.setdefault('evidence_upload', True)
        features.setdefault('evidence_versioning', True)
        tg.features = features
        tg.save(update_fields=['features'])


class Migration(migrations.Migration):

    dependencies = [
        ('checklist', '0021_checklist_ml_target_default_and_more'),
    ]

    operations = [
        migrations.RunPython(reset_flags, reset_flags),
    ]
