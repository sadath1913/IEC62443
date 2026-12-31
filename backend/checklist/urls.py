from django.urls import path
from . import views
from . import auth_views
from . import sse_views
from . import job_views
from . import gov_views
from . import req_views
from .assistant import assistant_views

urlpatterns = [
    # ── Requirements baseline: MFA, consolidated report, assets, backups ──
    path('mfa/status/',  auth_views.mfa_status_view,  name='mfa-status'),
    path('mfa/enroll/',  auth_views.mfa_enroll_view,  name='mfa-enroll'),
    path('mfa/confirm/', auth_views.mfa_confirm_view, name='mfa-confirm'),
    path('mfa/disable/', auth_views.mfa_disable_view, name='mfa-disable'),
    path('users/<int:user_id>/mfa/reset/', req_views.admin_mfa_reset_view, name='mfa-admin-reset'),
    path('reports/consolidated/', req_views.consolidated_report_view, name='report-consolidated'),
    path('companies/<int:company_id>/assets/', req_views.company_assets_view, name='company-assets'),
    path('admin/backups/', req_views.backup_status_view, name='backup-status'),
    # ── Governance: settings, scope, findings, remediation, archive, search ──
    path('settings/security/', gov_views.system_settings_view, name='system-settings'),
    path('standards/parts/', gov_views.standard_parts_view, name='standard-parts'),
    path('search/', gov_views.search_view, name='search'),
    path('findings/', gov_views.all_findings_view, name='findings-all'),
    path('remediation/', gov_views.all_remediation_view, name='remediation-all'),
    path('checklists/<int:checklist_id>/scope/', gov_views.checklist_scope_view, name='checklist-scope'),
    path('checklists/<int:checklist_id>/archive/', gov_views.archive_checklist_view, name='checklist-archive'),
    path('checklists/<int:checklist_id>/findings/', gov_views.checklist_findings_view, name='checklist-findings'),
    path('checklists/<int:checklist_id>/findings/generate/', gov_views.generate_findings_view, name='findings-generate'),
    path('checklists/<int:checklist_id>/findings/<int:finding_id>/', gov_views.finding_detail_view, name='finding-detail'),
    path('checklists/<int:checklist_id>/findings/<int:finding_id>/actions/', gov_views.finding_actions_view, name='finding-actions'),
    path('checklists/<int:checklist_id>/remediation/<int:action_id>/', gov_views.remediation_detail_view, name='remediation-detail'),

    # Health / readiness (database + cache)
    path('health/', views.health_view, name='health'),

    # Auth
    path('csrf/',    views.csrf_view,             name='csrf'),
    path('captcha/', auth_views.captcha_view,     name='captcha'),
    path('login/',   auth_views.login_view,       name='login'),
    path('logout/',  auth_views.logout_view,      name='logout'),
    path('me/',      auth_views.me_view,          name='me'),
    path('register/', auth_views.register_view,   name='register'),

    # Real-time account notices (forced logout on disable / password reset)
    path('events/', sse_views.event_stream, name='events'),

    # Password lifecycle
    path('password/change/', auth_views.change_password_view),
    path('password/forgot/', auth_views.forgot_password_view),
    path('password/reset/',  auth_views.reset_password_view),

    # Registration approvals (admin)
    path('registrations/',                    auth_views.registrations_view),
    path('registrations/<int:user_id>/approve/', auth_views.approve_registration_view),
    path('registrations/<int:user_id>/reject/',  auth_views.reject_registration_view),
    path('users/<int:user_id>/resend-setup/',    auth_views.resend_setup_email_view),
    path('auth/setup-account/check/',            auth_views.setup_account_check_view),
    path('auth/setup-account/',                  auth_views.setup_account_complete_view),

    # Authentication log (admin)
    path('auth-logs/', auth_views.auth_logs_view),

    # Users
    path('users/',          views.UserListCreateView.as_view()),
    path('users/<int:pk>/', views.UserDetailView.as_view()),

    # Password policy (super admin only)
    path('security/password-policy/', views.PasswordPolicyView.as_view()),

    # Companies
    path('companies/',          views.CompanyListCreateView.as_view()),
    path('companies/<int:pk>/', views.CompanyDetailView.as_view()),
    path('sites/<int:pk>/', views.SiteDetailView.as_view(), name='site-detail'),

    # Zones & conduits (Phase 2 SL)
    path('companies/<int:company_id>/zones/', views.ZoneListCreateView.as_view()),
    path('zones/<int:pk>/',                   views.ZoneDetailView.as_view()),

    # Type system
    path('types/',                                              views.TypeGroupListCreateView.as_view()),
    path('types/<int:pk>/',                                     views.TypeGroupDetailView.as_view()),
    path('types/<int:type_id>/subtypes/',                       views.SubtypeListCreateView.as_view()),
    path('subtypes/<int:pk>/',                                  views.SubtypeDetailView.as_view()),
    path('subtypes/<int:subtype_id>/import/',                   views.import_subtype_template_view),
    path('subtypes/<int:subtype_id>/phases/',                   views.PhaseListCreateView.as_view()),
    path('phases/<int:pk>/',                                    views.PhaseDetailView.as_view()),
    path('phases/<int:phase_id>/requirements/',                 views.RequirementListCreateView.as_view()),
    path('requirements/<int:pk>/',                              views.RequirementDetailView.as_view()),
    path('phases/<int:phase_id>/questions/',                    views.QuestionListCreateView.as_view()),
    path('questions/<int:pk>/',                                 views.QuestionDetailView.as_view()),

    # Checklists
    path('checklists/',          views.ChecklistListCreateView.as_view()),
    path('checklists/<int:pk>/', views.ChecklistDetailView.as_view()),
    path('audits/start/',        views.start_audit_view),
    path('checklists/<int:checklist_id>/assessment/', views.assessment_view),
    # Maturity Level (Phase 1)
    path('checklists/<int:checklist_id>/maturity/', views.maturity_view),
    path('checklists/<int:checklist_id>/maturity/<int:requirement_id>/',
         views.maturity_record_view),

    # Files
    path('checklists/<int:checklist_id>/files/',                   views.upload_file_view),
    path('checklists/<int:checklist_id>/files/<int:file_id>/download/', views.download_file_view),
    path('checklists/<int:checklist_id>/files/<int:file_id>/',     views.delete_file_view),
    path('checklists/<int:checklist_id>/files/<int:file_id>/history/', views.file_history_view),
    # Map one evidence file to extra questions (link/unlink, file itself untouched)
    path('checklists/<int:checklist_id>/files/<int:file_id>/links/',               views.file_links_view),
    path('checklists/<int:checklist_id>/files/<int:file_id>/links/<str:question_key>/', views.file_links_view),

    # Permissions
    path('checklists/<int:checklist_id>/permissions/',             views.ChecklistPermissionListView.as_view()),
    path('checklists/<int:checklist_id>/permissions/<int:perm_id>/', views.ChecklistPermissionDetailView.as_view()),

    # Background jobs (Celery)
    path('reports/generate/',                  job_views.generate_report_view),
    path('subtypes/<int:subtype_id>/import-async/', job_views.queue_template_import_view),
    path('assessments/recalculate/',           job_views.queue_recalculation_view),
    path('evidence/<int:file_id>/process/',    job_views.queue_evidence_processing_view),
    path('jobs/',                              job_views.jobs_view),
    path('jobs/<int:job_id>/',                 job_views.job_detail_view),
    path('jobs/<int:job_id>/download/',        job_views.job_download_view),

    # Revisions
    path('checklists/<int:checklist_id>/revisions/',               views.revisions_view),
    path('checklist-revisions/',                                   views.all_revisions_view),

    # Audit activity log (append-only, newest first)
    path('checklists/<int:checklist_id>/activities/',              views.activities_view),
    path('activities/',                                            views.all_activities_view),

    # Dashboard overview (role-aware)
    path('dashboard/',                                             views.dashboard_view),

    # Rule-based assistant

    # Rule-based application assistant
    path('assistant/ask/', assistant_views.assistant_ask_view, name='assistant-ask'),
    path('assistant/suggestions/', assistant_views.assistant_suggestions_view, name='assistant-suggestions'),

]
