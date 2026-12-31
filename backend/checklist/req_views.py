"""
checklist/req_views.py — endpoints added for the requirements baseline:
  UR-09  consolidated multi-facility report (PDF / XLSX)
  BR-11  OT asset-inventory ingestion API
  NFR-15 backup status (rolling 30-day success rate)
  NFR-08 Admin reset of a user's two-factor authentication
"""
import csv
import io
from collections import defaultdict
from datetime import timedelta

from django.contrib.auth.models import User
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from .activity import log_activity
from .assessment import assess_checklist
from .models import (Asset, AuditActivity, BackupRun, Checklist, Company, Finding,
                     RemediationAction, UserProfile, Zone)
from .permissions import CanViewChecklists, IsAdmin, IsAdminOrAuditor


# ── UR-09: consolidated report across facilities ─────────────────────────────

MAX_CONSOLIDATED = 500


def build_consolidated(user, params):
    from .views import _visible_checklists
    qs = _visible_checklists(user, params).select_related(
        'company', 'site_record', 'author', 'subtype_obj__type_group', 'zone')
    ids = [int(x) for x in str(params.get('ids') or '').split(',') if x.strip().isdigit()]
    if ids:
        qs = qs.filter(pk__in=ids)
    audits = list(qs.order_by('company__name', 'audit_cycle', '-date')[:MAX_CONSOLIDATED])
    today = timezone.localdate()
    audit_ids = [a.pk for a in audits]
    findings = list(
        Finding.objects.filter(checklist_id__in=audit_ids)
        .select_related('checklist', 'checklist__site_record', 'requirement')
        .prefetch_related('actions__owner')
    )
    f_by = defaultdict(list)
    for f in findings:
        f_by[f.checklist_id].append(f)

    rows, facilities = [], {}
    for a in audits:
        _a = assess_checklist(a)
        t = _a['totals']
        mat = _a.get('maturity') or {}
        sl = _a.get('security_level') or {}
        fs = f_by.get(a.pk, [])
        open_f = [f for f in fs if f.status in ('open', 'in_remediation')]
        overdue = sum(1 for f in fs for r in f.actions.all()
                      if r.status != 'closed' and r.due_date < today)
        std = a.standard
        row = {
            'id': a.pk, 'title': a.title, 'company': a.client,
            'site': (
                getattr(getattr(a, 'site_record', None), 'name', '')
                or a.effective_site
                or ''
            ),
            'site_id': a.site_record_id,
            'site_location': getattr(getattr(a, 'site_record', None), 'location', '') or '',
            'system': a.system_name, 'business_unit': a.business_unit, 'cycle': a.audit_cycle,
            'standard': std.label if std else a.checklist_type, 'part': std.part if std else '',
            'status': 'Archived' if a.is_archived else ('Complete' if a.is_complete else 'In progress'),
            'compliance_pct': t.get('compliance_pct'), 'progress_pct': t.get('progress_pct'),
            'ml': mat.get('overall_ml_weakest_link'),
            'sl': ('Meets SL-T' if sl.get('meets_target') else 'Below SL-T') if sl else '',
            'yes': t.get('yes', 0), 'partially': t.get('partially', 0), 'no': t.get('no', 0),
            'findings_open': len(open_f),
            'critical_high': sum(1 for f in open_f if f.severity in ('critical', 'high')),
            'overdue_actions': overdue,
        }
        rows.append(row)
        key = (row['company'], row['site'] or '— not set —')
        g = facilities.setdefault(key, {'company': key[0], 'site': key[1], 'audits': 0, 'pcts': [],
                                        'findings_open': 0, 'critical_high': 0, 'overdue_actions': 0,
                                        'no': 0})
        g['audits'] += 1
        if row['compliance_pct'] is not None:
            g['pcts'].append(row['compliance_pct'])
        g['findings_open'] += row['findings_open']
        g['critical_high'] += row['critical_high']
        g['overdue_actions'] += overdue
        g['no'] += row['no']
    fac = []
    for g in facilities.values():
        pcts = g.pop('pcts')
        g['avg_compliance_pct'] = round(sum(pcts) / len(pcts), 1) if pcts else None
        fac.append(g)
    fac.sort(key=lambda g: (g['company'], g['site']))
    all_pcts = [r['compliance_pct'] for r in rows if r['compliance_pct'] is not None]
    f_rows = [{
        'audit': f.checklist.title,
        'company': f.checklist.client,
        'site': (
            getattr(getattr(f.checklist, 'site_record', None), 'name', '')
            or f.checklist.effective_site
            or ''
        ),
        'severity': f.get_severity_display(),
        'status': f.get_status_display(),
        'requirement': getattr(f.requirement, 'label', '') or '',
        'title': f.title,
        'recommendation': f.recommendation,
    } for f in findings]
    r_rows = [{
        'audit': f.checklist.title,
        'company': f.checklist.client,
        'site': (
            getattr(getattr(f.checklist, 'site_record', None), 'name', '')
            or f.checklist.effective_site
            or ''
        ),
        'finding': f.title,
        'action': a.title,
        'owner': a.owner_display,
        'due': str(a.due_date),
        'status': a.get_status_display(),
        'overdue': bool(a.status != 'closed' and a.due_date < today),
    } for f in findings for a in f.actions.all()]
    return {
        'generated_at': timezone.now().isoformat(timespec='seconds'),
        'generated_by': user.username,
        'summary': {'audits': len(rows), 'facilities': len(fac),
                    'avg_compliance_pct': round(sum(all_pcts) / len(all_pcts), 1) if all_pcts else None,
                    'findings_open': sum(r['findings_open'] for r in rows),
                    'critical_high': sum(r['critical_high'] for r in rows),
                    'overdue_actions': sum(r['overdue_actions'] for r in rows),
                    'truncated': len(audits) == MAX_CONSOLIDATED},
        'facilities': fac, 'audits': rows, 'findings': f_rows, 'remediation': r_rows,
    }


