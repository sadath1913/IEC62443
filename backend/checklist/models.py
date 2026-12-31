import uuid

from django.core.serializers import python
from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone
from django.db.models.signals import post_save
from django.dispatch import receiver


# ─────────────────────────────────────────────────────────────
#  Roles
# ─────────────────────────────────────────────────────────────

class Role(models.TextChoices):
    ADMIN   = 'admin',   'Admin'
    AUDITOR = 'auditor', 'Auditor'
    VIEWER  = 'viewer',  'Viewer'


class ApprovalStatus(models.TextChoices):
    PENDING  = 'pending',  'Pending approval'
    APPROVED = 'approved', 'Approved'
    REJECTED = 'rejected', 'Rejected'


class UserProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.VIEWER)

    # ── Registration / approval workflow ────────────────────────────────────
    employee_id      = models.CharField(max_length=60, blank=True)
    approval_status  = models.CharField(max_length=20, choices=ApprovalStatus.choices,
                                        default=ApprovalStatus.APPROVED)
    approved_by      = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL,
                                         related_name='approved_users')
    approved_at      = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.CharField(max_length=300, blank=True)

    # ── Password lifecycle ──────────────────────────────────────────────────
    must_change_password = models.BooleanField(default=False)
    password_changed_at  = models.DateTimeField(null=True, blank=True)
    password_expiry_days = models.PositiveIntegerField(default=0,
        help_text='0 = expiry disabled. Otherwise 180-365 days.')

    # ── Multi-factor authentication (TOTP, RFC 6238) — optional per user ─────
    mfa_enabled     = models.BooleanField(default=False)
    mfa_secret      = models.CharField(max_length=200, blank=True, default='')   # AES-GCM encrypted
    mfa_last_step   = models.BigIntegerField(default=0)                            # replay protection

    # ── Lockout ─────────────────────────────────────────────────────────────
    failed_attempts = models.PositiveIntegerField(default=0)
    locked_until    = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"{self.user.username} ({self.role})"


class PasswordHistory(models.Model):
    """Stores previous password *hashes* so the last N can never be reused."""
    user          = models.ForeignKey(User, on_delete=models.CASCADE, related_name='password_history')
    password_hash = models.CharField(max_length=256)
    created_at    = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class AuthEvent(models.Model):
    """Authentication audit log — logins, failures, logouts, lockouts, resets."""
    class Event(models.TextChoices):
        LOGIN_SUCCESS   = 'login_success',   'Login successful'
        LOGIN_FAILED    = 'login_failed',    'Login failed'
        LOGOUT          = 'logout',          'Logout'
        PASSWORD_CHANGE = 'password_change', 'Password changed'
        PASSWORD_RESET  = 'password_reset',  'Password reset requested'
        LOCKOUT         = 'lockout',         'Account locked'
        REGISTER        = 'register',        'Registration submitted'
        APPROVED        = 'approved',        'Registration approved'
        REJECTED        = 'rejected',        'Registration rejected'
        DISABLED        = 'disabled',        'Account disabled'
        ENABLED         = 'enabled',         'Account enabled'
        SETUP_EMAIL     = 'setup_email',     'Account setup email sent / failed'
        SETUP_COMPLETE  = 'setup_complete',  'Account setup completed'

    user       = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL,
                                   related_name='auth_events')
    username   = models.CharField(max_length=150, blank=True)
    event      = models.CharField(max_length=30, choices=Event.choices)
    ip_address = models.CharField(max_length=45, blank=True)
    user_agent = models.CharField(max_length=400, blank=True)
    detail     = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        indexes  = [
            models.Index(fields=['-created_at'], name='checklist_a_created_9f1a0e_idx'),
            models.Index(fields=['event'],       name='checklist_a_event_3c7bb2_idx'),
        ]

    def __str__(self):
        return f"{self.username} — {self.event} @ {self.created_at:%Y-%m-%d %H:%M}"


class PasswordResetToken(models.Model):
    """Forgot-password token. Single use, short TTL.

    Only a SHA-256 hash of the secret is stored (``token_hash``); the raw value exists only in the
    e-mail sent to the account's registered address. ``token_hash`` is NULL for rows created by older
    versions (those cannot be redeemed any more; they expired after 30 minutes anyway).
    """
    id         = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user       = models.ForeignKey(User, on_delete=models.CASCADE, related_name='reset_tokens')
    token_hash = models.CharField(max_length=64, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    used_at    = models.DateTimeField(null=True, blank=True)


class UsedCaptcha(models.Model):
    """A CAPTCHA challenge that has already been answered (rightly OR wrongly).

    Challenges are stateless signed tokens; recording the SHA-256 of every token that was submitted
    makes each one single-use, so it can neither be replayed nor used for repeated guessing.
    Rows are only needed for the token lifetime and are purged automatically.
    """
    digest  = models.CharField(max_length=64, unique=True)
    used_at = models.DateTimeField(default=timezone.now, db_index=True)


class AuthThrottle(models.Model):
    """Fixed-window rate-limit / temporary-block counter for the unauthenticated endpoints
    (login, forgot-password, reset, register). Keys never contain raw user input (hashed)."""
    key           = models.CharField(max_length=190, unique=True)
    count         = models.PositiveIntegerField(default=0)
    window_start  = models.DateTimeField(default=timezone.now)
    blocked_until = models.DateTimeField(null=True, blank=True)
    updated_at    = models.DateTimeField(auto_now=True, db_index=True)


class AccountSetupToken(models.Model):
    """Single-use, time-limited token that lets an ADMIN-ACTIVATED user choose their first password.

    Only a SHA-256 hash of the token is stored (the raw token exists only in the e-mailed link).
    """
    class EmailStatus(models.TextChoices):
        PENDING = 'pending', 'Sending'
        SENT    = 'sent',    'Sent'
        FAILED  = 'failed',  'Failed'

    user         = models.ForeignKey(User, on_delete=models.CASCADE, related_name='setup_tokens')
    token_hash   = models.CharField(max_length=64, unique=True)
    created_at   = models.DateTimeField(auto_now_add=True)
    expires_at   = models.DateTimeField()
    used_at      = models.DateTimeField(null=True, blank=True)
    created_by   = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    email_status = models.CharField(max_length=8, choices=EmailStatus.choices, default=EmailStatus.PENDING)
    last_sent_at = models.DateTimeField(null=True, blank=True)
    send_error   = models.CharField(max_length=300, blank=True, default='')
    send_count   = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['-created_at']


class Company(models.Model):
    """Client company an audit is conducted for. Reusable across audits."""
    name       = models.CharField(max_length=200, unique=True)
    sector     = models.CharField(max_length=120, blank=True)
    contact    = models.CharField(max_length=200, blank=True)
    notes      = models.TextField(blank=True)
    created_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL,
                                   related_name='created_companies')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']
        verbose_name_plural = 'Companies'

    def __str__(self):
        return self.name


