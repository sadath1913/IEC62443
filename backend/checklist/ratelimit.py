"""
checklist/ratelimit.py — database-backed rate limiting / temporary blocks for the UNAUTHENTICATED endpoints.

Why the database (not the cache): the counters must be shared by every gunicorn worker, must survive a Redis
outage and must be atomic. A fixed window is used:

    hit(key, threshold=5, window=600)   -> counts one event; when the count reaches ``threshold`` inside the
                                           window the key is BLOCKED for ``block`` seconds (default = window).
    blocked_for(key)                    -> seconds left on an active block (0 = not blocked). Read-only.
    clear(key)                          -> forget the key (e.g. after a successful sign-in).

Keys never contain raw user input: identifiers are hashed (see ``key()``), so attacker-chosen strings can neither
bloat the table nor inject anything.
"""
import hashlib
import random
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import AuthThrottle


def key(scope, value):
    """Stable, bounded key for ``scope`` (e.g. 'login:user') and an arbitrary identifier."""
    digest = hashlib.sha256(str(value).strip().lower().encode('utf-8')).hexdigest()[:40]
    return f'{scope}:{digest}'


def rate(setting_name, default):
    """(threshold, window_seconds) from settings, e.g. AUTH_RATE_LOGIN_PER_IP = (20, 600)."""
    value = getattr(settings, setting_name, default)
    return (int(value[0]), int(value[1]))


def blocked_for(k):
    """Seconds remaining on an active block for ``k`` (0 when not blocked)."""
    row = AuthThrottle.objects.filter(key=k).only('blocked_until').first()
    if row and row.blocked_until:
        remaining = (row.blocked_until - timezone.now()).total_seconds()
        if remaining > 0:
            return int(remaining) + 1
    return 0


def hit(k, *, threshold, window, block=None):
    """Count one event for ``k``. Returns the seconds the key is (now) blocked for, or 0."""
    block = int(block or window)
    now = timezone.now()
    for attempt in (1, 2):
        try:
            with transaction.atomic():
                row, _ = AuthThrottle.objects.select_for_update().get_or_create(
                    key=k, defaults={'count': 0, 'window_start': now})
                if row.blocked_until and row.blocked_until > now:
                    return int((row.blocked_until - now).total_seconds()) + 1
                if now - row.window_start > timedelta(seconds=window):
                    row.count, row.window_start, row.blocked_until = 0, now, None
                row.count += 1
                if row.count >= threshold:
                    row.blocked_until = now + timedelta(seconds=block)
                    row.count = 0
                    row.window_start = now
                row.save()
                remaining = int((row.blocked_until - now).total_seconds()) + 1 if (
                    row.blocked_until and row.blocked_until > now) else 0
                break
        except IntegrityError:      # two first requests raced to create the row — retry once
            if attempt == 2:
                raise
    if random.random() < 0.01:      # opportunistic clean-up (keeps the table tiny)
        purge()
    return remaining


def clear(k):
    AuthThrottle.objects.filter(key=k).delete()


def purge():
    cutoff = timezone.now() - timedelta(days=1)
    AuthThrottle.objects.filter(updated_at__lt=cutoff).exclude(blocked_until__gt=timezone.now()).delete()
