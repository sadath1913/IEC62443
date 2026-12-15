"""
core/cache.py — resilient Redis-backed caching helpers.

Design rules for this project:

* PostgreSQL stays the single source of truth. Redis is a *disposable*
  performance layer: every helper here degrades to "cache miss" when Redis is
  unreachable, so an outage slows the app down but never breaks it and never
  touches persistent data.
* No secrets, credentials, tokens or uploaded evidence contents are ever
  written through these helpers — only serialized read-only metadata and
  derived statistics.
* Every key is namespaced (``PREFIX:namespace:version:...``) and every
  namespace carries a version counter, so invalidation is a single atomic
  INCR instead of a scan/delete over the keyspace.
"""

from __future__ import annotations

import hashlib
import json
import logging
import random
from typing import Any, Iterable

from django.conf import settings
from django.core.cache import caches
from django.core.cache.backends.base import InvalidCacheBackendError

logger = logging.getLogger('core.cache')

# Sentinel returned by safe_get() when nothing usable came back.
MISS = object()

# ── Namespaces ───────────────────────────────────────────────────────────────
# Read-heavy, non-sensitive data only.
NS_STANDARDS = 'standards'      # type groups / subtypes / phases (standard metadata)
NS_REQUIREMENTS = 'requirements'  # IEC 62443 requirements + question templates
NS_CHECKLISTS = 'checklists'    # checklist + published-version metadata
NS_ASSESSMENT = 'assessment'    # derived assessment summaries
NS_DASHBOARD = 'dashboard'      # dashboard statistics


def _cache():
    try:
        return caches['default']
    except InvalidCacheBackendError:  # pragma: no cover - misconfiguration
        return None


def cache_enabled() -> bool:
    return bool(getattr(settings, 'CACHE_ENABLED', True))


# ── Low-level safe operations ────────────────────────────────────────────────

def safe_get(key: str, default: Any = MISS) -> Any:
    """cache.get() that never raises. Returns ``default`` on any failure."""
    if not cache_enabled():
        return default
    try:
        value = _cache().get(key, MISS)
    except Exception as exc:  # redis down, timeout, serialization issue…
        logger.warning('cache get failed key=%s err=%s', key, exc)
        return default
    return default if value is MISS else value


def safe_set(key: str, value: Any, timeout: int | None = None) -> bool:
    """cache.set() that never raises. Returns True when the write landed."""
    if not cache_enabled():
        return False
    if timeout is None:
        timeout = getattr(settings, 'CACHE_DEFAULT_TTL', 300)
    # Jitter spreads expiries so a popular key set does not stampede together.
    jitter = getattr(settings, 'CACHE_TTL_JITTER', 0.1)
    if timeout and jitter:
        timeout = int(timeout * (1 + random.uniform(-jitter, jitter)))
    try:
        _cache().set(key, value, timeout)
        return True
    except Exception as exc:
        logger.warning('cache set failed key=%s err=%s', key, exc)
        return False


def safe_incr(key: str, delta: int = 1, start: int = 1) -> int | None:
    """INCR that creates the key when missing. None on failure."""
    if not cache_enabled():
        return None
    cache = _cache()
    try:
        return cache.incr(key, delta)
    except ValueError:
        try:
            cache.set(key, start, None)
            return start
        except Exception as exc:
            logger.warning('cache incr-init failed key=%s err=%s', key, exc)
            return None
    except Exception as exc:
        logger.warning('cache incr failed key=%s err=%s', key, exc)
        return None


# ── Namespaces and key building ──────────────────────────────────────────────

def _set_forever(key: str, value: Any) -> None:
    """Write a value that must not expire (version counters). Never raises."""
    if not cache_enabled():
        return
    try:
        _cache().set(key, value, None)
    except Exception as exc:
        logger.warning('cache persistent set failed key=%s err=%s', key, exc)


def _version_key(namespace: str) -> str:
    return f'ns_version:{namespace}'


def namespace_version(namespace: str) -> int:
    """Current version counter of a namespace (1 when unknown/unavailable)."""
    value = safe_get(_version_key(namespace), None)
    try:
        return int(value) if value is not None else 1
    except (TypeError, ValueError):
        return 1


def invalidate_namespace(namespace: str) -> None:
    """Invalidate every key in a namespace by bumping its version counter."""
    current = namespace_version(namespace)
    # Version counters must never expire: TTL None.
    new_version = safe_incr(_version_key(namespace), start=current + 1)
    if new_version is None:
        # Backend could not INCR (e.g. Redis unavailable) — best-effort write.
        _set_forever(_version_key(namespace), current + 1)
        new_version = current + 1
    logger.info('cache namespace invalidated ns=%s version=%s', namespace, new_version)


def invalidate_namespaces(namespaces: Iterable[str]) -> None:
    for ns in namespaces:
        invalidate_namespace(ns)


def make_key(namespace: str, *parts: Any, **kwparts: Any) -> str:
    """Build an explicit, collision-free cache key.

    Layout: ``<namespace>:v<version>:<part>:<part>:<hash of kwargs>``
    """
    bits = [namespace, f'v{namespace_version(namespace)}']
    bits += [str(p) for p in parts if p is not None and p != '']
    if kwparts:
        payload = json.dumps(kwparts, sort_keys=True, default=str)
        bits.append(hashlib.sha256(payload.encode()).hexdigest()[:16])
    return ':'.join(bits)


# ── Health ───────────────────────────────────────────────────────────────────

def cache_health() -> dict:
    """Round-trip probe used by the /api/health/ endpoint."""
    if not cache_enabled():
        return {'backend': 'disabled', 'ok': True, 'detail': 'caching disabled'}

    backend = _cache().__class__.__name__
    probe_key = make_key('health', 'probe')
    try:
        _cache().set(probe_key, 'ok', 10)
        ok = _cache().get(probe_key) == 'ok'
        _cache().delete(probe_key)
        return {'backend': backend, 'ok': ok,
                'detail': 'round-trip ok' if ok else 'round-trip mismatch'}
    except Exception as exc:
        logger.warning('cache health probe failed err=%s', exc)
        return {'backend': backend, 'ok': False, 'detail': str(exc)[:200]}