def default_sl_vector():
    """Empty SL vector — {} means no targets set (keys added as FR1..FR7)."""
    return {}

class Zone(models.Model):
    """A zone or conduit (IEC 62443-3-2) within a company/site/system.

    SL-T (target, from the 3-2 risk assessment) and optional SL-C
    (capability declared by vendor/system) are each a vector of 7 values
    (0..4), one per Foundational Requirement FR1..FR7, stored as
    {"FR1": 2, ..., "FR7": 3}. SL-A (achieved) is computed per checklist
    (one SL checklist per zone/conduit in an audit group) — never stored.
    """

    class Kind(models.TextChoices):
        ZONE = 'zone', 'Zone'
        CONDUIT = 'conduit', 'Conduit'

    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='zones'
    )

    site = models.ForeignKey(
        'Site',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='zones'
    )

    system = models.ForeignKey(
        'System',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='zones'
    )

    name = models.CharField(max_length=200)

    kind = models.CharField(
        max_length=8,
        choices=Kind.choices,
        default=Kind.ZONE
    )

    description = models.TextField(blank=True)

    sl_t = models.JSONField(
        default=default_sl_vector,
        blank=True
    )

    sl_c = models.JSONField(
        default=default_sl_vector,
        blank=True
    )

    # Link to the 3-2 risk assessment outcome behind the SL-T vector.
    sl_t_rationale = models.TextField(blank=True)

    # Basis of the SL-T decision (client input).
    sl_t_decision_source = models.CharField(
        max_length=24,
        blank=True,
        default=''
    )

    sl_t_client_contact = models.CharField(
        max_length=200,
        blank=True,
        default=''
    )

    created_by = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='created_zones'
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        
    def __str__(self):
        return f"{self.company.name} / {self.name} ({self.kind})"


