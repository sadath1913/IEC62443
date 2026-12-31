"""
checklist/gov_views.py — governance layer endpoints:

  system settings · findings · remediation actions · archive · scope ·
  standard parts catalogue · cross-entity search · dashboard breakdowns
"""
from collections import defaultdict

from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from . import sysconfig
from .activity import audit_snapshot, log_activity
from .assessment import assess_checklist
from .gov_serializers import (FindingSerializer, RemediationActionSerializer,
                              SystemSettingsSerializer)
from .governance import (ARCHIVED_MESSAGE, finalisation_errors, scope_summary)
from .models import (AuditActivity, Checklist, ChecklistFile, ChecklistTypeGroup,
                     Finding, QuestionTemplate, RemediationAction, Requirement,
                     Role, SystemSettings)
from .permissions import (CanViewChecklists, IsAdmin, IsAdminOrAuditor,
                          get_checklist_access, get_role)

SEVERITY_ORDER = {'critical': 0, 'high': 1, 'medium': 2, 'low': 3, 'info': 4}
IEC_PARTS = [('2-1', 'IEC 62443-2-1 — Security program requirements for asset owners'),
             ('2-4', 'IEC 62443-2-4 — Security program requirements for IACS service providers')]


def _checklist_for(request, checklist_id, *, edit=False):
    """(checklist, error Response). edit=True also enforces edit access + not archived."""
    try:
        cl = Checklist.objects.select_related('subtype_obj', 'company', 'author').get(pk=checklist_id)
    except Checklist.DoesNotExist:
        return None, Response({'detail': 'Not found.'}, status=404)
    access = get_checklist_access(request.user, cl)
    if access is None:
        return None, Response({'detail': 'Not found.'}, status=404)
    if edit and access != 'edit':
        if cl.is_archived:
            return None, Response({'detail': ARCHIVED_MESSAGE, 'archived': True}, status=409)
        return None, Response({'detail': 'No edit access.'}, status=403)
    return cl, None


def _visible_ids(user):
    from .views import _visible_checklists
    return _visible_checklists(user)


# ── System settings (Admin) ───────────────────────────────────────────────────

@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([IsAdmin])
def system_settings_view(request):
    obj = SystemSettings.current()
    if request.method == 'GET':
        return Response(SystemSettingsSerializer(obj).data)
    before = {'lockout_minutes': obj.lockout_minutes, 'idle_timeout_minutes': obj.idle_timeout_minutes}
    ser = SystemSettingsSerializer(obj, data=request.data, partial=True)
    ser.is_valid(raise_exception=True)
    with transaction.atomic():
        obj = ser.save(updated_by=request.user)
        after = {'lockout_minutes': obj.lockout_minutes, 'idle_timeout_minutes': obj.idle_timeout_minutes}
        if before != after:
            log_activity(request.user, AuditActivity.Event.SETTINGS_CHANGED,
                         object_type='settings', object_id=obj.pk,
                         prev_value=before, new_value=after,
                         description='Security settings changed: ' + ', '.join(
                             f'{k} {before[k]}→{after[k]}' for k in after if before[k] != after[k]),
                         metadata={'before': before, 'after': after})
    sysconfig.invalidate()
    return Response(SystemSettingsSerializer(obj).data)


# ── Scope / finalisation / standard parts ─────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewChecklists])
def checklist_scope_view(request, checklist_id):
    cl, err = _checklist_for(request, checklist_id)
    if err:
        return err
    errs = finalisation_errors(cl)
    return Response({**scope_summary(cl), 'can_finalise': not errs, 'errors': errs,
                     'is_complete': cl.is_complete, 'is_archived': cl.is_archived})


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def standard_parts_view(request):
    """Catalogue of IEC 62443 parts (2-1, 2-4 …) with the standards/checklists
    configured for each — drives the assessment-scope selection."""
    groups = list(ChecklistTypeGroup.objects.prefetch_related('subtypes__phases__requirements',
                                                              'subtypes__phases__questions').all())
    by_part = defaultdict(list)
    for tg in groups:
        subs = []
        for st in tg.subtypes.all():
            reqs = sum(p.requirements.count() for p in st.phases.all())
            qs = sum(1 for p in st.phases.all() for q in p.questions.all() if q.is_active)
            subs.append({'id': st.pk, 'label': st.label, 'requirements': reqs, 'questions': qs})
        by_part[tg.part or 'other'].append({'id': tg.pk, 'label': tg.label,
                                            'standard_code': tg.standard_code, 'subtypes': subs})
    out = [{'part': p, 'title': t, 'standards': by_part.get(p, []),
            'available': any(s['subtypes'] for s in by_part.get(p, []))} for p, t in IEC_PARTS]
    other = [s for k, v in by_part.items() if k not in dict(IEC_PARTS) for s in v]
    if other:
        out.append({'part': 'other', 'title': 'Other standards', 'standards': other,
                    'available': any(s['subtypes'] for s in other)})
    return Response(out)


