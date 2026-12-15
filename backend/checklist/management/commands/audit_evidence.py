"""Audit evidence storage against the database.

Lists ChecklistFile rows whose bytes are missing from MEDIA_ROOT
(or optionally deletes those unrecoverable orphan rows):

    python manage.py audit_evidence
    python manage.py audit_evidence --delete-missing
"""
from django.core.management.base import BaseCommand

from checklist.models import ChecklistFile


class Command(BaseCommand):
    help = 'List evidence rows whose files are missing from storage.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--delete-missing', action='store_true',
            help='Delete orphan rows whose file bytes are gone from disk.',
        )

    def handle(self, *args, **options):
        missing = []
        total = 0
        for row in ChecklistFile.objects.select_related('checklist').order_by('id'):
            total += 1
            name = row.file.name if row.file else ''
            if not name or not row.file.storage.exists(name):
                missing.append(row)

        if not missing:
            self.stdout.write(self.style.SUCCESS(
                f'OK: all {total} evidence file(s) present on disk.'))
            return

        self.stdout.write(self.style.WARNING(
            f'{len(missing)} of {total} evidence file(s) missing from disk:'))
        for row in missing:
            self.stdout.write(
                f'  id={row.pk} checklist={row.checklist_id} '
                f'q={row.question_key} name={row.original_name!r} '
                f'stored_as={row.file.name if row.file else "<none>"}')

        if options['delete_missing']:
            ids = [r.pk for r in missing]
            deleted, _ = ChecklistFile.objects.filter(pk__in=ids).delete()
            self.stdout.write(self.style.SUCCESS(
                f'Deleted {deleted} orphan row(s). Re-upload the files to restore them.'))
        else:
            self.stdout.write(
                'Re-run with --delete-missing to remove these orphan rows '
                '(files must then be re-uploaded).')
