"""
checklist/cache.py — what this app caches in Redis, and when it is dropped.

Only read-heavy, non-sensitive data is cached:

  * standard metadata (checklist type groups / subtypes / phases)
  * IEC 62443 requirements and question templates
  * checklist + published-version metadata listings
  * derived assessment summaries and dashboard statistics

Never cached: credentials, password policy secrets, session material, CAPTCHA
answers, auth events, or the contents of uploaded evidence files.

Invalidation is version-based: writing any metadata row bumps the namespace
version counter, so every previously built key becomes unreachable at once.
PostgreSQL remains authoritative — a cold or broken cache only costs a query.
"""

from __future__ import annotations

import logging

from django.conf import settings
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver
from rest_framework.response import Response

from core.cache import (
    MISS,
    NS_ASSESSMENT,
    NS_CHECKLISTS,
    NS_DASHBOARD,
    NS_REQUIREMENTS,
    NS_STANDARDS,
    invalidate_namespaces,
    make_key,
    safe_get,
    safe_set,
)
from .models import (
    Checklist,
    ChecklistFile,
    ChecklistPermission,
    ChecklistPhaseTemplate,
    ChecklistRevision,
    ChecklistSubtype,
    ChecklistTypeGroup,
    QuestionTemplate,
    Requirement,
    RequirementMaturity,
    Zone,
)

logger = logging.getLogger('checklist.cache')


def _ttl(name: str, fallback: int) -> int:
    return int(getattr(settings, 'CACHE_TTLS', {}).get(name, fallback))


# ── DRF read caching mixin ───────────────────────────────────────────────────

class CachedReadMixin:
    """Cache GET list/retrieve payloads of a DRF generic view.

    Subclasses set ``cache_namespace`` and optionally ``cache_ttl_name``.
    Anything other than GET bypasses the cache entirely.
    """

    cache_namespace = NS_STANDARDS
    cache_ttl_name = 'standards'
    cache_ttl_default = 600

    def _cache_key(self, suffix: str) -> str:
        return make_key(
            self.cache_namespace,
            self.__class__.__name__,
            suffix,
            kwargs=dict(self.kwargs),
            query=dict(sorted(self.request.query_params.items())),
        )

    def _cached_response(self, suffix: str, build):
        key = self._cache_key(suffix)
        payload = safe_get(key)
        if payload is not MISS:
            return Response(payload)
        response = build()
        if response.status_code == 200:
            safe_set(key, response.data, _ttl(self.cache_ttl_name, self.cache_ttl_default))
        return response

    def list(self, request, *args, **kwargs):
        return self._cached_response('list', lambda: super(CachedReadMixin, self).list(request, *args, **kwargs))

    def retrieve(self, request, *args, **kwargs):
        return self._cached_response(
            'detail', lambda: super(CachedReadMixin, self).retrieve(request, *args, **kwargs)
        )


# ── Explicit keys for hand-written views ─────────────────────────────────────

def assessment_key(checklist_id, updated_at=None) -> str:
    return make_key(NS_ASSESSMENT, 'checklist', checklist_id, stamp=str(updated_at or ''))


def assessment_ttl() -> int:
    return _ttl('assessment', 120)


# ── Invalidation ─────────────────────────────────────────────────────────────

_INVALIDATION_MAP = {
    ChecklistTypeGroup: (NS_STANDARDS, NS_REQUIREMENTS, NS_CHECKLISTS),
    ChecklistSubtype: (NS_STANDARDS, NS_REQUIREMENTS, NS_CHECKLISTS),
    ChecklistPhaseTemplate: (NS_STANDARDS, NS_REQUIREMENTS),
    # Questions/requirements are nested inside the cached subtype + phase payloads
    # (NS_STANDARDS), so they must invalidate it too — otherwise an edited question
    # (e.g. a newly added evidence-upload field) keeps being served stale.
    Requirement: (NS_STANDARDS, NS_REQUIREMENTS, NS_ASSESSMENT),
    QuestionTemplate: (NS_STANDARDS, NS_REQUIREMENTS, NS_ASSESSMENT),
    Checklist: (NS_CHECKLISTS, NS_ASSESSMENT, NS_DASHBOARD),
    ChecklistRevision: (NS_CHECKLISTS, NS_DASHBOARD),
    ChecklistPermission: (NS_CHECKLISTS,),
    RequirementMaturity: (NS_ASSESSMENT, NS_DASHBOARD),
    ChecklistFile: (NS_ASSESSMENT,),
    Zone: (NS_ASSESSMENT, NS_DASHBOARD, NS_CHECKLISTS),
}


def _invalidate_for(sender):
    namespaces = _INVALIDATION_MAP.get(sender)
    if namespaces:
        invalidate_namespaces(namespaces)


@receiver(post_save)
def _on_save(sender, **kwargs):
    _invalidate_for(sender)


@receiver(post_delete)
def _on_delete(sender, **kwargs):
    _invalidate_for(sender)