class PasswordPolicy(models.Model):
    """Site-wide password expiry policy. Singleton — only pk=1 is ever used.
    Configurable by the super admin only (see permissions.IsSuperAdmin)."""
    DEFAULT_EXPIRY_DAYS = 90          # requirement NFR-10: 90-day expiry
    expiry_days = models.PositiveIntegerField(default=90,
        help_text='Force every user to change their password after this many days. 0 = disabled.')
    updated_by  = models.ForeignKey(User, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name='+')
    updated_at  = models.DateTimeField(auto_now=True)

    @classmethod
    def current(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return f'Password policy — expires after {self.expiry_days or "never"} days'


class SystemSettings(models.Model):
    """Admin-configurable session / lockout settings. Singleton (pk=1).

    * lockout_minutes      — how long an account stays locked after 5
      consecutive failed sign-ins (the 5-attempt threshold itself is fixed).
    * idle_timeout_minutes — sliding session idle timeout (default 30).
    """
    DEFAULT_LOCKOUT_MINUTES = 30
    DEFAULT_IDLE_TIMEOUT_MINUTES = 30

    lockout_minutes = models.PositiveIntegerField(default=DEFAULT_LOCKOUT_MINUTES)
    idle_timeout_minutes = models.PositiveIntegerField(default=DEFAULT_IDLE_TIMEOUT_MINUTES)
    updated_by = models.ForeignKey(User, null=True, blank=True,
                                   on_delete=models.SET_NULL, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = 'System settings'
        constraints = [
            models.CheckConstraint(check=models.Q(lockout_minutes__gte=1, lockout_minutes__lte=1440),
                                   name='ck_sys_lockout_range'),
            models.CheckConstraint(check=models.Q(idle_timeout_minutes__gte=1, idle_timeout_minutes__lte=480),
                                   name='ck_sys_idle_range'),
        ]

    @classmethod
    def current(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return f'Lockout {self.lockout_minutes} min · idle timeout {self.idle_timeout_minutes} min'


@receiver(post_save, sender=User)
def create_or_sync_profile(sender, instance, created, **kwargs):
    if created:
        if instance.is_superuser:
            role = Role.ADMIN
        else:
            count = User.objects.filter(is_superuser=False).count()
            role = Role.ADMIN if count == 1 else Role.VIEWER
        UserProfile.objects.get_or_create(user=instance, defaults={'role': role})
    else:
        if instance.is_superuser:
            profile, _ = UserProfile.objects.get_or_create(
                user=instance, defaults={'role': Role.ADMIN}
            )
            if profile.role != Role.ADMIN:
                profile.role = Role.ADMIN
                profile.save(update_fields=['role'])


# ─────────────────────────────────────────────────────────────
#  Checklist Type System  (built-in + custom)
# ─────────────────────────────────────────────────────────────

DEFAULT_STANDARD_FEATURES = {
    'evidence_upload':     True,    # Allow evidence files
    'evidence_versioning': True,    # Keep every previous version
    'ml_enabled':          False,   # Maturity Level assessment per requirement
    'sl_enabled':          False,   # Security Level assessment per zone/conduit (Phase 2)
}

# NOTE (ML/SL retired): Maturity Level / Security Level columns remain in the
# database and in migration history so they can be reintroduced later, but
# nothing in the active application reads them anymore. ML_LEVELS and
# default_ml_applicable are kept only because historical field defaults
# reference them.
ML_LEVELS = [1, 2, 3, 4]


def default_standard_features():
    """Callable default — every standard gets its own copy."""
    return dict(DEFAULT_STANDARD_FEATURES)


def default_ml_applicable():
    return list(ML_LEVELS)


def normalize_features(raw):
    """Merge a stored feature map onto the defaults so new flags added in a
    later release always resolve.

    Phase 1 re-enables the ``ml_enabled`` / ``sl_enabled`` keys (default
    False). Legacy rows seeded by migration 0009 carry stale values for
    these keys; migration 0021 resets them explicitly to False so no
    standard silently switches features on — enable them from the UI.
    """
    out = dict(DEFAULT_STANDARD_FEATURES)
    if isinstance(raw, dict):
        for key in DEFAULT_STANDARD_FEATURES:
            if key in raw:
                out[key] = bool(raw[key])
        # Ignore any other legacy keys (e.g. auto_ml / auto_sl).
    if not out['evidence_upload']:
        out['evidence_versioning'] = False
    return out


class ChecklistTypeGroup(models.Model):
    """A standard, e.g. "IEC 62443-2-4". Owns the feature configuration that
    decides which capabilities (currently: evidence) its checklists expose."""
    label      = models.CharField(max_length=200)
    # e.g. "IEC 62443-2-4" — machine friendly identifier for the standard
    standard_code = models.CharField(max_length=60, blank=True)
    # Configurable, standard-specific feature switches (see DEFAULT_STANDARD_FEATURES)
    features   = models.JSONField(default=default_standard_features, blank=True)
    # Retired ML storage (kept for history; not used by the active workflow)
    ml_levels  = models.PositiveSmallIntegerField(default=4)
    is_builtin = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        User, null=True, blank=True,
        on_delete=models.SET_NULL, related_name='created_types'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['is_builtin', 'label']   # built-ins first

    @property
    def resolved_features(self):
        return normalize_features(self.features)

    @property
    def part(self):
        """IEC 62443 part this standard covers ('2-1', '2-4', …) or ''."""
        import re as _re
        m = _re.search(r'62443[-\s]?(\d)[-\s]?(\d+)', f'{self.standard_code} {self.label}', _re.I)
        if m:
            return f'{m.group(1)}-{m.group(2)}'
        m = _re.fullmatch(r'\s*(\d)[-\s](\d+)\s*', self.standard_code or '')
        return f'{m.group(1)}-{m.group(2)}' if m else ''

    def __str__(self):
        return self.label


class ChecklistSubtype(models.Model):
    type_group = models.ForeignKey(
        ChecklistTypeGroup, on_delete=models.CASCADE, related_name='subtypes'
    )
    label = models.CharField(max_length=200)
    order = models.PositiveIntegerField(default=0)

    # Retired SL-T storage (kept for history; not used by the active workflow)
    sl_target = models.SmallIntegerField(null=True, blank=True,
        help_text='Retired: formerly the IEC 62443 SL-T for this subtype/zone')

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return f"{self.type_group.label} / {self.label}"


class ChecklistPhaseTemplate(models.Model):
    subtype = models.ForeignKey(
        ChecklistSubtype, on_delete=models.CASCADE, related_name='phases'
    )
    label = models.CharField(max_length=200)
    order = models.PositiveIntegerField(default=0)

    # Retired SL-T storage (kept for history; not used by the active workflow)
    sl_target = models.SmallIntegerField(null=True, blank=True,
        help_text='Retired: formerly the SL-T override for this phase')

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return self.label


class Requirement(models.Model):
    """A Base Requirement (BR) or Requirement Enhancement (RE) inside a
    Summary Level, e.g. "SP.01.01 BR" or "SP.01.01 RE(1)".

    Hierarchy:
        Standard (ChecklistTypeGroup)
          → Summary Level (ChecklistPhaseTemplate)
            → BR / RE (Requirement)
              → Evaluation criteria (QuestionTemplate)
                → Evidence (ChecklistFile, mapped per question)
    """
    class Kind(models.TextChoices):
        NONE = '', 'Not applicable'
        BR = 'br', 'Base Requirement'
        RE = 're', 'Requirement Enhancement'

    phase       = models.ForeignKey(
        ChecklistPhaseTemplate, on_delete=models.CASCADE, related_name='requirements'
    )
    code        = models.CharField(max_length=128, blank=True)  # e.g. SP.01.01, or long 2-1 IDs like NET 1.2 (...)
    kind        = models.CharField(max_length=4, choices=Kind.choices, blank=True, default=Kind.NONE)
    re_number   = models.PositiveSmallIntegerField(default=0)    # 0 for BR, 1..n for RE(n)
    title       = models.CharField(max_length=300, blank=True)
    description = models.TextField(blank=True)
    order       = models.PositiveIntegerField(default=0)

    # Retired ML/SL storage (kept for history; not used by the active workflow)
    ml_applicable = models.JSONField(default=default_ml_applicable, blank=True)
    sl_target   = models.SmallIntegerField(null=True, blank=True)
    weightage   = models.FloatField(default=1.0)

    # Tagging: IEC 62443 part = standard, clause = code; domain + free tags here.
    # (site / system / business unit / audit cycle are tagged on the audit.)
    domain      = models.CharField(max_length=120, blank=True, default='')
    tags        = models.JSONField(default=list, blank=True)

    # Phase 2 (SL): Foundational Requirement (1..7) this SR/RE belongs to,
    # and the lowest SL at which it applies (1..4, from the licensed
    # IEC 62443-3-3 / 4-2 tables, loaded via template import). Null =
    # not mapped (excluded from SL computation with a warning). Do NOT
    # confuse min_sl with the retired sl_target above (different meaning).
    foundational_req = models.SmallIntegerField(null=True, blank=True)
    min_sl           = models.SmallIntegerField(null=True, blank=True)

    class Meta:
        ordering = ['order', 'id']
        constraints = [
            models.CheckConstraint(
                check=models.Q(foundational_req__isnull=True) |
                      models.Q(foundational_req__gte=1, foundational_req__lte=7),
                name='ck_requirement_fr_range'),
            models.CheckConstraint(
                check=models.Q(min_sl__isnull=True) |
                      models.Q(min_sl__gte=1, min_sl__lte=4),
                name='ck_requirement_min_sl_range'),
        ]

    @property
    def label(self):
        if self.kind == self.Kind.RE:
            suffix = f'RE({self.re_number or 1})'
        elif self.kind == self.Kind.BR:
            suffix = 'BR'
        else:
            return (self.code or '').strip()
        return f'{self.code} {suffix}'.strip()

    def __str__(self):
        return f'{self.label} — {self.title}'.strip(' —')


class FieldType(models.TextChoices):
    COMPLIANCE = 'compliance', 'Compliance (Yes/Partial/No/N/A)'
    RADIO      = 'radio',      'Radio Buttons'
    CHECKBOX   = 'checkbox',   'Checkboxes'
    TEXT       = 'text',       'Short Text Input'
    TEXTAREA   = 'textarea',   'Long Text Area'
    FILE       = 'file',       'File Upload'


class QuestionTemplate(models.Model):
    phase       = models.ForeignKey(
        ChecklistPhaseTemplate, on_delete=models.CASCADE, related_name='questions'
    )
    # Optional BR/RE this evaluation criterion belongs to. Null on legacy
    # questions — those behave as a standalone requirement of their own.
    requirement = models.ForeignKey(
        'Requirement', null=True, blank=True,
        on_delete=models.SET_NULL, related_name='questions'
    )
    # Retired ML/SL storage (kept for history; not used by the active workflow)
    ml_applicable = models.JSONField(default=default_ml_applicable, blank=True)
    ref         = models.CharField(max_length=128, blank=True)
    title       = models.CharField(max_length=300)
    text        = models.TextField()
    field_types = models.JSONField(default=list)
    # e.g. ['compliance', 'textarea'] or ['radio', 'text', 'file']
    options     = models.JSONField(default=list)
    # for radio/checkbox: [{"label": "Yes", "value": "yes"}, ...]
    placeholder      = models.CharField(max_length=500, blank=True)
    required         = models.BooleanField(default=False)
    order            = models.PositiveIntegerField(default=0)

    # ── Assessor guidance (from bulk Excel/CSV template import) ────────────
    guidance          = models.TextField(blank=True)
    evidence_required = models.TextField(blank=True)
    # Retired ML/SL storage (kept for history; not used by the active workflow)
    ml_evidence       = models.JSONField(default=dict, blank=True)

    sl_target        = models.SmallIntegerField(null=True, blank=True,
        help_text='Retired: formerly the question-level SL-T override')

    # ── Scoring ──────────────────────────────────────────────────────────────
    # max_score is auto-derived from options (max of all option scores).
    # Kept as a denormalised field for quick queryset aggregation.
    max_score        = models.PositiveIntegerField(default=0)

    # ── Custom weightage for weighted scoring ───────────────────────────────
    # Default 1.0 means equal weight. Higher value = more impact on audit score.
    weightage        = models.FloatField(default=1.0,
        help_text='Custom weightage for weighted scoring (default 1.0)')
    # Each option carries a "score" key, e.g.:
    #   {"label": "Yes", "value": "yes", "_for": "compliance", "score": 5}

    # ── File upload configuration ─────────────────────────────────────────────
    file_required    = models.BooleanField(default=False)
    # Retirement: retired questions are hidden from new audits but kept for
    # audits that already hold answers (history is never lost).
    is_active        = models.BooleanField(default=True, db_index=True)
    retired_at       = models.DateTimeField(null=True, blank=True)
    retired_by       = models.ForeignKey(User, null=True, blank=True,
                                         on_delete=models.SET_NULL, related_name='+')
    allowed_types    = models.JSONField(default=list)
    # e.g. ["pdf", "docx", "jpg", "png"]  — empty = allow all
    max_file_size_mb = models.PositiveIntegerField(default=10)
    max_files        = models.PositiveIntegerField(default=5)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return f"{self.ref} {self.title}"


# ─────────────────────────────────────────────────────────────
#  Checklist (instance)
# ─────────────────────────────────────────────────────────────

class Checklist(models.Model):
    title          = models.CharField(max_length=200)
    client         = models.CharField(max_length=200)
    author         = models.ForeignKey(User, on_delete=models.CASCADE, related_name='checklists')
    date           = models.DateField()
    remarks        = models.TextField(blank=True)
    # Legacy string fields kept for display
    checklist_type = models.CharField(max_length=200, blank=True)
    subtype        = models.CharField(max_length=200, blank=True)
    # FK to structured type system
    subtype_obj    = models.ForeignKey(
        ChecklistSubtype, null=True, blank=True,
        on_delete=models.SET_NULL, related_name='checklists'
    )
    # Company the audit is conducted for (new multi-checklist audit flow)
    company        = models.ForeignKey(
        'Company', null=True, blank=True,
        on_delete=models.SET_NULL, related_name='checklists'
    )
    # Groups several checklists created together into one logical audit
    audit_group    = models.UUIDField(null=True, blank=True, db_index=True)
    responses      = models.JSONField(default=dict)
    is_complete    = models.BooleanField(default=False)
    # Tags used for dashboards / filtering (site falls back to Company.site).
    site_record = models.ForeignKey(
        'Site',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='checklists'
    )
    system_name    = models.CharField(max_length=200, blank=True, default='')
    business_unit  = models.CharField(max_length=200, blank=True, default='')
    audit_cycle    = models.CharField(max_length=100, blank=True, default='')
    domain         = models.CharField(max_length=120, blank=True, default='')
    # Archive: completed audits become read-only historical records and can
    # never be deleted (see checklist.governance).
    is_archived    = models.BooleanField(default=False, db_index=True)
    archived_at    = models.DateTimeField(null=True, blank=True)
    archived_by    = models.ForeignKey(User, null=True, blank=True,
                                       on_delete=models.SET_NULL, related_name='+')
    # Phase 1 (ML): audit-wide default maturity target (1..4, null = unset).
    # Per-requirement overrides live on RequirementMaturity.ml_target.
    ml_target_default = models.SmallIntegerField(null=True, blank=True)
    # Phase 2 (SL): zone/conduit this checklist assesses (one SL checklist
    # per zone/conduit in an audit group; null for non-SL audits).
    zone = models.ForeignKey('Zone', null=True, blank=True,
                             on_delete=models.PROTECT, related_name='checklists')
    created_at     = models.DateTimeField(auto_now_add=True)
    updated_at     = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    @property
    def standard(self):
        return self.subtype_obj.type_group if self.subtype_obj_id else None

    @property
    def effective_site(self):
        return self.site_record.name.strip() if self.site_record_id and self.site_record.name else ''
    
    def delete(self, *args, **kwargs):
        if self.is_archived:
            from django.db.models import ProtectedError
            raise ProtectedError('Archived audits are permanent records and cannot be deleted.', [self])
        return super().delete(*args, **kwargs)

    @property
    def features(self):
        """Feature switches inherited from the standard this audit belongs to."""
        std = self.standard
        return normalize_features(std.features if std else None)

    def __str__(self):
        return f"{self.title} — {self.client}"


# ─────────────────────────────────────────────────────────────
#  Maturity Level (Phase 1) — per-requirement assessor assessment
# ─────────────────────────────────────────────────────────────

class RequirementMaturity(models.Model):
    """Assessor-set Maturity Level for one requirement in one audit.

    ML scale (whole numbers only): 0 = not addressed, 1 = Initial,
    2 = Managed, 3 = Defined/Practiced, 4 = Improving. Null = not yet
    assessed. ``not_applicable`` excludes the requirement from scores and
    aggregates (exclusion is visible in reports). ``ml_target`` is the
    per-requirement override; when null the audit-wide
    ``Checklist.ml_target_default`` applies.
    """

    checklist = models.ForeignKey(Checklist, on_delete=models.CASCADE,
                                  related_name='maturity_records')
    requirement = models.ForeignKey(Requirement, on_delete=models.CASCADE,
                                    related_name='maturity_records')
    ml_achieved = models.SmallIntegerField(null=True, blank=True)
    ml_target = models.SmallIntegerField(null=True, blank=True)
    not_applicable = models.BooleanField(default=False)
    rationale = models.TextField(blank=True)
    override_reason = models.TextField(blank=True)
    # Decision basis — ML / Target-SL decisions are made from client input.
    class Source(models.TextChoices):
        NONE        = '', 'Not recorded'
        CLIENT      = 'client_input', 'Client input'
        DOCUMENTS   = 'document_review', 'Document review'
        INTERVIEW   = 'interview', 'Interview'
        OBSERVATION = 'observation', 'Site observation'
        JUDGEMENT   = 'assessor_judgement', 'Assessor judgement'
    decision_source   = models.CharField(max_length=24, choices=Source.choices, blank=True, default='')
    client_contact    = models.CharField(max_length=200, blank=True, default='')
    client_input_note = models.TextField(blank=True, default='')
    # Target Security Level decision for this requirement (0..4, null = none).
    sl_target         = models.SmallIntegerField(null=True, blank=True)
    assessed_by = models.ForeignKey(User, null=True, blank=True,
                                    on_delete=models.SET_NULL,
                                    related_name='maturity_assessments')
    assessed_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['checklist', 'requirement'],
                                    name='uniq_maturity_checklist_requirement'),
            models.CheckConstraint(
                check=models.Q(ml_achieved__isnull=True) |
                      models.Q(ml_achieved__gte=0, ml_achieved__lte=4),
                name='ck_maturity_achieved_range'),
            models.CheckConstraint(
                check=models.Q(ml_target__isnull=True) |
                      models.Q(ml_target__gte=1, ml_target__lte=4),
                name='ck_maturity_target_range'),
            models.CheckConstraint(
                check=models.Q(sl_target__isnull=True) |
                      models.Q(sl_target__gte=0, sl_target__lte=4),
                name='ck_maturity_sl_target_range'),
        ]
        indexes = [
            models.Index(fields=['checklist', 'requirement'],
                         name='maturity_checklist_req_idx'),
        ]

    def __str__(self):
        return f"ML {self.checklist_id}/{self.requirement_id}: {self.ml_achieved}"


# ─────────────────────────────────────────────────────────────
#  File Uploads (answers with attachments)
# ─────────────────────────────────────────────────────────────

class ChecklistFile(models.Model):
    SCOPE_QUESTION    = 'question'
    SCOPE_REQUIREMENT = 'requirement'
    SCOPE_PHASE       = 'phase'
    SCOPE_CHECKLIST   = 'checklist'
    SCOPE_CHOICES = [
        (SCOPE_QUESTION,    'Linked to a question'),
        (SCOPE_REQUIREMENT, 'Linked to a BR/RE requirement'),
        (SCOPE_PHASE,       'Linked to a summary level'),
        (SCOPE_CHECKLIST,   'Linked to entire checklist'),
    ]

    checklist     = models.ForeignKey(Checklist, on_delete=models.CASCADE, related_name='files')
    question_key  = models.CharField(max_length=300)   # q id, "phase_<id>", or "checklist"
    # Extra question links live in EvidenceQuestionMapping (explicit M2M).
    scope         = models.CharField(max_length=20, choices=SCOPE_CHOICES, default=SCOPE_QUESTION)
    file          = models.FileField(upload_to='checklist_files/%Y/%m/')
    original_name = models.CharField(max_length=500)
    mime_type     = models.CharField(max_length=200, blank=True)
    size_bytes    = models.PositiveBigIntegerField(default=0)
    uploaded_by   = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    uploaded_at   = models.DateTimeField(auto_now_add=True)

    # ── Evidence integrity & versioning ──────────────────────────────────────
    # SHA-256 of the stored bytes — lets an auditor prove the file was not
    # altered after upload.
    sha256        = models.CharField(max_length=64, blank=True, db_index=True)
    # Version number within (checklist, question_key, original_name).
    version       = models.PositiveIntegerField(default=1)
    # Only the newest version of a document is "current"; older versions are
    # preserved (never deleted) for the audit trail.
    is_current    = models.BooleanField(default=True)
    replaces      = models.ForeignKey('self', null=True, blank=True,
                                      on_delete=models.SET_NULL, related_name='superseded_by')
    # Maturity Level this evidence demonstrates (retired storage; the
    # active workflow no longer assigns or filters by ML).
    ml_level      = models.SmallIntegerField(null=True, blank=True, db_index=True)
    # Phase 1 (ML): what kind of maturity evidence is this file?
    # '' = unspecified (legacy uploads), otherwise procedure / record / metric.
    EVIDENCE_KINDS = [
        ('', 'Unspecified'),
        ('procedure', 'Procedure / policy / training'),
        ('record', 'Operating record'),
        ('metric', 'Metric / analysis / improvement'),
    ]
    evidence_kind = models.CharField(max_length=12, blank=True, default='', choices=EVIDENCE_KINDS)
    # Evidence metadata (FR-15) + integrity state (NFR-13)
    title         = models.CharField(max_length=200, blank=True, default='')
    description   = models.TextField(blank=True, default='')
    INTEGRITY = [('unverified', 'Not yet verified'), ('ok', 'Hash verified'), ('mismatch', 'HASH MISMATCH')]
    integrity_status     = models.CharField(max_length=12, choices=INTEGRITY, default='unverified')
    integrity_checked_at = models.DateTimeField(null=True, blank=True)
    encrypted     = models.BooleanField(default=False)    # AES-256-GCM at rest

    class Meta:
        ordering = ['-uploaded_at']
        indexes  = [models.Index(fields=['checklist', 'question_key'],
                                 name='checklist_c_checkli_9f1c1c_idx')]

    def __str__(self):
        return f"{self.original_name} (v{self.version})"


class EvidenceQuestionMapping(models.Model):
    """Explicit many-to-many link between one evidence item and one question.

    One evidence item can satisfy multiple questions and one question can
    cite multiple evidence items. The mapping is audit-specific: it always
    belongs to exactly one checklist (audit) and the linked evidence must
    belong to that same audit. Rows are never updated in place except for
    their notes — unmapping deletes the row, so the audit trail stays honest.
    """
    evidence     = models.ForeignKey(ChecklistFile, on_delete=models.CASCADE,
                                     related_name='question_mappings')
    checklist    = models.ForeignKey(Checklist, on_delete=models.CASCADE,
                                     related_name='evidence_mappings')
    question_key = models.CharField(max_length=300)   # QuestionTemplate id as string
    notes        = models.TextField(blank=True)        # why this evidence applies here
    created_by   = models.ForeignKey(User, null=True, blank=True,
                                     on_delete=models.SET_NULL, related_name='+')
    created_at   = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']
        constraints = [
            models.UniqueConstraint(fields=['evidence', 'question_key'],
                                    name='uniq_evidence_question'),
        ]
        indexes = [
            models.Index(fields=['checklist', 'question_key'],
                         name='evmap_checklist_question_idx'),
        ]

    def __str__(self):
        return f"evidence #{self.evidence_id} → Q {self.question_key}"


# ─────────────────────────────────────────────────────────────
#  Per-Checklist Permissions  (admin overrides)
# ─────────────────────────────────────────────────────────────

class ChecklistPermission(models.Model):
    class AccessLevel(models.TextChoices):
        VIEW = 'view', 'Can View'
        EDIT = 'edit', 'Can Edit'

    checklist    = models.ForeignKey(Checklist, on_delete=models.CASCADE, related_name='permissions')
    user         = models.ForeignKey(User, on_delete=models.CASCADE, related_name='checklist_permissions')
    access_level = models.CharField(max_length=10, choices=AccessLevel.choices, default=AccessLevel.VIEW)
    granted_by   = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='granted_permissions')
    granted_at   = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [('checklist', 'user')]

    def __str__(self):
        return f"{self.user.username} → {self.checklist.title} ({self.access_level})"