# ── Archive ───────────────────────────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsAdminOrAuditor])
def archive_checklist_view(request, checklist_id):
    """Archive a completed audit: it becomes a read-only historical record and
    can never be deleted by any user. Archiving is one-way."""
    cl, err = _checklist_for(request, checklist_id, edit=True)
    if err:
        return err
    if not cl.is_complete:
        return Response({'detail': 'Only completed audits can be archived. Finalise the audit first.'},
                        status=400)
    errs = finalisation_errors(cl)
    if errs:
        return Response({'detail': errs[0], 'errors': errs}, status=400)
    with transaction.atomic():
        cl.is_archived = True
        cl.archived_at = timezone.now()
        cl.archived_by = request.user
        cl.save(update_fields=['is_archived', 'archived_at', 'archived_by', 'updated_at'])
        from .views import _record_revision
        _record_revision(cl, request.user, note='Archived (read-only)')
        log_activity(request.user, AuditActivity.Event.AUDIT_ARCHIVED, checklist=cl,
                     object_type='audit', object_id=cl.pk,
                     prev_value='active', new_value='archived',
                     description=f'Audit "{cl.title}" archived — now a read-only record',
                     metadata=audit_snapshot(cl))
    from .serializers import ChecklistSerializer
    return Response(ChecklistSerializer(cl, context={'request': request}).data)


# ── Findings ──────────────────────────────────────────────────────────────────

_FINDING_FIELDS = ('title', 'observation', 'comment', 'recommendation',
                   'severity', 'status', 'justification', 'requirement_id', 'question_key')


def _finding_snapshot(f):
    return {k: ('' if getattr(f, k) is None else str(getattr(f, k))) for k in _FINDING_FIELDS}


def _filter_findings(qs, p):
    s = (p.get('search') or '').strip()
    if s:
        qs = qs.filter(Q(title__icontains=s) | Q(observation__icontains=s) | Q(comment__icontains=s)
                       | Q(recommendation__icontains=s) | Q(checklist__title__icontains=s)
                       | Q(checklist__client__icontains=s) | Q(requirement__code__icontains=s))
    for key in ('severity', 'status'):
        v = (p.get(key) or '').strip()
        if v:
            qs = qs.filter(**{key + '__in': [x for x in v.split(',') if x]})
    cl = (p.get('checklist') or '').strip()
    if cl.isdigit():
        qs = qs.filter(checklist_id=cl)
    if (p.get('has_open_actions') or '') in ('1', 'true'):
        qs = qs.filter(actions__status__in=['open', 'in_progress']).distinct()
    return qs


def _order_findings(items, ordering):
    desc = ordering.startswith('-')
    key = ordering.lstrip('-')
    if key == 'severity':
        return sorted(items, key=lambda f: SEVERITY_ORDER.get(f.severity, 9), reverse=desc)
    if key in ('title', 'status', 'created_at', 'updated_at'):
        return sorted(items, key=lambda f: getattr(f, key) or '', reverse=desc)
    return items