def render_consolidated_xlsx(d):
    from openpyxl import Workbook

    from .reporting import _style_sheet
    wb = Workbook()
    ws = wb.active
    ws.title = 'Overview'
    s = d['summary']
    _style_sheet(ws, ['Metric', 'Value'], [
        ['Generated', d['generated_at']], ['Generated by', d['generated_by']],
        ['Assessments included', s['audits']], ['Facilities', s['facilities']],
        ['Average compliance %', s['avg_compliance_pct'] if s['avg_compliance_pct'] is not None else 'N/A'],
        ['Open findings', s['findings_open']], ['Critical / High open findings', s['critical_high']],
        ['Overdue remediation actions', s['overdue_actions']],
        ['Truncated at limit', 'YES' if s['truncated'] else 'No'],
    ], widths=[34, 40])
    ws = wb.create_sheet('Facilities')
    _style_sheet(ws, ['Company', 'Site / facility', 'Assessments', 'Avg compliance %', 'Non-compliant answers',
                      'Open findings', 'Critical/High', 'Overdue actions'],
                 [[g['company'], g['site'], g['audits'], g['avg_compliance_pct'], g['no'], g['findings_open'],
                   g['critical_high'], g['overdue_actions']] for g in d['facilities']] or [['—'] + [''] * 7],
                 widths=[30, 26, 13, 17, 20, 13, 13, 15])
    ws = wb.create_sheet('Assessments')
    _style_sheet(ws, ['ID', 'Assessment', 'Company', 'Site', 'System', 'Business unit', 'Audit cycle', 'Standard',
                      'Part', 'Status', 'Compliance %', 'Progress %', 'Overall ML', 'SL verdict', 'Open findings',
                      'Critical/High', 'Overdue actions'],
                 [[r['id'], r['title'], r['company'], r['site'], r['system'], r['business_unit'], r['cycle'],
                   r['standard'], r['part'], r['status'], r['compliance_pct'], r['progress_pct'], r['ml'], r['sl'],
                   r['findings_open'], r['critical_high'], r['overdue_actions']] for r in d['audits']]
                 or [['—'] + [''] * 16],
                 widths=[7, 34, 24, 20, 18, 18, 14, 26, 7, 12, 13, 11, 11, 12, 13, 13, 14])
    ws = wb.create_sheet('Findings')
    _style_sheet(ws, ['Assessment', 'Company', 'Site', 'Severity', 'Status', 'Requirement', 'Finding', 'Recommendation'],
                 [[f['audit'], f['company'], f['site'], f['severity'], f['status'], f['requirement'], f['title'],
                   f['recommendation']] for f in d['findings']] or [['—'] + [''] * 7],
                 widths=[30, 22, 18, 12, 16, 22, 40, 40])
    ws = wb.create_sheet('Remediation')
    _style_sheet(ws, ['Assessment', 'Company', 'Site', 'Finding', 'Action', 'Owner', 'Due', 'Status', 'Overdue'],
                 [[r['audit'], r['company'], r['site'], r['finding'], r['action'], r['owner'], r['due'],
                   r['status'], 'YES' if r['overdue'] else ''] for r in d['remediation']] or [['—'] + [''] * 8],
                 widths=[30, 22, 18, 36, 36, 18, 12, 14, 9])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def render_consolidated_pdf(d):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    from xml.sax.saxutils import escape

    st = getSampleStyleSheet()
    cell = ParagraphStyle('c', parent=st['Normal'], fontSize=7.5, leading=9.5)
    head = ParagraphStyle('h', parent=cell, textColor=colors.white, fontName='Helvetica-Bold')

    def P(v, style=cell):
        return Paragraph(escape('—' if v in (None, '') else str(v)), style)

    def table(headers, rows, widths):
        t = Table([[P(h, head) for h in headers]] + [[P(c) for c in r] for r in rows],
                  colWidths=widths, repeatRows=1)
        t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1F3B57')),
                               ('GRID', (0, 0), (-1, -1), .25, colors.HexColor('#C5CCD6')),
                               ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                               ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#F2F5FA')])]))
        return t

    s = d['summary']
    story = [Paragraph('Consolidated Compliance Report', st['Title']),
             Paragraph(f"Generated {d['generated_at']} by {escape(d['generated_by'])}", st['Normal']),
             Spacer(1, 4 * mm),
             Paragraph(f"<b>{s['audits']}</b> assessment(s) across <b>{s['facilities']}</b> facility(ies). "
                       f"Average compliance: <b>{s['avg_compliance_pct'] if s['avg_compliance_pct'] is not None else 'N/A'}%</b>. "
                       f"Open findings: <b>{s['findings_open']}</b> (critical/high {s['critical_high']}). "
                       f"Overdue remediation actions: <b>{s['overdue_actions']}</b>."
                       + (' <font color="red">List truncated at the 500-assessment limit.</font>' if s['truncated'] else ''),
                       st['Normal']),
             Spacer(1, 4 * mm), Paragraph('By facility', st['Heading2']),
             table(['Company', 'Site', 'Assessments', 'Avg compliance', 'Open findings', 'Crit/High', 'Overdue'],
                   [[g['company'], g['site'], g['audits'],
                     '—' if g['avg_compliance_pct'] is None else f"{g['avg_compliance_pct']}%",
                     g['findings_open'], g['critical_high'], g['overdue_actions']] for g in d['facilities']],
                   [55 * mm, 45 * mm, 24 * mm, 28 * mm, 26 * mm, 22 * mm, 22 * mm]),
             Spacer(1, 4 * mm), Paragraph('Assessments', st['Heading2']),
             table(['Assessment', 'Company / site', 'Cycle', 'Standard', 'Status', 'Compliance', 'ML', 'Open F.', 'Overdue'],
                   [[r['title'], f"{r['company']} / {r['site'] or '—'}", r['cycle'], r['standard'], r['status'],
                     '—' if r['compliance_pct'] is None else f"{r['compliance_pct']}%", r['ml'],
                     r['findings_open'], r['overdue_actions']] for r in d['audits']],
                   [48 * mm, 45 * mm, 20 * mm, 38 * mm, 20 * mm, 20 * mm, 10 * mm, 14 * mm, 15 * mm])]
    if d['findings']:
        story += [Spacer(1, 4 * mm), Paragraph('Findings', st['Heading2']),
                  table(['Severity', 'Status', 'Assessment', 'Finding', 'Recommendation'],
                        [[f['severity'], f['status'], f['audit'], f['title'], f['recommendation']]
                         for f in d['findings'][:300]], [20 * mm, 24 * mm, 50 * mm, 80 * mm, 80 * mm])]
    if d['remediation']:
        story += [Spacer(1, 4 * mm), Paragraph('Remediation tracker', st['Heading2']),
                  table(['Action', 'Finding', 'Owner', 'Due', 'Status'],
                        [[r['action'], r['finding'], r['owner'],
                          r['due'] + (' (OVERDUE)' if r['overdue'] else ''), r['status']] for r in d['remediation'][:300]],
                        [70 * mm, 70 * mm, 35 * mm, 35 * mm, 24 * mm])]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm,
                      topMargin=12 * mm, bottomMargin=12 * mm, title='Consolidated Compliance Report').build(story)
    return buf.getvalue()