# ─────────────────────────────────────────────────────────────
#  Audit / Revision History
# ─────────────────────────────────────────────────────────────

class ChecklistRevision(models.Model):
    checklist          = models.ForeignKey(Checklist, on_delete=models.CASCADE, related_name='revisions')
    edited_by          = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    edited_at          = models.DateTimeField(auto_now_add=True)
    responses_snapshot = models.JSONField()   # full responses at this point
    is_complete        = models.BooleanField(default=False)
    note               = models.CharField(max_length=300, blank=True)  # e.g. "Auto-save", "Submitted"

    class Meta:
        ordering = ['-edited_at']

    def __str__(self):
        return f"{self.checklist.title} @ {self.edited_at:%Y-%m-%d %H:%M}"


# ─────────────────────────────────────────────────────────────
#  Audit Activity Log  (append-only, compliance traceability)
# ─────────────────────────────────────────────────────────────

class AuditActivity(models.Model):
    """One immutable record of something that happened to an audit.

    Append-only from the application UI: rows are created, never updated or
    deleted by normal views (only the audit's own deletion nulls the FK —
    the row itself, with its audit snapshot in metadata, is retained).
    Authentication/security events keep living in AuthEvent; this table is
    the audit-trail for audit content and configuration.
    """
    class Event(models.TextChoices):
        AUDIT_CREATED     = 'audit.created',     'Audit created'
        AUDIT_UPDATED     = 'audit.updated',     'Audit updated'
        AUDIT_COMPLETED   = 'audit.completed',   'Audit completed'
        AUDIT_REOPENED    = 'audit.reopened',    'Audit reopened'
        AUDIT_DELETED     = 'audit.deleted',     'Audit deleted'
        RESPONSE_CHANGED  = 'response.changed',  'Response changed'
        COMPLIANCE_CHANGED = 'compliance.changed', 'Compliance status changed'
        NOTE_CHANGED      = 'note.changed',      'Question note changed'
        QUESTION_ADDED    = 'question.added',    'Question template added'
        QUESTION_UPDATED  = 'question.updated',  'Question template updated'
        QUESTION_DELETED  = 'question.deleted',  'Question template deleted'
        EVIDENCE_UPLOADED = 'evidence.uploaded', 'Evidence uploaded'
        EVIDENCE_VERSIONED = 'evidence.versioned', 'Evidence version updated'
        EVIDENCE_DELETED  = 'evidence.deleted',  'Evidence deleted'
        EVIDENCE_RESTORED = 'evidence.restored', 'Evidence restored'
        EVIDENCE_MAPPED   = 'evidence.mapped',   'Evidence mapped to question'
        EVIDENCE_UNMAPPED = 'evidence.unmapped', 'Evidence unmapped from question'
        EVIDENCE_NOTE_CHANGED = 'evidence.note_changed', 'Evidence mapping note updated'
        PERMISSION_GRANTED = 'permission.granted', 'Permission granted'
        PERMISSION_REVOKED = 'permission.revoked', 'Permission revoked'
        REQUIREMENT_ADDED   = 'requirement.added',   'Requirement added'
        REQUIREMENT_UPDATED = 'requirement.updated', 'Requirement updated'
        REQUIREMENT_DELETED = 'requirement.deleted', 'Requirement deleted'
        REPORT_GENERATED  = 'report.generated',  'Report generated'
        MATURITY_CHANGED  = 'maturity.changed',  'Maturity level changed'
        MATURITY_TARGET_CHANGED = 'maturity.target_changed', 'Maturity target changed'
        ZONE_CREATED      = 'zone.created',      'Zone created'
        ZONE_UPDATED      = 'zone.updated',      'Zone updated'
        ZONE_DELETED      = 'zone.deleted',      'Zone deleted'
        ZONE_SL_T_CHANGED = 'zone.sl_t_changed', 'Zone SL-T changed'
        # ── Consolidated audit trail: authentication & administration ──────
        AUTH_LOGIN        = 'auth.login',        'User signed in'
        AUTH_LOGOUT       = 'auth.logout',       'User signed out'
        AUTH_LOGIN_FAILED = 'auth.login_failed', 'Sign-in failed'
        AUTH_LOCKOUT      = 'auth.lockout',      'Account locked'
        AUTH_PASSWORD     = 'auth.password',     'Password changed / reset'
        AUTH_REGISTRATION = 'auth.registration', 'Registration submitted / decided'
        USER_CREATED      = 'user.created',      'User created'
        USER_UPDATED      = 'user.updated',      'User updated'
        USER_DELETED      = 'user.deleted',      'User deleted'
        USER_ROLE_CHANGED = 'user.role_changed', 'User role changed'
        USER_DISABLED     = 'user.disabled',     'User disabled'
        USER_ENABLED      = 'user.enabled',      'User enabled'
        COMPANY_CREATED   = 'company.created',   'Company created'
        COMPANY_UPDATED   = 'company.updated',   'Company updated'
        COMPANY_DELETED   = 'company.deleted',   'Company deleted'
        SETTINGS_CHANGED  = 'settings.changed',  'System settings changed'
        QUESTION_RETIRED  = 'question.retired',  'Question retired'
        QUESTION_RESTORED = 'question.restored', 'Question restored'
        FINDING_CREATED   = 'finding.created',   'Finding created'
        FINDING_UPDATED   = 'finding.updated',   'Finding updated'
        FINDING_DELETED   = 'finding.deleted',   'Finding deleted'
        FINDING_STATUS    = 'finding.status',    'Finding status changed'
        REMEDIATION_CREATED = 'remediation.created', 'Remediation action created'
        REMEDIATION_UPDATED = 'remediation.updated', 'Remediation action updated'
        REMEDIATION_DELETED = 'remediation.deleted', 'Remediation action deleted'
        REMEDIATION_STATUS  = 'remediation.status',  'Remediation status changed'
        AUDIT_ARCHIVED    = 'audit.archived',    'Audit archived'
        AUTH_MFA          = 'auth.mfa',          'Two-factor authentication changed'
        EVIDENCE_INTEGRITY = 'evidence.integrity', 'Evidence integrity check failed'
        BACKUP_RUN        = 'system.backup',     'Backup run'
        ASSET_IMPORTED    = 'asset.imported',    'Asset inventory imported'
        REPORT_EXPORTED   = 'report.exported',   'Report exported'

    checklist    = models.ForeignKey(Checklist, null=True, blank=True,
                                     on_delete=models.SET_NULL,
                                     related_name='activities')
    actor        = models.ForeignKey(User, null=True, blank=True,
                                     on_delete=models.SET_NULL,
                                     related_name='audit_activities')
    event        = models.CharField(max_length=32, choices=Event.choices, db_index=True)
    object_type  = models.CharField(max_length=32, blank=True, default='')
    object_id    = models.CharField(max_length=100, blank=True, default='')
    requirement_id = models.CharField(max_length=100, blank=True, default='')
    question_id  = models.CharField(max_length=100, blank=True, default='')
    evidence_id  = models.IntegerField(null=True, blank=True)
    evidence_version = models.IntegerField(null=True, blank=True)
    prev_value   = models.TextField(blank=True, default='')
    new_value    = models.TextField(blank=True, default='')
    description  = models.CharField(max_length=300)
    metadata     = models.JSONField(default=dict, blank=True)
    created_at   = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['checklist', '-created_at'],
                         name='activity_checklist_time_idx'),
            models.Index(fields=['event', '-created_at'],
                         name='activity_event_time_idx'),
        ]

    def __str__(self):
        return f"[{self.created_at:%Y-%m-%d %H:%M}] {self.event} — {self.description}"


