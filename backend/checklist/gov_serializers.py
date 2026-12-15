"""Serializers for findings, remediation actions and system settings."""
from django.utils import timezone
from rest_framework import serializers

from .models import Finding, RemediationAction, SystemSettings


class RemediationActionSerializer(serializers.ModelSerializer):
    owner_username = serializers.CharField(source='owner.username', read_only=True, default='')
    owner_display = serializers.CharField(read_only=True)
    closed_by_name = serializers.CharField(source='closed_by.username', read_only=True, default='')
    is_overdue = serializers.SerializerMethodField()
    finding_title = serializers.CharField(source='finding.title', read_only=True)
    checklist = serializers.IntegerField(source='finding.checklist_id', read_only=True)
    checklist_title = serializers.CharField(source='finding.checklist.title', read_only=True)
    severity = serializers.CharField(source='finding.severity', read_only=True)

    class Meta:
        model = RemediationAction
        fields = ['id', 'finding', 'finding_title', 'checklist', 'checklist_title', 'severity',
                  'title', 'description', 'owner', 'owner_username', 'owner_name',
                  'owner_display', 'due_date', 'status', 'closure_note', 'closed_at',
                  'closed_by_name', 'is_overdue', 'created_at', 'updated_at']
        read_only_fields = ['id', 'finding', 'closed_at', 'created_at', 'updated_at']

    def get_is_overdue(self, obj):
        return bool(obj.status != RemediationAction.Status.CLOSED
                    and obj.due_date and obj.due_date < timezone.localdate())

    def validate_title(self, value):
        if not (value or '').strip():
            raise serializers.ValidationError('A title is required.')
        return value.strip()

    def validate(self, attrs):
        inst = self.instance
        owner = attrs.get('owner', getattr(inst, 'owner', None))
        owner_name = (attrs.get('owner_name', getattr(inst, 'owner_name', '')) or '').strip()
        if owner is None and not owner_name:
            raise serializers.ValidationError({'owner': 'An owner is required (user or name).'})
        due = attrs.get('due_date', getattr(inst, 'due_date', None))
        if due is None:
            raise serializers.ValidationError({'due_date': 'A due date is required.'})
        return attrs


class FindingSerializer(serializers.ModelSerializer):
    requirement_label = serializers.CharField(source='requirement.label', read_only=True, default='')
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')
    checklist_title = serializers.CharField(source='checklist.title', read_only=True)
    client = serializers.CharField(source='checklist.client', read_only=True)
    actions = RemediationActionSerializer(many=True, read_only=True)
    open_actions = serializers.SerializerMethodField()
    overdue_actions = serializers.SerializerMethodField()

    class Meta:
        model = Finding
        fields = ['id', 'checklist', 'checklist_title', 'client', 'requirement', 'requirement_label',
                  'question_key', 'title', 'observation', 'comment', 'recommendation',
                  'severity', 'status', 'justification',
                  'created_by_name', 'created_at', 'updated_at',
                  'actions', 'open_actions', 'overdue_actions']
        read_only_fields = ['id', 'checklist', 'created_at', 'updated_at']
        extra_kwargs = {'severity': {'required': True, 'allow_blank': False}}

    def get_open_actions(self, obj):
        return sum(1 for a in obj.actions.all() if a.status != RemediationAction.Status.CLOSED)

    def get_overdue_actions(self, obj):
        today = timezone.localdate()
        return sum(1 for a in obj.actions.all()
                   if a.status != RemediationAction.Status.CLOSED and a.due_date < today)

    def validate_title(self, value):
        if not (value or '').strip():
            raise serializers.ValidationError('A title is required.')
        return value.strip()

    def validate(self, attrs):
        inst = self.instance
        status = attrs.get('status', getattr(inst, 'status', Finding.Status.OPEN))
        justification = attrs.get('justification', getattr(inst, 'justification', '')) or ''
        if status == Finding.Status.NOT_APPLICABLE and not justification.strip():
            raise serializers.ValidationError({
                'justification': 'A justification note is required when a finding is set to Not Applicable.'})
        if status == Finding.Status.CLOSED and inst is not None:
            if inst.actions.exclude(status=RemediationAction.Status.CLOSED).exists():
                raise serializers.ValidationError({
                    'status': 'Close all remediation actions before closing the finding.'})
        req = attrs.get('requirement')
        checklist = self.context.get('checklist') or getattr(inst, 'checklist', None)
        if req is not None and checklist is not None and checklist.subtype_obj_id:
            if req.phase.subtype_id != checklist.subtype_obj_id:
                raise serializers.ValidationError(
                    {'requirement': 'Requirement does not belong to this audit.'})
        return attrs


class SystemSettingsSerializer(serializers.ModelSerializer):
    updated_by_name = serializers.CharField(source='updated_by.username', read_only=True, default='')

    class Meta:
        model = SystemSettings
        fields = ['lockout_minutes', 'idle_timeout_minutes', 'updated_by_name', 'updated_at']
        read_only_fields = ['updated_by_name', 'updated_at']

    def validate_lockout_minutes(self, v):
        if v < 1 or v > 1440:
            raise serializers.ValidationError('Lockout duration must be 1–1440 minutes.')
        return v

    def validate_idle_timeout_minutes(self, v):
        if v < 1 or v > 480:
            raise serializers.ValidationError('Idle timeout must be 1–480 minutes.')
        return v