@api_view(['GET', 'POST'])
@permission_classes([CanViewChecklists])
def checklist_findings_view(request, checklist_id):
    cl, err = _checklist_for(request, checklist_id, edit=(request.method == 'POST'))
    if err:
        return err
    if request.method == 'GET':
        qs = _filter_findings(Finding.objects.filter(checklist=cl)
                              .select_related('requirement', 'created_by', 'checklist')
                              .prefetch_related('actions__owner'), request.query_params)
        items = _order_findings(list(qs), request.query_params.get('ordering', '-created_at'))
        return Response(FindingSerializer(items, many=True).data)
    ser = FindingSerializer(data=request.data, context={'checklist': cl})
    ser.is_valid(raise_exception=True)
    with transaction.atomic():
        f = ser.save(checklist=cl, created_by=request.user, updated_by=request.user)
        log_activity(request.user, AuditActivity.Event.FINDING_CREATED, checklist=cl,
                     object_type='finding', object_id=f.pk,
                     requirement_id=f.requirement_id or '', new_value=_finding_snapshot(f),
                     description=f'[{f.get_severity_display()}] finding "{f.title[:120]}" created')
    return Response(FindingSerializer(f).data, status=201)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([CanViewChecklists])
def finding_detail_view(request, checklist_id, finding_id):
    write = request.method != 'GET'
    cl, err = _checklist_for(request, checklist_id, edit=write)
    if err:
        return err
    try:
        f = (Finding.objects.select_related('requirement', 'created_by', 'checklist')
             .prefetch_related('actions__owner').get(pk=finding_id, checklist=cl))
    except Finding.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if request.method == 'GET':
        return Response(FindingSerializer(f).data)
    if request.method == 'DELETE':
        snap = _finding_snapshot(f)
        with transaction.atomic():
            fid = f.pk
            f.delete()
            log_activity(request.user, AuditActivity.Event.FINDING_DELETED, checklist=cl,
                         object_type='finding', object_id=fid, prev_value=snap,
                         description=f'Finding "{snap["title"][:120]}" deleted')
        return Response(status=204)
    before = _finding_snapshot(f)
    ser = FindingSerializer(f, data=request.data, partial=True, context={'checklist': cl})
    ser.is_valid(raise_exception=True)
    with transaction.atomic():
        f = ser.save(updated_by=request.user)
        after = _finding_snapshot(f)
        changed = {k for k in after if after[k] != before[k]}
        if 'status' in changed:
            log_activity(request.user, AuditActivity.Event.FINDING_STATUS, checklist=cl,
                         object_type='finding', object_id=f.pk,
                         prev_value=before['status'], new_value=after['status'],
                         description=f'Finding "{f.title[:100]}" status {before["status"]} → {after["status"]}',
                         metadata={'justification': f.justification[:500]})
        other = changed - {'status'}
        if other:
            log_activity(request.user, AuditActivity.Event.FINDING_UPDATED, checklist=cl,
                         object_type='finding', object_id=f.pk,
                         prev_value={k: before[k] for k in other},
                         new_value={k: after[k] for k in other},
                         description=f'Finding "{f.title[:100]}" updated ({", ".join(sorted(other))})')
    return Response(FindingSerializer(f).data)


@api_view(['POST'])
@permission_classes([IsAdminOrAuditor])
def generate_findings_view(request, checklist_id):
    """Create draft findings for every question answered No (and optionally
    Partially) that has no finding yet. Severity is set explicitly (default Medium)."""
    cl, err = _checklist_for(request, checklist_id, edit=True)
    if err:
        return err
    severity = (request.data.get('severity') or 'medium').strip()
    if severity not in dict(Finding.Severity.choices):
        return Response({'detail': 'Invalid severity.'}, status=400)
    include_partial = bool(request.data.get('include_partial'))
    wanted = {'no'} | ({'partially'} if include_partial else set())
    assessment = assess_checklist(cl)
    existing = set(Finding.objects.filter(checklist=cl).values_list('question_key', flat=True))
    notes = cl.responses or {}
    created = []
    with transaction.atomic():
        for phase in assessment['phases']:
            for req in phase['requirements']:
                for q in req['questions']:
                    qid = str(q['id'])
                    if q.get('compliance') not in wanted or qid in existing:
                        continue
                    f = Finding.objects.create(
                        checklist=cl, requirement_id=req.get('id') or None, question_key=qid,
                        title=f'{q.get("ref") or req["label"]}: {(q.get("title") or "")[:200]}'.strip(': '),
                        observation=str(notes.get(f'{qid}_obs') or '')[:5000],
                        severity=severity, status=Finding.Status.OPEN,
                        created_by=request.user, updated_by=request.user)
                    created.append(f)
        if created:
            log_activity(request.user, AuditActivity.Event.FINDING_CREATED, checklist=cl,
                         object_type='finding', object_id='bulk',
                         new_value=f'{len(created)} findings',
                         description=f'{len(created)} finding(s) generated from non-compliant answers',
                         metadata={'ids': [f.pk for f in created], 'severity': severity})
    return Response({'created': len(created),
                     'findings': FindingSerializer(created, many=True).data}, status=201)


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def all_findings_view(request):
    ids = list(_visible_ids(request.user).values_list('pk', flat=True))
    qs = _filter_findings(Finding.objects.filter(checklist_id__in=ids)
                          .select_related('requirement', 'created_by', 'checklist')
                          .prefetch_related('actions__owner'), request.query_params)
    items = _order_findings(list(qs), request.query_params.get('ordering', '-created_at'))
    return Response({'count': len(items),
                     'results': FindingSerializer(items[:500], many=True).data})