# ─────────────────────────────────────────────────────────────
#  Background jobs (Celery) — persistent audit trail
# ─────────────────────────────────────────────────────────────

class BackgroundJob(models.Model):
    """Persistent record of a user-visible asynchronous operation.

    Celery/Redis result state is short-lived and disposable; this table is the
    authoritative history required for IEC 62443 traceability: who asked for
    what, on which audit, when it started/finished and whether it failed.
    """

    class JobType(models.TextChoices):
        REPORT_PDF         = 'report_pdf',         'Audit report (PDF)'
        REPORT_EXCEL       = 'report_excel',       'Audit report (Excel)'
        REPORT_CSV         = 'report_csv',         'Assessment report (CSV, retired)'
        CHECKLIST_IMPORT   = 'checklist_import',   'Checklist template import'
        ASSESSMENT_RECALC  = 'assessment_recalc',  'Assessment recalculation'
        EVIDENCE_PROCESS   = 'evidence_process',   'Evidence processing'
        NOTIFICATION       = 'notification',       'Notification delivery'
        MAINTENANCE        = 'maintenance',        'Maintenance job'

    class Status(models.TextChoices):
        QUEUED  = 'QUEUED',  'Queued'
        STARTED = 'STARTED', 'Started'
        RETRY   = 'RETRY',   'Retrying'
        SUCCESS = 'SUCCESS', 'Success'
        FAILED  = 'FAILED',  'Failed'

    TERMINAL_STATUSES = ('SUCCESS', 'FAILED')

    task_id      = models.CharField(max_length=64, blank=True, db_index=True)
    job_type     = models.CharField(max_length=32, choices=JobType.choices, db_index=True)
    status       = models.CharField(max_length=16, choices=Status.choices,
                                    default=Status.QUEUED, db_index=True)
    requested_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL,
                                     related_name='background_jobs')
    checklist    = models.ForeignKey('Checklist', null=True, blank=True, on_delete=models.SET_NULL,
                                     related_name='background_jobs')
    # Human-readable description of what was requested (no secrets, no payloads).
    operation    = models.CharField(max_length=200, blank=True)
    # Non-sensitive task parameters: database IDs and flags only.
    parameters   = models.JSONField(default=dict, blank=True)
    progress     = models.PositiveSmallIntegerField(default=0)   # 0-100
    progress_note = models.CharField(max_length=200, blank=True)
    # Where the produced artefact lives (MEDIA-relative path or row reference).
    result_reference = models.CharField(max_length=500, blank=True)
    result_meta   = models.JSONField(default=dict, blank=True)
    error_message = models.TextField(blank=True)
    retries       = models.PositiveSmallIntegerField(default=0)
    worker        = models.CharField(max_length=200, blank=True)
    # Deduplication key: prevents queuing the same work twice while it is live.
    dedupe_key    = models.CharField(max_length=200, blank=True, db_index=True)
    created_at    = models.DateTimeField(auto_now_add=True, db_index=True)
    started_at    = models.DateTimeField(null=True, blank=True)
    completed_at  = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['job_type', 'status'],
                                name='checklist_job_type_status_idx')]

    @property
    def is_terminal(self):
        return self.status in self.TERMINAL_STATUSES

    @property
    def duration_seconds(self):
        if self.started_at and self.completed_at:
            return (self.completed_at - self.started_at).total_seconds()
        return None

    def __str__(self):
        return f"{self.job_type} #{self.pk} ({self.status})"