@api_view(['GET'])
@permission_classes([IsAdminOrAuditor])
def consolidated_report_view(request):
    """GET /api/reports/consolidated/?fmt=pdf|xlsx&ids=1,2,3&company=&site=&audit_cycle=&standard=…
    (``fmt``, not ``format`` — DRF reserves ``?format=`` for renderer negotiation.)"""
    fmt = (request.query_params.get('fmt') or 'xlsx').lower()
    if fmt == 'csv':
        fmt = 'xlsx'
    if fmt not in ('xlsx', 'pdf'):
        return Response({'detail': 'format must be pdf or xlsx.'}, status=400)
    data = build_consolidated(request.user, request.query_params)
    if fmt == 'pdf':
        body, ctype = render_consolidated_pdf(data), 'application/pdf'
    else:
        body = render_consolidated_xlsx(data)
        ctype = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    log_activity(request.user, AuditActivity.Event.REPORT_EXPORTED, object_type='report', object_id='consolidated',
                 new_value=fmt, description=f'Consolidated report exported ({fmt}, {data["summary"]["audits"]} assessments)')
    resp = HttpResponse(body, content_type=ctype)
    resp['Content-Disposition'] = f'attachment; filename="consolidated-compliance-report.{fmt}"'
    return resp


# ── BR-11: OT asset-inventory ingestion ──────────────────────────────────────

