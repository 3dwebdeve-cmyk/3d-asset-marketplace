"""Paid purchases download for DOWNLOAD_ACCESS_HOURS from their payment (no download count).

Every paid line that exists when this ships starts its hours now (at the deploy), not at its
payment or its old first download, so no existing purchase expires the moment this goes live.
New lines get their start when their order is paid (OrderService.update_payment_status).
"""

from django.db import migrations
from django.utils import timezone


def start_hours_at_deploy(apps, schema_editor):
    OrderItem = apps.get_model('orders', 'OrderItem')
    OrderItem.objects.filter(order__payment_status='paid').update(
        download_window_started_at=timezone.now()
    )


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0011_orderitem_download_window'),
    ]

    operations = [
        migrations.RunPython(start_hours_at_deploy, migrations.RunPython.noop),
    ]
