"""Write a category description for every marketplace category that has none.

A category page shows its description as the visible introduction, and a category without
hand-written page copy also uses it as the meta description, so an empty one leaves a thin page.
Only EMPTY descriptions are filled: anything an admin has written is never touched. The default is
a dry run; pass --apply to save.
"""

from __future__ import annotations

from django.core.management.base import BaseCommand
from django.db import transaction

from categories.models import Category

# Plain, factual copy: no superlatives and no claim about what a particular model contains.
# The first sentence stands alone because search results can quote it as the description.
CATEGORY_DESCRIPTIONS: dict[str, str] = {
    "furniture": (
        "Furniture 3D models of chairs, sofas, tables, beds and storage for interior renders, "
        "architectural visualization, product viewers and real-time scenes. Each listing shows its "
        "polygon count, file formats and license, and you can turn the model around in 3D before you buy."
    ),
    "interior-3d-models": (
        "Interior 3D models for building rooms, scenes and design presentations. Pieces are listed "
        "with their software, formats and license so you can check they fit your pipeline, and every "
        "model can be previewed in 3D first."
    ),
    "household": (
        "Household 3D models of everyday objects and home décor, from kitchenware to small accessories "
        "that make an interior scene feel lived in. Compare formats and license types on each listing "
        "and download as soon as your order is paid."
    ),
    "lights": (
        "Lighting 3D models of lamps, pendants, wall lights and floor lights for interior visualization. "
        "Check the polygon count and file formats on each listing, and preview the fixture in 3D "
        "before you decide."
    ),
    "plants-vegetation": (
        "Plant and vegetation 3D models, including indoor plants, trees and foliage, for interior and "
        "exterior scenes. Each listing states its formats and license, and the 3D preview lets you "
        "inspect the leaves and pot from every side."
    ),
    "lifestyle-visualisation": (
        "Lifestyle visualization 3D models for styled, lived-in scenes and marketing renders. Open the "
        "3D preview to judge the detail, then check the formats and license on the product page."
    ),
    "products": (
        "Product 3D models for packshots, advertising and interactive product viewers. Every listing "
        "shows its formats, polygon count and license, so you can see whether a model suits a "
        "web viewer or a high-resolution render."
    ),
    "architectural-3d-models": (
        "Architectural 3D models for visualization and design presentations. Filter by software and "
        "format, preview each model in your browser, and read the license before you buy."
    ),
    "interactive-webar": (
        "3D models for interactive web viewers and AR experiences. Each listing shows its polygon count "
        "and file formats so you can judge how it will perform on the web and on phones."
    ),
    "electronics": (
        "Electronics 3D models of gadgets, devices and appliances for product visualization and design "
        "scenes. Preview each model in 3D and check its formats and license on the listing."
    ),
    "food-drink": (
        "Food and drink 3D models for visualization, packaging mockups and advertising scenes. Each "
        "listing shows its formats and license, and you can examine the model in 3D before buying."
    ),
    "toys": (
        "Toy 3D models for product visualization, games and playful scenes. Compare polygon counts and "
        "formats on each listing and rotate the model in the browser before you purchase."
    ),
    "character": (
        "Character 3D models for games, animation and visualization. Check each listing for its file "
        "formats and license, and preview the model in 3D before you buy."
    ),
    "assets-props": (
        "Props and assets 3D models for games, film and visualization scenes. Listings show their "
        "polygon count, formats and license, so you can pick pieces that fit your scene and budget."
    ),
    "cloth-items": (
        "Clothing and cloth item 3D models for visualization, games and character work. Preview each "
        "item in 3D and check its formats and license on the product page."
    ),
    "3d-printing": (
        "3D printing models you can download right after purchase. Each listing shows its file formats "
        "and license so you know what you are getting before you print."
    ),
    "industrial": (
        "Industrial 3D models for visualization and design scenes. Open the 3D preview to inspect the "
        "detail, then check the formats and license on the listing."
    ),
}


class Command(BaseCommand):
    help = (
        "Fill EMPTY category descriptions with the written copy for known marketplace categories. "
        "Existing descriptions are never changed. Dry run unless --apply is given."
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Save the descriptions. Without it, only report what would change.",
        )

    def handle(self, *args, **options) -> None:
        apply = options["apply"]
        filled = 0
        kept = 0
        unknown: list[str] = []

        with transaction.atomic():
            for category in Category.objects.order_by("slug"):
                if category.description.strip():
                    kept += 1
                    continue
                text = CATEGORY_DESCRIPTIONS.get(category.slug)
                if text is None:
                    unknown.append(category.slug)
                    continue
                filled += 1
                verb = "Filled" if apply else "Would fill"
                self.stdout.write(f"{verb} {category.slug}")
                if apply:
                    category.description = text
                    category.save(update_fields=["description", "updated_at"])

        for slug in unknown:
            self.stdout.write(
                self.style.WARNING(
                    f"No written copy for empty category '{slug}'; write it in /console."
                )
            )
        mode = "applied" if apply else "dry run"
        self.stdout.write(
            self.style.SUCCESS(
                f"Done ({mode}). filled={filled} already_written={kept} no_copy={len(unknown)}"
            )
        )