# ── Remediation actions ───────────────────────────────────────────────────────

def _action_snapshot(a):
    return {'title': a.title, 'owner': a.owner_display, 'due_date': str(a.due_date),
            'status': a.status, 'closure_note': a.closure_note}


def _apply_closure(action, user, prev_status):
    if action.status == RemediationAction.Status.CLOSED and prev_status != 'closed':
        action.closed_at, action.closed_by = timezone.now(), user
    elif action.status != RemediationAction.Status.CLOSED:
        action.closed_at = action.closed_by = None


def _sync_finding_status(finding, user):
    """Opening an action moves an Open finding to In remediation."""
    if finding.status == Finding.Status.OPEN and finding.actions.exclude(
            status=RemediationAction.Status.CLOSED).exists():
        finding.status = Finding.Status.IN_REMEDIATION
        finding.updated_by = user
        finding.save(update_fields=['status', 'updated_by', 'updated_at'])


@api_view(['GET', 'POST'])
@permission_classes([CanViewChecklists])
def finding_actions_view(request, checklist_id, finding_id):
    cl, err = _checklist_for(request, checklist_id, edit=(request.method == 'POST'))
    if err:
        return err
    try:
        finding = Finding.objects.get(pk=finding_id, checklist=cl)
    except Finding.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if request.method == 'GET':
        return Response(RemediationActionSerializer(
            finding.actions.select_related('owner', 'closed_by', 'finding__checklist'), many=True).data)
    ser = RemediationActionSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    with transaction.atomic():
        a = ser.save(finding=finding, created_by=request.user)
        _apply_closure(a, request.user, '')
        a.save()
        _sync_finding_status(finding, request.user)
        log_activity(request.user, AuditActivity.Event.REMEDIATION_CREATED, checklist=cl,
                     object_type='remediation', object_id=a.pk, new_value=_action_snapshot(a),
                     description=f'Remediation "{a.title[:100]}" created (owner {a.owner_display}, due {a.due_date})',
                     metadata={'finding_id': finding.pk})
    return Response(RemediationActionSerializer(a).data, status=201)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([CanViewChecklists])
def remediation_detail_view(request, checklist_id, action_id):
    cl, err = _checklist_for(request, checklist_id, edit=(request.method != 'GET'))
    if err:
        return err
    try:
        a = RemediationAction.objects.select_related('finding__checklist', 'owner').get(
            pk=action_id, finding__checklist=cl)
    except RemediationAction.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if request.method == 'GET':
        return Response(RemediationActionSerializer(a).data)
    if request.method == 'DELETE':
        snap = _action_snapshot(a)
        with transaction.atomic():
            aid = a.pk
            a.delete()
            log_activity(request.user, AuditActivity.Event.REMEDIATION_DELETED, checklist=cl,
                         object_type='remediation', object_id=aid, prev_value=snap,
                         description=f'Remediation "{snap["title"][:100]}" deleted')
        return Response(status=204)
    before = _action_snapshot(a)
    prev_status = a.status
    ser = RemediationActionSerializer(a, data=request.data, partial=True)
    ser.is_valid(raise_exception=True)
    with transaction.atomic():
        a = ser.save()
        _apply_closure(a, request.user, prev_status)
        a.save()
        _sync_finding_status(a.finding, request.user)
        after = _action_snapshot(a)
        if before['status'] != after['status']:
            log_activity(request.user, AuditActivity.Event.REMEDIATION_STATUS, checklist=cl,
                         object_type='remediation', object_id=a.pk,
                         prev_value=before['status'], new_value=after['status'],
                         description=f'Remediation "{a.title[:100]}" {before["status"]} → {after["status"]}',
                         metadata={'finding_id': a.finding_id, 'closure_note': a.closure_note[:500]})
        changed = {k for k in after if after[k] != before[k]} - {'status'}
        if changed:
            log_activity(request.user, AuditActivity.Event.REMEDIATION_UPDATED, checklist=cl,
                         object_type='remediation', object_id=a.pk,
                         prev_value={k: before[k] for k in changed},
                         new_value={k: after[k] for k in changed},
                         description=f'Remediation "{a.title[:100]}" updated ({", ".join(sorted(changed))})')
    return Response(RemediationActionSerializer(a).data)