ASSET_FIELDS = ('external_id', 'name', 'asset_type', 'vendor', 'model', 'firmware', 'ip_address',
                'location', 'criticality')
_ALIASES = {'id': 'external_id', 'asset_id': 'external_id', 'hostname': 'name', 'asset_name': 'name',
            'type': 'asset_type', 'category': 'asset_type', 'ip': 'ip_address', 'ipaddress': 'ip_address',
            'manufacturer': 'vendor', 'firmware_version': 'firmware', 'version': 'firmware'}


class AssetSerializer(serializers.ModelSerializer):
    zone_name = serializers.CharField(source='zone.name', read_only=True, default='')

    class Meta:
        model = Asset
        fields = ['id', 'company', 'zone', 'zone_name', 'external_id', 'name', 'asset_type', 'vendor', 'model',
                  'firmware', 'ip_address', 'location', 'criticality', 'source', 'attributes',
                  'created_at', 'updated_at']
        read_only_fields = ['id', 'company', 'created_at', 'updated_at']


def _normalise_row(raw):
    row, extra = {}, {}
    for k, v in (raw or {}).items():
        key = str(k).strip().lower().replace(' ', '_').replace('-', '_')
        key = _ALIASES.get(key, key)
        if key in ASSET_FIELDS:
            row[key] = ('' if v is None else str(v)).strip()
        elif v not in (None, ''):
            extra[key] = v
    return row, extra


