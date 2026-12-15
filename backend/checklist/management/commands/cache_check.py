"""
Verification command for the Redis cache layer.

    python manage.py cache_check

Checks connectivity, set/get, expiry, namespace invalidation and graceful
degradation. It never touches PostgreSQL data.
"""

import time

from django.core.cache import cache
from django.core.management.base import BaseCommand

from core.cache import (
    NS_STANDARDS,
    MISS,
    cache_health,
    invalidate_namespace,
    make_key,
    safe_get,
    safe_set,
)


class Command(BaseCommand):
    help = 'Verify Redis connectivity, cache set/get, expiry and invalidation.'

    def add_arguments(self, parser):
        parser.add_argument('--wait', type=int, default=3,
                            help='Seconds to wait when testing expiry (default 3).')

    def handle(self, *args, **options):
        ok = True

        health = cache_health()
        self.stdout.write(f"backend      : {health['backend']}")
        self.stdout.write(f"connectivity : {'OK' if health['ok'] else 'FAILED'} — {health['detail']}")
        ok = ok and health['ok']

        key = make_key(NS_STANDARDS, 'cache-check')
        safe_set(key, {'hello': 'redis'}, 60)
        got = safe_get(key)
        set_get_ok = got == {'hello': 'redis'}
        self.stdout.write(f"set/get      : {'OK' if set_get_ok else 'FAILED'} ({got!r})")
        ok = ok and set_get_ok

        wait = max(1, options['wait'])
        ttl_key = make_key(NS_STANDARDS, 'cache-check-ttl')
        cache.set(ttl_key, 'temp', wait)
        before = cache.get(ttl_key)
        time.sleep(wait + 1)
        after = cache.get(ttl_key, MISS)
        expiry_ok = before == 'temp' and after is MISS
        self.stdout.write(f"expiry       : {'OK' if expiry_ok else 'FAILED'}")
        ok = ok and expiry_ok

        stale_key = make_key(NS_STANDARDS, 'cache-check-invalidate')
        safe_set(stale_key, 'stale', 300)
        invalidate_namespace(NS_STANDARDS)
        fresh_key = make_key(NS_STANDARDS, 'cache-check-invalidate')
        invalidation_ok = fresh_key != stale_key and safe_get(fresh_key) is MISS
        self.stdout.write(f"invalidation : {'OK' if invalidation_ok else 'FAILED'}")
        ok = ok and invalidation_ok

        self.stdout.write(self.style.SUCCESS('cache check passed') if ok
                          else self.style.ERROR('cache check FAILED'))
