from django.contrib import admin
from django.contrib.auth.models import User
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from .models import BackgroundJob, Checklist, RequirementMaturity, UserProfile, Zone


class UserProfileInline(admin.StackedInline):
    model        = UserProfile
    fk_name      = 'user'
    can_delete   = False
    verbose_name = 'Role'
    fields       = ['role']


class UserAdmin(BaseUserAdmin):
    inlines = [UserProfileInline]


admin.site.unregister(User)
admin.site.register(User, UserAdmin)


@admin.register(Checklist)
class ChecklistAdmin(admin.ModelAdmin):
    list_display  = ['title', 'client', 'author', 'subtype', 'is_complete', 'created_at']
    list_filter   = ['is_complete', 'checklist_type']
    search_fields = ['title', 'client', 'author__username']


@admin.register(RequirementMaturity)
class RequirementMaturityAdmin(admin.ModelAdmin):
    list_display = ['checklist', 'requirement', 'ml_achieved', 'ml_target',
                    'not_applicable', 'assessed_by', 'assessed_at']
    list_filter = ['not_applicable', 'ml_achieved']
    search_fields = ['checklist__title', 'requirement__code']


@admin.register(Zone)
class ZoneAdmin(admin.ModelAdmin):
    list_display = ['company', 'name', 'kind', 'created_at']
    list_filter = ['kind']
    search_fields = ['name', 'company__name']


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display  = ['user', 'role']
    list_filter   = ['role']
    search_fields = ['user__username']


@admin.register(BackgroundJob)
class BackgroundJobAdmin(admin.ModelAdmin):
    """Read-only audit view of background jobs."""
    list_display = ('id', 'job_type', 'status', 'progress', 'requested_by',
                    'checklist', 'created_at', 'completed_at')
    list_filter  = ('job_type', 'status')
    search_fields = ('task_id', 'operation', 'error_message')
    readonly_fields = [f.name for f in BackgroundJob._meta.fields]

    def has_add_permission(self, request):
        return False