# ─────────────────────────────────────────────────────────────
#  Findings & remediation
# ─────────────────────────────────────────────────────────────

class Finding(models.Model):
    """An auditor finding against a requirement (or the audit as a whole).

    ``severity`` is mandatory. A finding whose status is *Not Applicable*
    must carry a non-empty ``justification`` (enforced in the serializer).
    """
    class Severity(models.TextChoices):
        CRITICAL = 'critical', 'Critical'
        HIGH     = 'high',     'High'
        MEDIUM   = 'medium',   'Medium'
        LOW      = 'low',      'Low'
        INFO     = 'info',     'Informational'

    class Status(models.TextChoices):
        OPEN           = 'open',           'Open'
        IN_REMEDIATION = 'in_remediation', 'In remediation'
        CLOSED         = 'closed',         'Closed'
        NOT_APPLICABLE = 'not_applicable', 'Not applicable'

    checklist   = models.ForeignKey(Checklist, on_delete=models.CASCADE, related_name='findings')
    requirement = models.ForeignKey(Requirement, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name='findings')
    question_key = models.CharField(max_length=300, blank=True, default='')
    title        = models.CharField(max_length=300)
    observation  = models.TextField(blank=True, default='')
    comment      = models.TextField(blank=True, default='')
    recommendation = models.TextField(blank=True, default='')
    severity     = models.CharField(max_length=10, choices=Severity.choices, db_index=True)
    status       = models.CharField(max_length=16, choices=Status.choices,
                                    default=Status.OPEN, db_index=True)
    justification = models.TextField(blank=True, default='')
    created_by   = models.ForeignKey(User, null=True, blank=True,
                                     on_delete=models.SET_NULL, related_name='findings_created')
    created_at   = models.DateTimeField(auto_now_add=True)
    updated_by   = models.ForeignKey(User, null=True, blank=True,
                                     on_delete=models.SET_NULL, related_name='+')
    updated_at   = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['checklist', 'status'], name='finding_checklist_status_idx')]

    def __str__(self):
        return f'[{self.severity}] {self.title}'


