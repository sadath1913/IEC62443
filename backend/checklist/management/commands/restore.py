"""Restore a backup made by `manage.py backup` (NFR-15 restore capability).

    python manage.py restore backups/icat-backup-20261009-020000            # dry run: verifies hashes
    python manage.py restore backups/icat-backup-20261009-020000 --confirm  # performs the restore

Steps: (1) verify every artefact's SHA-256 against manifest.json, (2) restore the
database (pg_restore for database.dump, loaddata for database.json), (3) unpack
media.tgz into MEDIA_ROOT. Evidence files are AES-256 encrypted — keep
EVIDENCE_ENCRYPTION_KEY (and SECRET_KEY) from the original environment.
"""
import hashlib
import json
import os
import shutil
import subprocess
import tarfile

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError


def _sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest()


class Command(BaseCommand):
    help = 'Verify and restore a backup folder created by `manage.py backup`.'

    def add_arguments(self, parser):
        parser.add_argument('folder', help='Path to an icat-backup-* folder.')
        parser.add_argument('--confirm', action='store_true',
                            help='Actually restore (default is a verify-only dry run).')

    def handle(self, *args, **opts):
        folder = os.path.abspath(opts['folder'])
        manifest_path = os.path.join(folder, 'manifest.json')
        if not os.path.isfile(manifest_path):
            raise CommandError(f'manifest.json not found in {folder}')
        with open(manifest_path, encoding='utf-8') as fh:
            manifest = json.load(fh)
        for item in manifest.get('files', []):
            path = os.path.join(folder, item['name'])
            if not os.path.isfile(path):
                raise CommandError(f'Missing artefact: {item["name"]}')
            if _sha256(path) != item['sha256']:
                raise CommandError(f'HASH MISMATCH for {item["name"]} — backup is corrupt, not restoring.')
            self.stdout.write(f'  verified {item["name"]}')
        self.stdout.write(self.style.SUCCESS('Backup integrity verified.'))
        if not opts['confirm']:
            self.stdout.write('Dry run only. Re-run with --confirm to restore.')
            return

        dump = os.path.join(folder, 'database.dump')
        js = os.path.join(folder, 'database.json')
        if os.path.isfile(dump):
            db = settings.DATABASES['default']
            if not shutil.which('pg_restore'):
                raise CommandError('pg_restore not found on PATH.')
            env = dict(os.environ, PGPASSWORD=str(db.get('PASSWORD') or ''))
            cmd = ['pg_restore', '--clean', '--if-exists', '--no-owner', '-h', str(db.get('HOST')),
                   '-p', str(db.get('PORT')), '-U', str(db.get('USER')), '-d', str(db.get('NAME')), dump]
            res = subprocess.run(cmd, env=env, capture_output=True, text=True)
            if res.returncode not in (0, 1):            # 1 = warnings (e.g. missing objects on --clean)
                raise CommandError(f'pg_restore failed: {res.stderr[:500]}')
            self.stdout.write('  database restored (pg_restore)')
        elif os.path.isfile(js):
            call_command('loaddata', js)
            self.stdout.write('  database restored (loaddata)')
        media = os.path.join(folder, 'media.tgz')
        if os.path.isfile(media):
            # The archive stores the media folder under the arcname "media".
            parent = os.path.realpath(os.path.dirname(str(settings.MEDIA_ROOT).rstrip(os.sep)))
            with tarfile.open(media, 'r:gz') as tar:
                for m in tar.getmembers():                # block path traversal
                    if not os.path.realpath(os.path.join(parent, m.name)).startswith(parent + os.sep):
                        raise CommandError(f'Unsafe path in archive: {m.name}')
                tar.extractall(parent)
            self.stdout.write('  media restored')
        self.stdout.write(self.style.SUCCESS('Restore complete.'))