@api_view(['GET', 'POST'])
@permission_classes([CanViewChecklists])
@parser_classes([JSONParser, MultiPartParser, FormParser])
def company_assets_view(request, company_id):
    """GET lists a company's assets. POST ingests a JSON list (``{"assets": [...]}``) or a
    CSV/JSON file upload (field ``file``) — upsert by (source, external_id)."""
    try:
        company = Company.objects.get(pk=company_id)
    except Company.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    if request.method == 'GET':
        qs = Asset.objects.filter(company=company).select_related('zone')
        q = (request.query_params.get('search') or '').strip()
        if q:
            from django.db.models import Q
            qs = qs.filter(Q(name__icontains=q) | Q(ip_address__icontains=q) | Q(vendor__icontains=q)
                           | Q(asset_type__icontains=q) | Q(external_id__icontains=q))
        return Response({'count': qs.count(), 'results': AssetSerializer(qs[:1000], many=True).data})
    if not IsAdminOrAuditor().has_permission(request, None):
        return Response({'detail': 'Only Admins and Auditors can import assets.'}, status=403)

    source = (request.data.get('source') or 'import').strip()[:100]
    rows = []
    upload = request.FILES.get('file')
    if upload:
        text = upload.read().decode('utf-8-sig', errors='replace')
        if upload.name.lower().endswith('.json'):
            import json
            payload = json.loads(text)
            rows = payload.get('assets', payload) if isinstance(payload, dict) else payload
        else:
            rows = list(csv.DictReader(io.StringIO(text)))
    else:
        rows = request.data.get('assets') or []
    if not isinstance(rows, list) or not rows:
        return Response({'detail': 'Provide a non-empty "assets" list or a CSV/JSON file.'}, status=400)
    if len(rows) > 5000:
        return Response({'detail': 'At most 5000 assets per import.'}, status=400)

    created = updated = 0
    errors = []
    with transaction.atomic():
        for i, raw in enumerate(rows, 1):
            row, extra = _normalise_row(raw if isinstance(raw, dict) else {})
            if not row.get('name'):
                errors.append({'row': i, 'error': 'name is required'})
                continue
            row = {k: v[:200] for k, v in row.items()}
            lookup = {'company': company, 'source': source, 'external_id': row.get('external_id', '')}
            defaults = {k: v for k, v in row.items() if k != 'external_id'}
            defaults['attributes'] = extra
            if row.get('external_id'):
                _, was_created = Asset.objects.update_or_create(**lookup, defaults=defaults)
            else:
                Asset.objects.create(company=company, source=source, **row, attributes=extra)
                was_created = True
            created += was_created
            updated += (not was_created)
        log_activity(request.user, AuditActivity.Event.ASSET_IMPORTED, object_type='company', object_id=company.pk,
                     new_value=f'{created} created, {updated} updated',
                     description=f'Asset inventory import for {company.name} ({source}): '
                                 f'{created} created, {updated} updated, {len(errors)} rejected')
    return Response({'created': created, 'updated': updated, 'rejected': errors[:50]},
                    status=201 if created else 200)


# ── NFR-15: backup status ─────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([IsAdmin])
def backup_status_view(request):
    since = timezone.now() - timedelta(days=30)
    runs = BackupRun.objects.filter(started_at__gte=since)
    total = runs.count()
    ok = runs.filter(status='ok').count()
    last = BackupRun.objects.first()
    return Response({
        'window_days': 30, 'runs': total, 'succeeded': ok,
        'success_rate_pct': round(100 * ok / total, 2) if total else None,
        'target_pct': 99.9,
        'last': None if not last else {'started_at': last.started_at, 'status': last.status,
                                       'trigger': last.trigger, 'size_bytes': last.size_bytes,
                                       'path': last.path, 'error': last.error[:300]},
        'recent': [{'started_at': r.started_at, 'status': r.status, 'trigger': r.trigger,
                    'size_bytes': r.size_bytes} for r in BackupRun.objects.all()[:10]],
    })


# ── NFR-08: Admin reset of a user's 2FA (lost device) ────────────────────────

@api_view(['POST'])
@permission_classes([IsAdmin])
def admin_mfa_reset_view(request, user_id):
    try:
        target = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        return Response({'detail': 'Not found.'}, status=404)
    prof, _ = UserProfile.objects.get_or_create(user=target)
    was = prof.mfa_enabled
    prof.mfa_enabled, prof.mfa_secret, prof.mfa_last_step = False, '', 0
    prof.save(update_fields=['mfa_enabled', 'mfa_secret', 'mfa_last_step'])
    log_activity(request.user, AuditActivity.Event.AUTH_MFA, object_type='user', object_id=target.pk,
                 prev_value='enabled' if was else 'disabled', new_value='reset by administrator',
                 description=f'Two-factor authentication reset for {target.username} by {request.user.username}')
    return Response({'enabled': False})
