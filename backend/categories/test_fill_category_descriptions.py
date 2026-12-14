from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from django.utils.text import slugify

from categories.management.commands.fill_category_descriptions import (
    CATEGORY_DESCRIPTIONS,
)
from categories.management.commands.seed_marketplace_categories import (
    MARKETPLACE_CATEGORIES,
)
from categories.models import Category


def run(*args: str) -> str:
    out = StringIO()
    call_command("fill_category_descriptions", *args, stdout=out)
    return out.getvalue()


class FillCategoryDescriptionsTests(TestCase):
    def test_every_seeded_category_has_written_copy(self) -> None:
        for name in MARKETPLACE_CATEGORIES:
            self.assertIn(slugify(name), CATEGORY_DESCRIPTIONS, name)

    def test_copy_is_unique_and_makes_no_ranking_claims(self) -> None:
        texts = list(CATEGORY_DESCRIPTIONS.values())
        self.assertEqual(len(texts), len(set(texts)))
        for text in texts:
            lowered = text.lower()
            for banned in ("best ", "#1", "largest", "cheapest", "unlimited"):
                self.assertNotIn(banned, lowered)
            self.assertLess(len(text), 400)

    def test_dry_run_changes_nothing(self) -> None:
        Category.objects.create(name="Lights", slug="lights")
        output = run()
        self.assertIn("Would fill lights", output)
        self.assertEqual(Category.objects.get(slug="lights").description, "")

    def test_apply_fills_only_empty_descriptions(self) -> None:
        Category.objects.create(name="Lights", slug="lights")
        Category.objects.create(
            name="Toys", slug="toys", description="Hand written by an admin"
        )
        Category.objects.create(name="Spaces", slug="spaces", description="   ")
        run("--apply")
        self.assertEqual(
            Category.objects.get(slug="lights").description,
            CATEGORY_DESCRIPTIONS["lights"],
        )
        self.assertEqual(
            Category.objects.get(slug="toys").description, "Hand written by an admin"
        )

    def test_unknown_empty_category_is_reported_not_invented(self) -> None:
        Category.objects.create(name="Spaces", slug="spaces")
        output = run("--apply")
        self.assertIn("No written copy for empty category 'spaces'", output)
        self.assertEqual(Category.objects.get(slug="spaces").description, "")

    def test_running_twice_changes_nothing_more(self) -> None:
        Category.objects.create(name="Lights", slug="lights")
        run("--apply")
        self.assertIn("filled=0", run("--apply"))
