"""Downloads end DOWNLOAD_WINDOW_DAYS after a line's first download.

A line already downloaded before this shipped starts its window now (at launch), not at its old
first download, so no existing purchase expires the day this goes live. A line never downloaded
keeps a blank start and gets its window at its first download, like a new purchase.
"""

from django.db import migrations, models
from django.utils import timezone


def start_windows_at_launch(apps, schema_editor):
    OrderItem = apps.get_model('orders', 'OrderItem')
    OrderItem.objects.filter(downloads_used__gt=0, download_window_started_at__isnull=True).update(
        download_window_started_at=timezone.now()
    )


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0010_order_customer_email'),
    ]

    operations = [
        migrations.AddField(
            model_name='orderitem',
            name='download_window_started_at',
            field=models.DateTimeField(blank=True, editable=False, null=True),
        ),
        migrations.RunPython(start_windows_at_launch, migrations.RunPython.noop),
    ]
