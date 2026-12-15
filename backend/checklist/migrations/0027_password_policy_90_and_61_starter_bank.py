"""NFR-10: password expiry defaults to 90 days (existing "disabled" policy rows are
raised to 90; Admins can still change it). BR-04: seed a *starter* question bank for
the IEC 62443-6-1 standard so a 6-1 evaluation can be run out of the box.

The 6-1 questions are original, plain-language evaluation prompts written for this
application — they are NOT text from the standard. Review/replace them with your
licensed 6-1 content via the question-bank editor or the Excel import."""
from django.db import migrations

OPTS = [
    {'label': 'Yes', 'value': 'yes', '_for': 'compliance', 'score': 1.0, 'cls': 'cp-yes'},
    {'label': 'Partially', 'value': 'partially', '_for': 'compliance', 'score': 0.5, 'cls': 'cp-partial'},
    {'label': 'No', 'value': 'no', '_for': 'compliance', 'score': 0.0, 'cls': 'cp-no'},
    {'label': 'N/A', 'value': 'na', '_for': 'compliance', 'score': None, 'cls': 'cp-na'},
]

BANK = [
    ('Scope & engagement', 'EV-1', [
        ('Is the scope of the security evaluation (sites, systems, zones, lifecycle phases) documented and agreed with the asset owner?', 'Signed scope statement'),
        ('Are the target standard parts and the target maturity / security levels for the evaluation recorded?', 'Evaluation plan'),
        ('Is the evaluation team independent of the teams that built or operate the evaluated security program?', 'Independence declaration'),
        ('Are competence and qualifications of each evaluator documented?', 'Evaluator CVs / training records'),
        ('Are confidentiality terms for handling client evidence agreed and in force?', 'NDA / handling agreement'),
    ]),
    ('Evidence collection', 'EV-2', [
        ('Is a list of required evidence items defined for every requirement in scope?', 'Evidence request list'),
        ('Is each evidence item identified by source, date, version and owner?', 'Evidence register'),
        ('Is the integrity of collected evidence protected (hashing, controlled storage)?', 'Hash log / storage configuration'),
        ('Are interviews and site observations recorded with date, participants and outcome?', 'Interview notes'),
        ('Are gaps in available evidence recorded rather than silently skipped?', 'Evidence gap list'),
    ]),
    ('Assessment of practices', 'EV-3', [
        ('Is each in-scope requirement assessed against documented procedures and against actual practice?', 'Assessment worksheets'),
        ('Are sampled records used to confirm that procedures are actually followed over time?', 'Sampled records'),
        ('Is the basis for every "not applicable" decision documented and agreed?', 'N/A justification log'),
        ('Are compensating measures identified, assessed and recorded where a requirement is not met as written?', 'Compensating-measure register'),
        ('Are assessor judgements reviewed by a second qualified person?', 'Peer-review record'),
    ]),
    ('Rating & maturity', 'EV-4', [
        ('Is a maturity level assigned per requirement using the defined scale, with the rationale recorded?', 'Maturity ratings'),
        ('Is the achieved level compared to the target level and each shortfall listed?', 'Gap analysis'),
        ('Are security-level targets and achieved levels recorded per zone and conduit?', 'SL vectors'),
        ('Is the overall result derived by a documented, repeatable rule (for example weakest requirement)?', 'Rating method'),
    ]),
    ('Reporting & follow-up', 'EV-5', [
        ('Does the report state scope, method, findings with severity, and recommendations?', 'Final report'),
        ('Is every finding assigned an owner, due date and tracked to closure?', 'Remediation tracker'),
        ('Is the report reviewed and approved before release to the client?', 'Approval record'),
        ('Are completed evaluations archived as read-only records for comparison with later cycles?', 'Archive record'),
    ]),
]


def seed(apps, schema_editor):
    import re
    PP = apps.get_model('checklist', 'PasswordPolicy')
    PP.objects.filter(expiry_days=0).update(expiry_days=90)
    PP.objects.get_or_create(pk=1, defaults={'expiry_days': 90})

    TG = apps.get_model('checklist', 'ChecklistTypeGroup')
    ST = apps.get_model('checklist', 'ChecklistSubtype')
    PH = apps.get_model('checklist', 'ChecklistPhaseTemplate')
    RQ = apps.get_model('checklist', 'Requirement')
    QT = apps.get_model('checklist', 'QuestionTemplate')

    tg = None
    for t in TG.objects.all():
        if re.search(r'62443[-\s]?6[-\s]?1', f'{t.standard_code} {t.label}', re.I):
            tg = t
            break
    if tg is None:
        tg = TG.objects.create(label='IEC 62443-6-1', standard_code='IEC 62443-6-1',
                               features={'evidence_upload': True, 'evidence_versioning': True,
                                         'ml_enabled': True, 'sl_enabled': False})
    if ST.objects.filter(type_group=tg).exists():
        return                                    # Admin already configured 6-1 — never overwrite
    st = ST.objects.create(type_group=tg, label='6-1 Security Program Evaluation', order=0)
    for po, (phase_label, code, qs) in enumerate(BANK):
        ph = PH.objects.create(subtype=st, label=phase_label, order=po)
        for qi, (text, evidence) in enumerate(qs, 1):
            req = RQ.objects.create(phase=ph, code=f'{code}.{qi}', kind='', re_number=0,
                                    title=text[:290], order=qi)
            QT.objects.create(phase=ph, requirement=req, ref=f'{code}.{qi}',
                              title=f'{code}.{qi}', text=text,
                              field_types=['compliance', 'textarea', 'file'], options=OPTS,
                              evidence_required=evidence,
                              guidance='Starter question — review against the licensed IEC 62443-6-1 text.',
                              order=qi)


class Migration(migrations.Migration):
    dependencies = [('checklist', '0026_requirements_mfa_assets_backups')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
