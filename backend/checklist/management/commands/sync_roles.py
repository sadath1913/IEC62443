"""
python manage.py sync_roles

Ensures every User has a UserProfile.
  - Superusers (is_superuser=True) → admin
  - All others without a profile → viewer

Run this once after adding RBAC to an existing database.
"""
from django.core.management.base import BaseCommand
from django.contrib.auth.models import User
from checklist.models import UserProfile, Role


class Command(BaseCommand):
    help = 'Create missing UserProfile rows and upgrade superusers to admin role.'

    def handle(self, *args, **options):
        created_count  = 0
        upgraded_count = 0

        for user in User.objects.all():
            profile, created = UserProfile.objects.get_or_create(
                user=user,
                defaults={'role': Role.ADMIN if user.is_superuser else Role.VIEWER}
            )
            if created:
                created_count += 1
                self.stdout.write(
                    f'  Created profile for {user.username!r} → {profile.role}'
                )
            elif user.is_superuser and profile.role != Role.ADMIN:
                profile.role = Role.ADMIN
                profile.save()
                upgraded_count += 1
                self.stdout.write(
                    f'  Upgraded {user.username!r} (superuser) → admin'
                )

        self.stdout.write(self.style.SUCCESS(
            f'\nDone. Created {created_count} profile(s), '
            f'upgraded {upgraded_count} superuser(s) to admin.'
        ))