@api_view(['GET'])
@permission_classes([CanViewChecklists])
def all_remediation_view(request):
    ids = list(_visible_ids(request.user).values_list('pk', flat=True))
    qs = (RemediationAction.objects.filter(finding__checklist_id__in=ids)
          .select_related('finding__checklist', 'owner', 'closed_by'))
    p = request.query_params
    s = (p.get('search') or '').strip()
    if s:
        qs = qs.filter(Q(title__icontains=s) | Q(owner_name__icontains=s) | Q(owner__username__icontains=s)
                       | Q(finding__title__icontains=s) | Q(finding__checklist__title__icontains=s))
    st = (p.get('status') or '').strip()
    if st:
        qs = qs.filter(status__in=[x for x in st.split(',') if x])
    owner = (p.get('owner') or '').strip()
    if owner.isdigit():
        qs = qs.filter(owner_id=owner)
    if (p.get('overdue') or '') in ('1', 'true'):
        qs = qs.exclude(status='closed').filter(due_date__lt=timezone.localdate())
    if (p.get('mine') or '') in ('1', 'true'):
        qs = qs.filter(owner=request.user)
    ordering = (p.get('ordering') or 'due_date').strip()
    if ordering.lstrip('-') in ('due_date', 'status', 'created_at', 'title'):
        qs = qs.order_by(ordering)
    return Response({'count': qs.count(), 'results': RemediationActionSerializer(qs[:500], many=True).data})


