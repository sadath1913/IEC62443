"""
checklist/tasks/notifications.py — e-mail / notification delivery.

Delivery is retried with backoff because SMTP failures are usually transient.
Credentials come from Django settings/environment inside the worker — never
from task arguments. Recipients are resolved from user ids, so no personal data
is embedded in broker messages beyond the address needed at send time.
"""

from __future__ import annotations

import logging

from django.conf import settings
from django.contrib.auth.models import User
from django.core.mail import send_mail

from ..jobs import mark_success
from .base import audit_task, progress

logger = logging.getLogger('checklist.tasks.notifications')


@audit_task(name='checklist.notifications.send', max_retries=5, retry_backoff=30)
def send_notification_task(self, *, job_id=None, user_ids=None, subject='',
                           body='', reason=''):
    recipients = list(
        User.objects.filter(pk__in=list(user_ids or []))
        .exclude(email='')
        .values_list('email', flat=True)
    )
    progress(job_id, 40, f'{len(recipients)} recipient(s)')

    sent = 0
    if recipients:
        sent = send_mail(
            subject=subject[:200],
            message=body,
            from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', None),
            recipient_list=recipients,
            fail_silently=False,
        )

    if job_id:
        mark_success(job_id, result_meta={'recipients': len(recipients), 'sent': sent,
                                         'reason': reason},
                     note='Notification delivered')
    logger.info('notification sent reason=%s recipients=%s sent=%s', reason, len(recipients), sent)
    return {'ok': True, 'recipients': len(recipients), 'sent': sent}
