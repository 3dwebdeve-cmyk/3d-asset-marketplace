"""Customise this model / plugin: the enquiry names the real item, looked up by the server."""

from decimal import Decimal

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from categories.models import Category
from plugins.models import Plugin, PluginCategory, PluginImage
from products.models import Product, ProductImage


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    CONTACT_ADMIN_RECIPIENTS="admin-inbox@example.com",
    PROJECT_MESSAGE_ADMIN_RECIPIENTS="",
    FRONTEND_BASE_URL="https://shop.example.com/",
    CACHES={
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "contact-customise-tests",
        }
    },
)
class CustomiseEnquiryTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        mail.outbox.clear()
        self.url = reverse("contact:submit")
        category = Category.objects.create(name="Furniture", slug="furniture")
        self.model = Product.objects.create(
            category=category,
            name="Oak & Steel Chair",
            slug="oak-chair",
            price=Decimal("29.99"),
            thumbnail="https://media.example.com/oak-chair.webp",
            status=Product.Status.PUBLISHED,
        )
        plugin_category = PluginCategory.objects.create(name="Tools", slug="tools", is_active=True)
        self.plugin = Plugin.objects.create(
            category=plugin_category,
            name="UV Toolkit",
            slug="uv-toolkit",
            price=Decimal("19.99"),
            status=Plugin.Status.PUBLISHED,
        )
        PluginImage.objects.create(plugin=self.plugin, image_url="https://media.example.com/uv-2.webp", display_order=0)
        PluginImage.objects.create(
            plugin=self.plugin, image_url="https://media.example.com/uv-main.webp", display_order=1, is_primary=True,
        )
        self.payload = {
            "name": "Alex Creator",
            "email": "alex@example.com",
            "subject": "Anything the page sends",
            "message": "Reference: REF-ENQ-AB12CD34EF\nChanges wanted: Size\nChange details: Make it 20% taller.",
        }

    def post(self, **extra):
        return self.client.post(self.url, {**self.payload, **extra}, format="json")

    def test_model_enquiry_email_names_the_real_model(self) -> None:
        response = self.post(customise_type="model", customise_slug="oak-chair")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)
        email = mail.outbox[0]
        self.assertEqual(email.to, ["admin-inbox@example.com"])
        self.assertEqual(email.reply_to, ["alex@example.com"])
        self.assertEqual(
            email.subject,
            "Contact form: Customise model: Oak & Steel Chair | Alex Creator | #REF-ENQ-AB12CD34EF",
        )
        self.assertIn("Model to customise: Oak & Steel Chair", email.body)
        self.assertIn("https://shop.example.com/products/oak-chair", email.body)
        html = email.alternatives[0][0]
        self.assertIn("New customisation enquiry", html)
        self.assertIn("MODEL TO CUSTOMISE", html)
        self.assertIn('src="https://media.example.com/oak-chair.webp"', html)
        self.assertIn('href="https://shop.example.com/products/oak-chair"', html)
        self.assertIn("Make it 20% taller.", html)

    def test_plugin_enquiry_uses_the_primary_image_without_a_thumbnail(self) -> None:
        response = self.post(customise_type="plugin", customise_slug="uv-toolkit")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        email = mail.outbox[0]
        self.assertIn("Customise plugin: UV Toolkit", email.subject)
        self.assertIn("Plugin to customise: UV Toolkit", email.body)
        html = email.alternatives[0][0]
        self.assertIn("PLUGIN TO CUSTOMISE", html)
        self.assertIn('src="https://media.example.com/uv-main.webp"', html)
        self.assertIn('href="https://shop.example.com/plugins/uv-toolkit"', html)

    def test_model_without_any_picture_still_sends_name_and_link(self) -> None:
        self.model.thumbnail = ""
        self.model.save(update_fields=["thumbnail"])

        response = self.post(customise_type="model", customise_slug="oak-chair")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        html = mail.outbox[0].alternatives[0][0]
        self.assertNotIn("<img", html)
        self.assertIn('href="https://shop.example.com/products/oak-chair"', html)

    def test_model_image_is_used_when_there_is_no_thumbnail(self) -> None:
        self.model.thumbnail = ""
        self.model.save(update_fields=["thumbnail"])
        ProductImage.objects.create(product=self.model, image_url="https://media.example.com/oak-1.webp")

        self.post(customise_type="model", customise_slug="oak-chair")

        self.assertIn('src="https://media.example.com/oak-1.webp"', mail.outbox[0].alternatives[0][0])

    def test_unpublished_model_is_refused_without_email(self) -> None:
        self.model.status = Product.Status.DRAFT
        self.model.save(update_fields=["status"])

        response = self.post(customise_type="model", customise_slug="oak-chair")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("no longer available", str(response.data))
        self.assertEqual(mail.outbox, [])

    def test_plugin_in_a_hidden_category_is_refused(self) -> None:
        self.plugin.category.is_active = False
        self.plugin.category.save(update_fields=["is_active"])

        response = self.post(customise_type="plugin", customise_slug="uv-toolkit")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(mail.outbox, [])

    def test_slug_of_the_other_type_is_refused(self) -> None:
        response = self.post(customise_type="plugin", customise_slug="oak-chair")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(mail.outbox, [])

    def test_type_and_slug_must_come_together(self) -> None:
        for extra in ({"customise_type": "model"}, {"customise_slug": "oak-chair"}):
            with self.subTest(extra=extra):
                response = self.post(**extra)
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(mail.outbox, [])

    def test_unknown_type_is_refused(self) -> None:
        response = self.post(customise_type="texture", customise_slug="oak-chair")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(mail.outbox, [])

    def test_ordinary_enquiry_has_no_customise_block(self) -> None:
        response = self.post()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        email = mail.outbox[0]
        self.assertIn("Anything the page sends", email.subject)
        self.assertNotIn("to customise", email.body)
        self.assertIn("New project enquiry", email.alternatives[0][0])

    def test_plain_text_keeps_what_the_visitor_typed(self) -> None:
        response = self.post(
            name="Sam O'Brien",
            message="Change details: Oak & walnut, \"matte\" finish, height < 90 cm.",
            customise_type="model",
            customise_slug="oak-chair",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        email = mail.outbox[0]
        self.assertIn("From: Sam O'Brien <alex@example.com>", email.body)
        self.assertIn("Model to customise: Oak & Steel Chair", email.body)
        self.assertIn('Change details: Oak & walnut, "matte" finish, height < 90 cm.', email.body)
        self.assertNotIn("&amp;", email.body)
        self.assertNotIn("&#x27;", email.body)
        # The HTML version still escapes, so nothing typed can become markup.
        html = email.alternatives[0][0]
        self.assertIn("Oak &amp; walnut, &quot;matte&quot; finish, height &lt; 90 cm.", html)
        self.assertIn("Sam O&#x27;Brien", html)

    def test_multipart_enquiry_with_files_keeps_the_item(self) -> None:
        from django.core.files.uploadedfile import SimpleUploadedFile

        response = self.client.post(
            self.url,
            {
                **self.payload,
                "customise_type": "model",
                "customise_slug": "oak-chair",
                "attachments": [SimpleUploadedFile("sketch.pdf", b"%PDF-1.4\n%%EOF\n", content_type="application/pdf")],
            },
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        email = mail.outbox[0]
        self.assertIn("Customise model: Oak & Steel Chair", email.subject)
        self.assertEqual([name for name, _content, _type in email.attachments], ["project-reference-files.zip"])
