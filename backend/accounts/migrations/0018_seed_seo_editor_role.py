from django.db import migrations


def seed_role(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Role.objects.get_or_create(
        role_name="SEO Editor",
        defaults={"description": "SEO team: signs in to the SEO console only"},
    )


def remove_role(apps, schema_editor):
    Role = apps.get_model("accounts", "Role")
    Role.objects.filter(role_name="SEO Editor", users__isnull=True).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0017_remove_user_phone"),
    ]

    operations = [
        migrations.RunPython(seed_role, remove_role),
    ]