# ── Search ────────────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewChecklists])
def search_view(request):
    """Search / sort / filter across assessments, requirements, evidence and findings.

    ?q=text  &types=assessments,requirements,evidence,findings  &sort=relevance|name|newest|oldest
    &limit=25  &part=2-4  &standard=<id>  &severity=high  &status=open  &site= &system= …
    """
    from .views import _visible_checklists
    p = request.query_params
    q = (p.get('q') or p.get('search') or '').strip()
    want = {t for t in (p.get('types') or 'assessments,requirements,evidence,findings').split(',') if t}
    sort = (p.get('sort') or 'relevance').strip()
    try:
        limit = max(1, min(int(p.get('limit', 25)), 100))
    except ValueError:
        limit = 25
    visible = _visible_checklists(request.user, {k: p.get(k) for k in
                                                 ('site', 'system', 'business_unit', 'audit_cycle',
                                                  'domain', 'standard', 'part', 'company', 'status')
                                                 if p.get(k)})
    vis_ids = list(visible.values_list('pk', flat=True))
    out = {'query': q, 'results': {}, 'counts': {}}

    def _order(qs, name_field, date_field):
        if sort == 'name':
            return qs.order_by(name_field)
        if sort == 'oldest':
            return qs.order_by(date_field)
        return qs.order_by('-' + date_field)

    if 'assessments' in want:
        qs = visible
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(client__icontains=q) | Q(company__name__icontains=q)
                           | Q(remarks__icontains=q) | Q(system_name__icontains=q)
                           | Q(site_record__name__icontains=q)
                           | Q(site_record__location__icontains=q)
                           | Q(site__icontains=q)
                           | Q(business_unit__icontains=q) | Q(audit_cycle__icontains=q)
                           | Q(subtype_obj__label__icontains=q))
        qs = _order(qs, 'title', 'updated_at')
        out['counts']['assessments'] = qs.count()
        out['results']['assessments'] = [{
            'id': c.pk, 'title': c.title, 'client': c.client,
            'site': (
                getattr(getattr(c, 'site_record', None), 'name', '')
                or c.effective_site
                or ''
            ),
            'site_id': c.site_record_id,
            'site_location': getattr(getattr(c, 'site_record', None), 'location', '') or '',
            'system': c.system_name, 'business_unit': c.business_unit, 'audit_cycle': c.audit_cycle,
            'standard': getattr(getattr(c.subtype_obj, 'type_group', None), 'label', ''),
            'is_complete': c.is_complete, 'is_archived': c.is_archived,
            'updated_at': c.updated_at.isoformat()} for c in qs.select_related(
                'company', 'site_record', 'subtype_obj__type_group')[:limit]]

    if 'requirements' in want:
        rq = Requirement.objects.select_related('phase__subtype__type_group')
        if p.get('standard', '').isdigit():
            rq = rq.filter(phase__subtype__type_group_id=p['standard'])
        part = (p.get('part') or '').strip()
        if part:
            rq = rq.filter(phase__subtype__type_group_id__in=[
                tg.pk for tg in ChecklistTypeGroup.objects.all() if tg.part == part])
        domain = (p.get('domain') or '').strip()
        if domain:
            rq = rq.filter(Q(domain__iexact=domain) | Q(phase__label__iexact=domain))
        if q:
            rq = rq.filter(Q(code__icontains=q) | Q(title__icontains=q) | Q(description__icontains=q)
                           | Q(domain__icontains=q) | Q(phase__label__icontains=q)
                           | Q(tags__icontains=q) | Q(questions__title__icontains=q)
                           | Q(questions__text__icontains=q) | Q(questions__ref__icontains=q)).distinct()
        rq = _order(rq, 'code', 'id')
        out['counts']['requirements'] = rq.count()
        out['results']['requirements'] = [{
            'id': r.pk, 'label': r.label, 'code': r.code, 'title': r.title,
            'domain': r.domain or r.phase.label, 'tags': r.tags or [], 'kind': r.kind,
            'clause': r.code, 'part': r.phase.subtype.type_group.part,
            'standard': r.phase.subtype.type_group.label, 'checklist': r.phase.subtype.label,
            'subtype_id': r.phase.subtype_id} for r in rq[:limit]]

    if 'evidence' in want:
        ev = ChecklistFile.objects.filter(checklist_id__in=vis_ids, is_current=True) \
            .select_related('checklist', 'uploaded_by')
        if q:
            ev = ev.filter(Q(original_name__icontains=q) | Q(sha256__icontains=q)
                           | Q(question_key__icontains=q) | Q(uploaded_by__username__icontains=q)
                           | Q(checklist__title__icontains=q))
        ev = _order(ev, 'original_name', 'uploaded_at')
        out['counts']['evidence'] = ev.count()
        out['results']['evidence'] = [{
            'id': f.pk, 'name': f.original_name, 'checklist': f.checklist_id,
            'checklist_title': f.checklist.title, 'version': f.version, 'sha256': f.sha256,
            'size_bytes': f.size_bytes, 'question_key': f.question_key,
            'uploaded_by': getattr(f.uploaded_by, 'username', ''),
            'uploaded_at': f.uploaded_at.isoformat()} for f in ev[:limit]]

    if 'findings' in want:
        fq = Finding.objects.filter(checklist_id__in=vis_ids).select_related('checklist', 'requirement')
        fq = _filter_findings(fq, {'search': q, 'severity': p.get('severity'), 'status': p.get('status')
                                   if p.get('status') in dict(Finding.Status.choices) else ''})
        if sort == 'name':
            fq = fq.order_by('title')
        elif sort == 'oldest':
            fq = fq.order_by('created_at')
        else:
            fq = fq.order_by('-created_at')
        items = list(fq[:500])
        if p.get('sort') == 'severity':
            items.sort(key=lambda f: SEVERITY_ORDER.get(f.severity, 9))
        out['counts']['findings'] = fq.count()
        out['results']['findings'] = [{
            'id': f.pk, 'title': f.title, 'severity': f.severity, 'status': f.status,
            'checklist': f.checklist_id, 'checklist_title': f.checklist.title,
            'requirement': getattr(f.requirement, 'label', ''),
            'created_at': f.created_at.isoformat()} for f in items[:limit]]
    return Response(out)


