"""
checklist/sysconfig.py — Admin-configurable session / lockout settings.

Values live in the SystemSettings singleton and are cached in-process for a
few seconds so the idle-timeout middleware does not hit the database on every
request. Saving the settings calls ``invalidate()``.
"""
import time

from django.conf import settings

_TTL = 10.0
_cache = {'at': 0.0, 'lockout': None, 'idle': None}


def invalidate():
    _cache['at'] = 0.0


def _load():
    now = time.monotonic()
    if _cache['lockout'] is not None and now - _cache['at'] < _TTL:
        return
    try:
        from .models import SystemSettings
        obj = SystemSettings.current()
        _cache['lockout'], _cache['idle'] = obj.lockout_minutes, obj.idle_timeout_minutes
    except Exception:                                   # DB not ready (migrations, health checks)
        _cache['lockout'] = _cache['lockout'] or 30
        _cache['idle'] = _cache['idle'] or int(getattr(settings, 'SESSION_COOKIE_AGE', 1800) // 60) or 30
    _cache['at'] = now


def get_lockout_minutes():
    _load()
    return int(_cache['lockout'] or 30)


def get_idle_timeout_minutes():
    _load()
    return int(_cache['idle'] or 30)
