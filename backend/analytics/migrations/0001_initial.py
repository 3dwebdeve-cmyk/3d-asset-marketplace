from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name='FunnelDailyCount',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('day', models.DateField()),
                ('event', models.CharField(choices=[('product_view', 'Product page viewed'), ('add_to_cart', 'Added to cart'), ('checkout_start', 'Checkout started'), ('purchase', 'Order paid')], max_length=32)),
                ('count', models.PositiveIntegerField(default=0)),
            ],
            options={
                'db_table': 'funnel_daily_counts',
                'ordering': ['-day', 'event'],
                'constraints': [models.UniqueConstraint(fields=('day', 'event'), name='uniq_funnel_day_event')],
            },
        ),
    ]