class RemediationAction(models.Model):
    """A tracked corrective action for a finding (owner, due date, closure)."""
    class Status(models.TextChoices):
        OPEN        = 'open',        'Open'
        IN_PROGRESS = 'in_progress', 'In progress'
        CLOSED      = 'closed',      'Closed'

    finding     = models.ForeignKey(Finding, on_delete=models.CASCADE, related_name='actions')
    title       = models.CharField(max_length=300)
    description = models.TextField(blank=True, default='')
    owner       = models.ForeignKey(User, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name='remediation_actions')
    owner_name  = models.CharField(max_length=200, blank=True, default='')   # external / client owner
    due_date    = models.DateField()
    status      = models.CharField(max_length=12, choices=Status.choices,
                                   default=Status.OPEN, db_index=True)
    closure_note = models.TextField(blank=True, default='')
    closed_at   = models.DateTimeField(null=True, blank=True)
    closed_by   = models.ForeignKey(User, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name='+')
    created_by  = models.ForeignKey(User, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name='+')
    created_at  = models.DateTimeField(auto_now_add=True)
    updated_at  = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['due_date', 'id']

    @property
    def owner_display(self):
        if self.owner_id:
            return self.owner.get_full_name() or self.owner.username
        return self.owner_name

    def __str__(self):
        return f'{self.title} ({self.status})'


