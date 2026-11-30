"""Snapshot the buyer's email on each order, so invoices survive account deletion."""

from django.db import migrations, models
from django.db.models import OuterRef, Subquery


def backfill_customer_email(apps, schema_editor):
    Order = apps.get_model('orders', 'Order')
    User = apps.get_model('accounts', 'User')
    email = User.objects.filter(pk=OuterRef('user_id')).values('email')[:1]
    Order.objects.filter(customer_email='').update(customer_email=Subquery(email))


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0016_user_deleted_at'),
        ('orders', '0009_order_withdrawal_waiver'),
    ]

    operations = [
        migrations.AddField(
            model_name='order',
            name='customer_email',
            field=models.EmailField(blank=True, max_length=254),
        ),
        migrations.RunPython(backfill_customer_email, migrations.RunPython.noop),
    ]
