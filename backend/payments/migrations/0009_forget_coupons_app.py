"""Forget the removed coupons app's migration history.

The coupons app was deleted. Its table was already dropped by coupons 0002 on every database that
ran it, so only its rows in django_migrations remain. Removing them keeps showmigrations clean.
Reversing this does nothing: the app no longer exists to record again.
"""

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('payments', '0008_remove_coupon_feature'),
    ]

    operations = [
        migrations.RunSQL(
            sql="DELETE FROM django_migrations WHERE app = 'coupons'",
            reverse_sql=migrations.RunSQL.noop,
        ),
    ]
