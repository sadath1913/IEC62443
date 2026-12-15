"""
Verify email (password-reset) configuration.

    python manage.py email_check
    python manage.py email_check --to you@example.com
    python manage.py email_check --to you@example.com --send

Without --send it only checks connectivity/auth to the SMTP relay
(no mail is delivered). With --send it delivers one test message.

Console/file/locmem backends always pass — they render locally.
"""

from django.conf import settings
from django.core.mail import get_connection, send_mail
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'Verify SMTP settings used for password-reset mail.'

    def add_arguments(self, parser):
        parser.add_argument('--to', default='',
                            help='Recipient for a real test message (requires --send).')
        parser.add_argument('--send', action='store_true',
                            help='Actually deliver a test message to --to.')

    def handle(self, *args, **options):
        self.stdout.write(f"EMAIL_BACKEND : {settings.EMAIL_BACKEND}")
        self.stdout.write(f"EMAIL_HOST    : {settings.EMAIL_HOST}:{settings.EMAIL_PORT}")
        self.stdout.write(f"TLS/SSL       : TLS={settings.EMAIL_USE_TLS} "
                          f"SSL={getattr(settings, 'EMAIL_USE_SSL', False)}")
        user = getattr(settings, 'EMAIL_HOST_USER', '')
        self.stdout.write(f"USERNAME      : {'(set)' if user else '(empty)'} {user}")
        self.stdout.write(f"FROM          : {settings.DEFAULT_FROM_EMAIL}")
        self.stdout.write(f"FRONTEND_URL  : {settings.FRONTEND_URL}")
        self.stdout.write(f"TIMEOUT       : {getattr(settings, 'EMAIL_TIMEOUT', 10)}s")
        self.stdout.write(f"CONFIGURED    : {getattr(settings, 'EMAIL_CONFIGURED', '?')}")
        backend = settings.EMAIL_BACKEND
        if 'console' in backend or 'file' in backend or 'locmem' in backend:
            self.stdout.write(self.style.SUCCESS(
                'OK — development backend: mail is printed, not sent. '
                'Set EMAIL_BACKEND=smtp + EMAIL_HOST/... in backend/.env for real delivery.'))
            if options['send'] and options['to']:
                send_mail('ICAT email check',
                          'This is a test message from `python manage.py email_check`.',
                          settings.DEFAULT_FROM_EMAIL, [options['to']],
                          fail_silently=False)
                self.stdout.write(self.style.SUCCESS(f'test message rendered for {options["to"]}'))
            return

        # SMTP: authenticate + (optionally) send, with the configured timeout.
        try:
            connection = get_connection(timeout=getattr(settings, 'EMAIL_TIMEOUT', 10))
            connection.open()
            self.stdout.write(self.style.SUCCESS(
                f'OK — connected + authenticated to {settings.EMAIL_HOST}:{settings.EMAIL_PORT}'))
            if options['send']:
                if not options['to']:
                    self.stdout.write(self.style.ERROR('--send requires --to you@example.com'))
                    return
                send_mail('ICAT email check',
                          'This is a test message from `python manage.py email_check`.\n'
                          f'Reset codes are entered at {settings.FRONTEND_URL}/login?mode=reset '
                          f'(the code is sent separately, never in the link).',
                          settings.DEFAULT_FROM_EMAIL, [options['to']],
                          fail_silently=False, connection=connection)
                self.stdout.write(self.style.SUCCESS(f'test message sent to {options["to"]}'))
            connection.close()
        except Exception as exc:  # noqa: BLE001
            self.stdout.write(self.style.ERROR(f'FAILED — {exc}'))
            self.stdout.write(
                'Fix: set EMAIL_HOST/EMAIL_PORT/EMAIL_USE_TLS(+USER/PASSWORD) in backend/.env.\n'
                'Gmail: HOST=smtp.gmail.com PORT=587 TLS=1 + 16-char App Password.\n'
                'Port 465: USE_TLS=0 USE_SSL=1. Then re-run with --to you@example.com --send.')
