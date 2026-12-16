"""Store the polygon counts the upload tool read but did not send ("Send model stats" was off).

Only a model without a count and without a 3D preview is filled. With a preview, the publish
check compares it with the count on every edit, and a preview that was never reduced would
then block the model; those get their count after a reduced preview is uploaded.
"""

from django.db import migrations

POLYGON_COUNTS = {
    "ASS-000045": 245520,
    "ASS-000048": 315038,
    "ASS-000049": 298998,
    "ASS-000050": 245520,
    "ELE-000043": 259363,
    "FAS-000046": 118226,
    "FOO-000010": 30543,
    "FOO-000016": 58344,
    "FOO-000036": 61400,
    "FOO-000052": 2587445,
    "FUR-000044": 208024,
    "HOU-000020": 611968,
    "HOU-000021": 2138320,
    "HOU-000031": 1676892,
    "HOU-000032": 2822548,
    "HOU-000033": 170104,
    "HOU-000040": 2161488,
    "HOU-000041": 161051,
    "HOU-000047": 1402976,
    "HOU-000051": 202960,
    "HOU-000053": 5265964,
    "HOU-000054": 736340,
    "LIG-000013": 74560,
    "LIG-000017": 42413,
    "LIG-000019": 42413,
    "LIG-000024": 210321,
    "LIG-000030": 42413,
    "LIG-000034": 54848,
    "LIG-000035": 128476,
    "LIG-000038": 109293,
    "LIG-000042": 60609,
    "PRO-000008": 89457,
    "PRO-000025": 78219,
    "PRO-000026": 127043,
    "PRO-000029": 166168,
    "TOO-000037": 157903,
    "TOO-000039": 164497,
    "VEH-000007": 198453,
}


def fill(apps, schema_editor):
    Product = apps.get_model("products", "Product")
    for sku, count in POLYGON_COUNTS.items():
        Product.objects.filter(sku=sku, polygon_count__isnull=True, preview_model="").update(
            polygon_count=count
        )


class Migration(migrations.Migration):
    dependencies = [("products", "0026_product_free_from")]

    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
