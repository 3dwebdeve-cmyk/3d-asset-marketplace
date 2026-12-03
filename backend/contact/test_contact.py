from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Role, User
from accounts.throttles import ContactFormRateThrottle
from contact.services import ContactService


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    CONTACT_ADMIN_RECIPIENTS="admin-inbox@example.com",
    PROJECT_MESSAGE_ADMIN_RECIPIENTS="",
    CACHES={
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "contact-form-tests",
        }
    },
)
class ContactSubmissionAPITests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        mail.outbox.clear()
        self.url = reverse("contact:submit")
        self.valid_payload = {
            "name": "Alex Creator",
            "email": "alex@example.com",
            "subject": "Question about custom work",
            "message": "I would like to know more about your custom project process.",
        }

    def test_valid_submission_sends_email(self) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["detail"], ContactService.SUCCESS_DETAIL)
        self.assertEqual(len(mail.outbox), 2)  # the enquiry, then the visitor's confirmation
        email = mail.outbox[0]
        self.assertEqual(email.to, ["admin-inbox@example.com"])
        self.assertIn("Contact form:", email.subject)
        self.assertIn("Alex Creator", email.body)
        self.assertIn("alex@example.com", email.body)
        self.assertIn("custom project process", email.body)

    def test_visitor_gets_a_fixed_confirmation_without_anything_they_typed(self) -> None:
        payload = {
            **self.valid_payload,
            "name": "Visit spam.example now",
            "subject": "Cheap pills at spam.example",
            "message": "Click https://spam.example to win a prize today.",
        }
        response = self.client.post(self.url, payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        confirmation = mail.outbox[1]
        self.assertEqual(confirmation.to, ["alex@example.com"])
        self.assertEqual(confirmation.subject, "We received your enquiry")
        html = confirmation.alternatives[0][0]
        for text in (confirmation.subject, confirmation.body, html):
            self.assertNotIn("spam.example", text)
        self.assertIn("reply to this email address", confirmation.body)

    @patch("contact.services.send_text_mail")
    def test_confirmation_failure_does_not_resend_the_enquiry(self, send) -> None:
        def fail_for_visitor(**kwargs):
            if kwargs["recipients"] == ["alex@example.com"]:
                raise RuntimeError("provider down")

        send.side_effect = fail_for_visitor
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        to_admin = [c for c in send.call_args_list if c.kwargs["recipients"] == ["admin-inbox@example.com"]]
        self.assertEqual(len(to_admin), 1)

    def test_throwaway_email_is_refused(self) -> None:
        payload = {**self.valid_payload, "email": "someone@mailinator.com"}
        response = self.client.post(self.url, payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("permanent email address", str(response.data["email"][0]))
        self.assertEqual(len(mail.outbox), 0)

    @override_settings(EMAIL_DOMAIN_CHECK_ENABLED=True)
    @patch("accounts.email_checks._lookup", return_value=False)
    def test_email_whose_domain_takes_no_mail_is_refused(self, _lookup) -> None:
        payload = {**self.valid_payload, "email": "someone@gmial.con"}
        response = self.client.post(self.url, payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("can't receive mail", str(response.data["email"][0]))
        self.assertEqual(len(mail.outbox), 0)

    def test_missing_fields_return_400(self) -> None:
        response = self.client.post(self.url, {"name": "A"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(len(mail.outbox), 0)

    @override_settings(CONTACT_ADMIN_RECIPIENTS="3dwebdeve@gmail.com")
    def test_enquiry_is_delivered_to_site_inbox(self) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)  # the enquiry, then the visitor's confirmation
        email = mail.outbox[0]
        self.assertEqual(email.to, ["3dwebdeve@gmail.com"])
        self.assertIn(self.valid_payload["name"], email.body)
        self.assertIn(self.valid_payload["email"], email.body)
        self.assertIn(self.valid_payload["subject"], email.subject)
        self.assertIn(self.valid_payload["message"], email.body)

    @override_settings(
        CONTACT_SMTP_HOST="smtp.gmail.com",
        CONTACT_SMTP_PORT=587,
        CONTACT_SMTP_USER="studio.enquiries@gmail.com",
        CONTACT_SMTP_PASSWORD="abcdefghijklmnop",
    )
    @patch("django.core.mail.backends.smtp.EmailBackend.send_messages", autospec=True, return_value=1)
    def test_enquiry_goes_through_its_own_account_when_set(self, send_messages) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(send_messages.call_count, 1)
        backend, messages = send_messages.call_args.args
        self.assertEqual((backend.host, backend.port), ("smtp.gmail.com", 587))
        self.assertEqual(backend.username, "studio.enquiries@gmail.com")
        self.assertTrue(backend.use_tls)
        enquiry = messages[0]
        self.assertEqual(enquiry.to, ["admin-inbox@example.com"])
        self.assertEqual(enquiry.from_email, "AssetHive3D enquiries <studio.enquiries@gmail.com>")
        self.assertEqual(enquiry.reply_to, ["alex@example.com"])  # Reply answers the visitor
        # Only the visitor's confirmation uses the main email service.
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["alex@example.com"])

    @override_settings(CONTACT_SMTP_USER="studio.enquiries@gmail.com", CONTACT_SMTP_PASSWORD="")
    def test_enquiry_uses_main_service_without_a_full_account(self) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(mail.outbox[0].to, ["admin-inbox@example.com"])

    def test_honeypot_filled_returns_200_without_email(self) -> None:
        payload = {**self.valid_payload, "website": "https://spam.example"}
        response = self.client.post(self.url, payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["detail"], ContactService.SUCCESS_DETAIL)
        self.assertEqual(len(mail.outbox), 0)

    @patch.object(ContactFormRateThrottle, "rate", "1/hour", create=True)
    def test_throttle_exceeded_returns_429(self) -> None:
        first = self.client.post(self.url, self.valid_payload, format="json")
        second = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(second.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    @patch("config.mail.EmailMultiAlternatives.send", side_effect=RuntimeError("smtp down"))
    def test_email_failure_still_returns_200(self, _mock_send) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["detail"], ContactService.SUCCESS_DETAIL)

    @override_settings(
        CONTACT_ADMIN_RECIPIENTS="",
        PROJECT_MESSAGE_ADMIN_RECIPIENTS="",
    )
    def test_falls_back_to_active_administrator_emails(self) -> None:
        admin_role = Role.objects.get(role_name="Administrator")
        User.objects.create_user(
            email="studio-admin@example.com",
            full_name="Studio Admin",
            password="StrongPass123!",
            role=admin_role,
            country="India",
            email_verified=True,
        )

        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)  # the enquiry, then the visitor's confirmation
        self.assertEqual(mail.outbox[0].to, ["studio-admin@example.com"])

    @override_settings(
        CONTACT_ADMIN_RECIPIENTS="",
        PROJECT_MESSAGE_ADMIN_RECIPIENTS="project-inbox@example.com",
    )
    def test_falls_back_to_project_message_recipients(self) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)  # the enquiry, then the visitor's confirmation
        self.assertEqual(mail.outbox[0].to, ["project-inbox@example.com"])
