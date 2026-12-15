"""
Full backup of audits + files in one command.

    python manage.py backup
    python manage.py backup --dest /path/to/backups
    python manage.py backup --skip-media
    python manage.py backup --skip-db
    python manage.py backup --no-fallback   # fail if pg_dump is unavailable

Produces a timestamped folder:

    backups/icat-backup-<YYYYMMDD-HHMMSS>/
        database.dump   PostgreSQL custom-format dump (pg_dump -F c), or
        database.json   Django dumpdata fallback when pg_dump is missing
        media.tgz       MEDIA_ROOT archive (evidence uploads + reports)
        manifest.json   timestamp, row counts, SHA-256 of each artefact

Restore with the procedure in DOCKER_DEPLOY.md §8
(pg_restore for database.dump, loaddata for database.json,
`tar xzf media.tgz -C backend` for media.tgz).

Notes:
  * The database and media/ are captured together so they can never drift
    apart (a DB-only restore is what causes "file not found" dead links).
  * The DB password is passed via the PGPASSWORD environment variable and is
    never printed, logged, or written into any artefact.
  * In Docker run this inside the api container, then copy the folder out
    (see DOCKER_DEPLOY.md) — /app/backups is not volume-mounted by default.
"""

import hashlib
import json
import os
import shutil
import subprocess
import tarfile
from datetime import datetime, timezone

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = 'Back up the database and uploaded media into one timestamped folder.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dest', default='',
            help='Parent folder for timestamped backups '
                 '(default: <backend>/backups).')
        parser.add_argument(
            '--skip-db', action='store_true',
            help='Skip the database dump (media only).')
        parser.add_argument(
            '--skip-media', action='store_true',
            help='Skip the media archive (database only).')
        parser.add_argument(
            '--trigger', default='manual', choices=['manual', 'nightly'],
            help='Recorded on the BackupRun row (drives the 30-day success rate).')
        parser.add_argument(
            '--no-fallback', action='store_true',
            help='Fail instead of falling back to dumpdata when '
                 'pg_dump is unavailable.')

    # ── helpers ──────────────────────────────────────────────────────

    @staticmethod
    def _sha256(path):
        digest = hashlib.sha256()
        with open(path, 'rb') as fh:
            for chunk in iter(lambda: fh.read(1024 * 1024), b''):
                digest.update(chunk)
        return digest.hexdigest()

    def _dump_postgres(self, dump_path):
        """pg_dump custom-format dump. Raises CommandError on failure."""
        db = settings.DATABASES['default']
        cmd = [
            'pg_dump',
            '-h', str(db.get('HOST') or 'localhost'),
            '-p', str(db.get('PORT') or '5432'),
            '-U', str(db.get('USER') or ''),
            '-d', str(db.get('NAME') or ''),
            '-F', 'c',
            '-f', str(dump_path),
        ]
        env = dict(os.environ)
        if db.get('PASSWORD'):
            env['PGPASSWORD'] = db['PASSWORD']
        if db.get('OPTIONS', {}).get('sslmode'):
            env.setdefault('PGSSLMODE', db['OPTIONS']['sslmode'])
        try:
            proc = subprocess.run(
                cmd, env=env, capture_output=True, text=True, timeout=600)
        except subprocess.TimeoutExpired:
            raise CommandError('pg_dump timed out after 10 minutes.')
        if proc.returncode != 0:
            # pg_dump errors never contain the password (it travels via env).
            detail = (proc.stderr or '').strip().splitlines()
            raise CommandError(
                'pg_dump failed: ' + (' '.join(detail[-3:]) or 'unknown error'))
        try:
            ver = subprocess.run(
                ['pg_dump', '--version'], capture_output=True,
                text=True, timeout=30).stdout.strip()
        except Exception:  # noqa: BLE001
            ver = ''
        return ver

    def _dump_django(self, dump_path):
        """Pure-Python fallback: full dumpdata JSON (restored via loaddata)."""
        with open(dump_path, 'w', encoding='utf-8') as fh:
            call_command('dumpdata', stdout=fh, verbosity=0)

    def _archive_media(self, archive_path):
        media_root = str(settings.MEDIA_ROOT)
        if not os.path.isdir(media_root):
            raise CommandError(f'MEDIA_ROOT does not exist: {media_root}')
        with tarfile.open(archive_path, 'w:gz') as tar:
            tar.add(media_root, arcname='media')

    # ── main ─────────────────────────────────────────────────────────

    def handle(self, *args, **options):
        """Run the backup and record a BackupRun row (success / failure) so the
        rolling 30-day backup success rate (NFR-15) can be reported."""
        from django.utils import timezone as _tz

        from checklist.models import BackupRun
        run = BackupRun.objects.create(trigger=options.get('trigger') or 'manual')
        try:
            out = self._do_backup(*args, **options)
        except BaseException as exc:                    # noqa: BLE001 — record then re-raise
            run.status, run.error = BackupRun.Status.FAILED, str(exc)[:2000]
            run.finished_at = _tz.now()
            run.save()
            raise
        path = out or ''
        run.status, run.path, run.finished_at = BackupRun.Status.OK, path, _tz.now()
        try:
            run.size_bytes = sum(os.path.getsize(os.path.join(path, f)) for f in os.listdir(path))
        except OSError:
            pass
        run.save()

    def _do_backup(self, *args, **options):
        if options['skip_db'] and options['skip_media']:
            raise CommandError('Nothing to do: both --skip-db and --skip-media given.')

        base_dir = settings.BASE_DIR
        parent = options['dest'] or os.path.join(str(base_dir), 'backups')
        parent = os.path.abspath(parent)

        # Never archive the destination into itself.
        media_root = os.path.realpath(str(settings.MEDIA_ROOT))
        if os.path.realpath(parent) == media_root or \
                os.path.realpath(parent).startswith(media_root + os.sep):
            raise CommandError(
                f'--dest ({parent}) must not live inside MEDIA_ROOT ({media_root}): '
                'the media archive would try to swallow the backup itself.')

        stamp = datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')
        out_dir = os.path.join(parent, f'icat-backup-{stamp}')
        os.makedirs(out_dir, exist_ok=False)

        artefacts = []
        db_method = ''
        db_version_note = ''
        try:
            # ── Database ───────────────────────────────────────────
            if not options['skip_db']:
                db = settings.DATABASES['default']
                self.stdout.write(
                    f"Database  : {db.get('USER')}@{db.get('HOST')}:{db.get('PORT')}/"
                    f"{db.get('NAME')} (password hidden)")
                if shutil.which('pg_dump'):
                    dump_path = os.path.join(out_dir, 'database.dump')
                    db_version_note = self._dump_postgres(dump_path)
                    db_method = 'pg_dump -F c'
                elif options['no_fallback']:
                    raise CommandError(
                        'pg_dump not found on PATH and --no-fallback was given. '
                        'Install postgresql-client or drop --no-fallback to use '
                        'the dumpdata fallback.')
                else:
                    dump_path = os.path.join(out_dir, 'database.json')
                    self.stdout.write(self.style.WARNING(
                        'pg_dump not found — falling back to dumpdata JSON '
                        '(slower; restore with `manage.py loaddata`).'))
                    self._dump_django(dump_path)
                    db_method = 'dumpdata json'
                artefacts.append(dump_path)
                self.stdout.write(f'  → {os.path.basename(dump_path)}')

            # ── Media ──────────────────────────────────────────────
            if not options['skip_media']:
                archive_path = os.path.join(out_dir, 'media.tgz')
                self.stdout.write(f'Media     : {settings.MEDIA_ROOT}')
                self._archive_media(archive_path)
                artefacts.append(archive_path)
                self.stdout.write('  → media.tgz')
        except Exception:
            # Never leave a half-written backup behind looking complete.
            shutil.rmtree(out_dir, ignore_errors=True)
            raise

        # ── Manifest ───────────────────────────────────────────────
        from django.contrib.auth.models import User

        from checklist.models import Checklist, ChecklistFile

        db = settings.DATABASES['default']
        manifest = {
            'created_at': datetime.now(timezone.utc).isoformat(),
            'db': {
                'method': db_method or 'skipped',
                'tool_version': db_version_note,
                'name': db.get('NAME'),
                'host': db.get('HOST'),
                'port': str(db.get('PORT')),
                'user': db.get('USER'),
            },
            'counts': {
                'audits': Checklist.objects.count(),
                'evidence_files': ChecklistFile.objects.count(),
                'users': User.objects.count(),
            },
            'files': [
                {'name': os.path.basename(p),
                 'size_bytes': os.path.getsize(p),
                 'sha256': self._sha256(p)}
                for p in artefacts
            ],
        }
        manifest_path = os.path.join(out_dir, 'manifest.json')
        with open(manifest_path, 'w', encoding='utf-8') as fh:
            json.dump(manifest, fh, indent=2)

        self.stdout.write(self.style.SUCCESS(f'Backup complete: {out_dir}'))
        return out_dir
        for entry in manifest['files']:
            self.stdout.write(
                f"  {entry['name']}  ({entry['size_bytes']} bytes)  "
                f"sha256:{entry['sha256'][:16]}…")