# ── Dashboard breakdowns ──────────────────────────────────────────────────────

DIMENSIONS = (('standard', 'Standard'), ('site', 'Site'), ('system', 'System'),
              ('owner', 'Owner'), ('audit_cycle', 'Audit cycle'), ('business_unit', 'Business unit'))


def build_breakdowns(rows):
    """Aggregate dashboard rows by standard / site / system / owner / audit cycle / BU."""
    ids = [r['id'] for r in rows]
    fcount = defaultdict(lambda: {'open': 0, 'critical_high': 0})
    for cl_id, status, sev in Finding.objects.filter(checklist_id__in=ids).values_list(
            'checklist_id', 'status', 'severity'):
        if status in ('open', 'in_remediation'):
            fcount[cl_id]['open'] += 1
            if sev in ('critical', 'high'):
                fcount[cl_id]['critical_high'] += 1
    today = timezone.localdate()
    overdue = defaultdict(int)
    for cl_id in RemediationAction.objects.filter(finding__checklist_id__in=ids).exclude(
            status='closed').filter(due_date__lt=today).values_list('finding__checklist_id', flat=True):
        overdue[cl_id] += 1
    out = {}
    for dim, _label in DIMENSIONS:
        groups = {}
        for r in rows:
            key = (r.get(dim) or '').strip() or '— not set —'
            g = groups.setdefault(key, {'key': key, 'audits': 0, 'completed': 0, 'archived': 0,
                                        'pcts': [], 'open_findings': 0, 'critical_high': 0,
                                        'overdue_actions': 0, 'no_answers': 0})
            g['audits'] += 1
            g['completed'] += 1 if r.get('is_complete') else 0
            g['archived'] += 1 if r.get('is_archived') else 0
            if r.get('compliance_pct') is not None:
                g['pcts'].append(r['compliance_pct'])
            g['open_findings'] += fcount[r['id']]['open']
            g['critical_high'] += fcount[r['id']]['critical_high']
            g['overdue_actions'] += overdue[r['id']]
            g['no_answers'] += (r.get('attention') or {}).get('noncompliant', 0)
        lst = []
        for g in groups.values():
            pcts = g.pop('pcts')
            g['avg_compliance_pct'] = round(sum(pcts) / len(pcts), 1) if pcts else None
            lst.append(g)
        lst.sort(key=lambda g: (-g['audits'], g['key']))
        out[dim] = lst
    return out



def filter_options(user):
    """Distinct dimension values across everything the user can see."""
    qs = _visible_ids(user).select_related(
        'company', 'site_record', 'author', 'subtype_obj__type_group'
    )

    opts = {
        'company': {},
        'site': set(),
        'system': set(),
        'business_unit': set(),
        'audit_cycle': set(),
        'owner': {},
        'standard': {},
    }

    for c in qs[:1000]:
        if c.company_id:
            opts['company'][c.company_id] = c.company.name
        site_name = (
            getattr(getattr(c, 'site_record', None), 'name', '')
            or c.effective_site
            or ''
        )
        if site_name:
            opts['site'].add(site_name)
        if c.system_name:
            opts['system'].add(c.system_name)
        if c.business_unit:
            opts['business_unit'].add(c.business_unit)
        if c.audit_cycle:
            opts['audit_cycle'].add(c.audit_cycle)

        opts['owner'][c.author_id] = c.author.username

        tg = getattr(c.subtype_obj, 'type_group', None)
        if tg:
            opts['standard'][tg.pk] = tg.label

    return {
        'company': [
            {'id': k, 'name': v}
            for k, v in sorted(opts['company'].items(), key=lambda x: x[1].lower())
        ],
        'site': sorted(opts['site']),
        'system': sorted(opts['system']),
        'business_unit': sorted(opts['business_unit']),
        'audit_cycle': sorted(opts['audit_cycle']),
        'owner': [
            {'id': k, 'name': v}
            for k, v in sorted(opts['owner'].items(), key=lambda x: x[1])
        ],
        'standard': [
            {'id': k, 'name': v}
            for k, v in sorted(opts['standard'].items(), key=lambda x: x[1])
        ],
    }