# Archived audits are permanent: also blocks cascaded deletes (e.g. deleting the
# author) because Django sends pre_delete for every cascaded instance.
from django.db.models import ProtectedError as _ProtectedError
from django.db.models.signals import pre_delete as _pre_delete


@receiver(_pre_delete, sender=Checklist)
def _protect_archived_checklist(sender, instance, **kwargs):
    if instance.is_archived:
        raise _ProtectedError('Archived audits are permanent records and cannot be deleted.', [instance])


class BackupRun(models.Model):
    """One backup attempt — drives the rolling 30-day backup success metric."""
    class Status(models.TextChoices):
        OK = 'ok', 'Succeeded'
        FAILED = 'failed', 'Failed'
    started_at  = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    status      = models.CharField(max_length=8, choices=Status.choices, default=Status.OK)
    path        = models.CharField(max_length=500, blank=True, default='')
    size_bytes  = models.PositiveBigIntegerField(default=0)
    error       = models.TextField(blank=True, default='')
    trigger     = models.CharField(max_length=20, blank=True, default='manual')   # manual | nightly

    class Meta:
        ordering = ['-started_at']

#Asset
class Asset(models.Model):
    """OT asset-inventory record (BR-11): populated through the ingestion API
    from an external asset-inventory / CMDB export."""

    class AssetFlag(models.TextChoices):
        WIRELESS = 'wireless', 'Wireless'
        BUSINESS_OT = 'business_ot', 'Business OT'
        INDUSTRIAL_OT = 'industrial_ot', 'Industrial OT'
        NETWORK_OT = 'network_ot', 'Network OT'
        OTHER = 'other', 'Other'

    class VAStatus(models.TextChoices):
        NOT_ASSESSED = 'not_assessed', 'Not Assessed'
        IN_PROGRESS = 'in_progress', 'In Progress'
        COMPLETED = 'completed', 'Completed'

    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='assets'
    )

    site = models.ForeignKey(
        'Site',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='assets'
    )

    system = models.ForeignKey(
        'System',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='assets'
    )

    zone = models.ForeignKey(
        Zone,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='assets'
    )

    # Optional OT architecture level (0–5).
    level = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        choices=[(n, f'Level {n}') for n in range(0, 6)],
        help_text='OT architecture level (0–5); leave blank if unknown.'
    )

    # Asset classification flag
    flag = models.CharField(
        max_length=30,
        choices=AssetFlag.choices,
        default=AssetFlag.OTHER
    )

    external_id = models.CharField(
        max_length=200,
        blank=True,
        default=''
    )  # ID in the source system

    name = models.CharField(max_length=200)

    asset_type = models.CharField(
        max_length=100,
        blank=True,
        default=''
    )

    vendor = models.CharField(
        max_length=120,
        blank=True,
        default=''
    )

    model = models.CharField(
        max_length=120,
        blank=True,
        default=''
    )

    firmware = models.CharField(
        max_length=120,
        blank=True,
        default=''
    )

    ip_address = models.CharField(
        max_length=64,
        blank=True,
        default=''
    )

    mac_address = models.CharField(
        max_length=17,
        blank=True,
        default=''
    )

    location = models.CharField(
        max_length=200,
        blank=True,
        default=''
    )

    criticality = models.CharField(
        max_length=20,
        blank=True,
        default=''
    )

    source = models.CharField(
        max_length=100,
        blank=True,
        default='manual'
    )

    attributes = models.JSONField(
        default=dict,
        blank=True
    )

    # Vulnerability Assessment tracking
    va_status = models.CharField(
        max_length=20,
        choices=VAStatus.choices,
        default=VAStatus.NOT_ASSESSED
    )

    # None = Unknown / Not assessed
    # True = Vulnerabilities found
    # False = No vulnerabilities found
    is_vulnerable = models.BooleanField(
        null=True,
        blank=True,
        default=None
    )

    va_last_assessed_at = models.DateTimeField(
        null=True,
        blank=True
    )

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name', 'id']

    def __str__(self):
        return self.name
    
#site Table
class Site(models.Model):
    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='sites'
    )
    name = models.CharField(max_length=200)
    location = models.CharField(max_length=200, blank=True, default='')
    description = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name', 'id']
        constraints = [
            models.UniqueConstraint(
                fields=['company', 'name'],
                name='uniq_site_company_name'
            ),
        ]

    def __str__(self):
        return f'{self.company.name} / {self.name}'

#System Table
class System(models.Model):
    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='systems'
    )
    site = models.ForeignKey(
        Site,
        on_delete=models.CASCADE,
        related_name='systems'
    )
    name = models.CharField(max_length=200)
    system_type = models.CharField(max_length=100, blank=True, default='')
    description = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name', 'id']
        constraints = [
            models.UniqueConstraint(
                fields=['site', 'name'],
                name='uniq_system_site_name'
            ),
        ]

    def __str__(self):
        return f'{self.site.name} / {self.name}'

#SUC Table
class SUC(models.Model):
    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='sucs'
    )

    site = models.ForeignKey(
        Site,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='sucs'
    )

    system = models.ForeignKey(
        System,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='sucs'
    )

    zone = models.ForeignKey(
        Zone,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='sucs'
    )

    asset = models.ForeignKey(
        Asset,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='sucs'
    )

    name = models.CharField(max_length=200)

    scope_description = models.TextField(
        blank=True,
        default='',
        help_text='Written assessment boundary / scope description.'
    )

    created_by = models.ForeignKey(
        User,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='created_sucs'
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name', 'id']

    def __str__(self):
        return f'{self.company.name} / {self.name}'

#conduit Table
class Conduit(models.Model):
    suc = models.ForeignKey(
        SUC,
        on_delete=models.CASCADE,
        related_name='conduits'
    )

    name = models.CharField(max_length=200)

    source_zone = models.ForeignKey(
        Zone,
        on_delete=models.CASCADE,
        related_name='outgoing_conduits'
    )

    destination_zone = models.ForeignKey(
        Zone,
        on_delete=models.CASCADE,
        related_name='incoming_conduits'
    )

    protocol = models.CharField(max_length=100, blank=True, default='')

    port = models.CharField(
        max_length=100,
        blank=True,
        default='',
        help_text='Port or port range.'
    )

    direction = models.CharField(max_length=30, blank=True, default='')

    security_controls = models.JSONField(default=dict, blank=True)

    description = models.TextField(blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name', 'id']
        constraints = [
            models.CheckConstraint(
                check=~models.Q(
                    source_zone=models.F('destination_zone')
                ),
                name='ck_conduit_distinct_zones',
            ),
        ]

    def __str__(self):
        return (
            f'{self.suc.name} / {self.name} '
            f'({self.source_zone.name} → {self.destination_zone.name})'
        )