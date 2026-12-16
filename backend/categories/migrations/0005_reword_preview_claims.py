"""Stored category texts that promised a 3D preview of every model, and the "vehicle" name.

A description is replaced only while it is still the written default, so an admin's own text
is never touched.
"""

from django.db import migrations

# slug: (old default, new text)
DESCRIPTIONS = {
    'furniture': (
        'Furniture 3D models of chairs, sofas, tables, beds and storage for interior renders, architectural visualization, product viewers and real-time scenes. Each listing shows its polygon count, file formats and license, and you can turn the model around in 3D before you buy.',
        'Furniture 3D models of chairs, sofas, tables, beds and storage for interior renders, architectural visualization, product viewers and real-time scenes. Each listing shows its polygon count, file formats and license, so you know what you get before you buy.',
    ),
    'interior-3d-models': (
        'Interior 3D models for building rooms, scenes and design presentations. Pieces are listed with their software, formats and license so you can check they fit your pipeline, and every model can be previewed in 3D first.',
        'Interior 3D models for building rooms, scenes and design presentations. Pieces are listed with their software, formats and license so you can check they fit your pipeline.',
    ),
    'lights': (
        'Lighting 3D models of lamps, pendants, wall lights and floor lights for interior visualization. Check the polygon count and file formats on each listing, and preview the fixture in 3D before you decide.',
        'Lighting 3D models of lamps, pendants, wall lights and floor lights for interior visualization. Check the polygon count and file formats on each listing, and look at the renders before you decide.',
    ),
    'plants-vegetation': (
        'Plant and vegetation 3D models, including indoor plants, trees and foliage, for interior and exterior scenes. Each listing states its formats and license, and the 3D preview lets you inspect the leaves and pot from every side.',
        'Plant and vegetation 3D models, including indoor plants, trees and foliage, for interior and exterior scenes. Each listing states its formats and license, and the renders show the leaves and pot.',
    ),
    'lifestyle-visualisation': (
        'Lifestyle visualization 3D models for styled, lived-in scenes and marketing renders. Open the 3D preview to judge the detail, then check the formats and license on the product page.',
        'Lifestyle visualization 3D models for styled, lived-in scenes and marketing renders. Look at the renders to judge the detail, then check the formats and license on the product page.',
    ),
    'architectural-3d-models': (
        'Architectural 3D models for visualization and design presentations. Filter by software and format, preview each model in your browser, and read the license before you buy.',
        'Architectural 3D models for visualization and design presentations. Filter by software and format, look at the renders, and read the license before you buy.',
    ),
    'electronics': (
        'Electronics 3D models of gadgets, devices and appliances for product visualization and design scenes. Preview each model in 3D and check its formats and license on the listing.',
        'Electronics 3D models of gadgets, devices and appliances for product visualization and design scenes. Check the renders, formats and license on each listing.',
    ),
    'food-drink': (
        'Food and drink 3D models for visualization, packaging mockups and advertising scenes. Each listing shows its formats and license, and you can examine the model in 3D before buying.',
        'Food and drink 3D models for visualization, packaging mockups and advertising scenes. Each listing shows its formats and license, with renders to look at before buying.',
    ),
    'toys': (
        'Toy 3D models for product visualization, games and playful scenes. Compare polygon counts and formats on each listing and rotate the model in the browser before you purchase.',
        'Toy 3D models for product visualization, games and playful scenes. Compare polygon counts and formats on each listing before you purchase.',
    ),
    'character': (
        'Character 3D models for games, animation and visualization. Check each listing for its file formats and license, and preview the model in 3D before you buy.',
        'Character 3D models for games, animation and visualization. Check each listing for its file formats and license, and look at the renders before you buy.',
    ),
    'cloth-items': (
        'Clothing and cloth item 3D models for visualization, games and character work. Preview each item in 3D and check its formats and license on the product page.',
        'Clothing and cloth item 3D models for visualization, games and character work. Check the renders, formats and license on each product page.',
    ),
    'industrial': (
        'Industrial 3D models for visualization and design scenes. Open the 3D preview to inspect the detail, then check the formats and license on the listing.',
        'Industrial 3D models for visualization and design scenes. Look at the renders to inspect the detail, then check the formats and license on the listing.',
    ),
}


def reword(apps, schema_editor):
    Category = apps.get_model("categories", "Category")
    for slug, (old, new) in DESCRIPTIONS.items():
        Category.objects.filter(slug=slug, description=old).update(description=new)
    if not Category.objects.filter(name="Vehicle").exists():
        Category.objects.filter(name="vehicle").update(name="Vehicle")


class Migration(migrations.Migration):
    dependencies = [("categories", "0004_category_rejected_at")]

    operations = [migrations.RunPython(reword, migrations.RunPython.noop)]
