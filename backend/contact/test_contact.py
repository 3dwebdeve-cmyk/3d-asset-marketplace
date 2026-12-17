from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Role, User
from accounts.throttles import ContactFormEmailRateThrottle, ContactFormRateThrottle
from contact.services import ContactService, ContactSubmissionData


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
        self.assertEqual(len(mail.outbox), 2)
        email = mail.outbox[0]
        self.assertEqual(email.to, ["admin-inbox@example.com"])
        self.assertEqual(email.reply_to, ["alex@example.com"])
        self.assertIn("Contact form:", email.subject)
        self.assertIn("Alex Creator", email.body)
        self.assertIn("alex@example.com", email.body)
        self.assertIn("custom project process", email.body)

    def test_visitor_gets_confirmation_after_team_email(self) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(mail.outbox[1].to, ["alex@example.com"])
        self.assertEqual(mail.outbox[1].subject, "We received your enquiry | AssetHive3D")
        self.assertIn("Hi Alex Creator,", mail.outbox[1].body)
        self.assertIn("contact you within 24 hours", mail.outbox[1].body)

    def test_job_queued_before_the_change_sends_nothing(self) -> None:
        from contact.tasks import send_contact_acknowledgement_task

        send_contact_acknowledgement_task.run("alex@example.com")

        self.assertEqual(len(mail.outbox), 0)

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
        self.assertEqual(len(mail.outbox), 2)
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
        self.assertEqual(len(mail.outbox), 1)  # customer confirmation uses the main service
        self.assertEqual(mail.outbox[0].to, ["alex@example.com"])

    @override_settings(
        CONTACT_SMTP_USER="studio.enquiries@gmail.com",
        CONTACT_SMTP_PASSWORD="abcdefghijklmnop",
    )
    @patch(
        "django.core.mail.backends.smtp.EmailBackend.send_messages",
        side_effect=OSError("535 login refused"),
    )
    def test_own_account_failure_falls_back_to_main_service(self, _smtp) -> None:
        with self.assertLogs("contact.notifications", level="INFO") as logs:
            response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)  # team email and customer confirmation
        self.assertEqual(mail.outbox[0].to, ["admin-inbox@example.com"])
        self.assertEqual(mail.outbox[0].reply_to, ["alex@example.com"])
        text = "\n".join(logs.output)
        self.assertIn("route_failed via=own_account", text)
        self.assertIn("via=main_service", text)

    @override_settings(
        CONTACT_SMTP_USER="studio.enquiries@gmail.com",
        CONTACT_SMTP_PASSWORD="abcdefghijklmnop",
    )
    @patch("django.core.mail.backends.smtp.EmailBackend.send_messages", return_value=1)
    @patch(
        "django.core.mail.backends.locmem.EmailBackend.send_messages",
        side_effect=OSError("brevo down"),
    )
    def test_main_service_outage_does_not_matter_when_own_account_works(self, _main, smtp) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(smtp.call_count, 1)
        self.assertEqual(_main.call_count, 1)  # customer confirmation uses the main service

    @patch("contact.services.MailLogService.mark_failed")
    @patch("contact.services.enqueue_after_commit")
    @patch("contact.services.send_text_mail", side_effect=OSError("down"))
    def test_raises_for_retry_only_when_every_route_fails(self, send, enqueue, mark_failed) -> None:
        data = ContactSubmissionData(
            name="Alex", email="alex@example.com", subject="Hi", message="Hello there team."
        )
        with override_settings(CONTACT_SMTP_USER="s@gmail.com", CONTACT_SMTP_PASSWORD="pw"):
            with self.assertRaises(RuntimeError):
                ContactService.deliver(data)

        self.assertEqual(send.call_count, 2)  # own account, then main service
        self.assertIn("own_account", mark_failed.call_args.args[1])
        self.assertIn("main_service", mark_failed.call_args.args[1])
        enqueue.assert_not_called()

    @override_settings(
        CONTACT_ADMIN_RECIPIENTS="studio.enquiries@gmail.com",
        CONTACT_SMTP_USER="Studio.Enquiries@gmail.com",
        CONTACT_SMTP_PASSWORD="abcdefghijklmnop",
    )
    @patch("django.core.mail.backends.smtp.EmailBackend.send_messages", return_value=1)
    def test_warns_when_the_account_emails_itself(self, _smtp) -> None:
        with self.assertLogs("contact.notifications", level="WARNING") as logs:
            self.client.post(self.url, self.valid_payload, format="json")

        self.assertIn("contact_smtp_sends_to_itself", "\n".join(logs.output))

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

    @patch.object(ContactFormRateThrottle, "rate", "2/hour", create=True)
    def test_rejected_attempts_do_not_use_up_tries(self) -> None:
        for _ in range(5):  # a visitor fixing mistakes
            bad = self.client.post(self.url, {**self.valid_payload, "email": "not-an-email"}, format="json")
            self.assertEqual(bad.status_code, status.HTTP_400_BAD_REQUEST)

        first = self.client.post(self.url, self.valid_payload, format="json")
        second = self.client.post(self.url, {**self.valid_payload, "email": "sam@example.com"}, format="json")
        third = self.client.post(self.url, {**self.valid_payload, "email": "kim@example.com"}, format="json")

        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(second.status_code, status.HTTP_200_OK)
        self.assertEqual(third.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_one_network_can_send_many_enquiries_from_different_people(self) -> None:
        for index in range(12):  # colleagues in one office share an address
            payload = {**self.valid_payload, "email": f"person{index}@example.com"}
            response = self.client.post(self.url, payload, format="json")
            self.assertEqual(response.status_code, status.HTTP_200_OK, msg=index)

    @patch.object(ContactFormEmailRateThrottle, "rate", "2/hour", create=True)
    def test_one_email_address_is_limited(self) -> None:
        responses = [self.client.post(self.url, self.valid_payload, format="json") for _ in range(3)]

        self.assertEqual([r.status_code for r in responses], [200, 200, 429])
        other = self.client.post(self.url, {**self.valid_payload, "email": "sam@example.com"}, format="json")
        self.assertEqual(other.status_code, status.HTTP_200_OK)

    def test_each_enquiry_gets_its_own_subject(self) -> None:
        payload = {
            **self.valid_payload,
            "subject": "Custom project enquiry",
            "message": "Reference: REF-ENQ-AB12CD34EF\nServices: Renders\nProject: Chair",
        }
        self.client.post(self.url, payload, format="json")
        self.client.post(self.url, {**self.valid_payload, "subject": "Custom project enquiry"}, format="json")

        first, second = (m.subject for m in mail.outbox if m.to == ["admin-inbox@example.com"])
        self.assertEqual(first, "Contact form: Custom project enquiry | Alex Creator | #REF-ENQ-AB12CD34EF")
        self.assertTrue(second.startswith("Contact form: Custom project enquiry | Alex Creator | #"))
        self.assertNotEqual(first, second)

    def test_contact_page_message_is_not_announced_as_a_project(self) -> None:
        message = "Topic: Complaint\nOrder number: INV-2026-7\n\nThe file will not open.\n\nBudget: none"
        self.client.post(self.url, {**self.valid_payload, "message": message}, format="json")

        email = mail.outbox[0]
        html = email.alternatives[0][0]
        self.assertIn("New contact message", html)
        self.assertNotIn("project enquiry", html)
        for label in ("Topic", "Order number", "Message"):
            self.assertIn(f">{label}</th>", html)
        # What the visitor typed stays in one piece, even a line that looks like a brief field.
        self.assertNotIn(">Budget</th>", html)
        self.assertIn(message, email.body)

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
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(mail.outbox[0].to, ["studio-admin@example.com"])

    @override_settings(
        CONTACT_ADMIN_RECIPIENTS="",
        PROJECT_MESSAGE_ADMIN_RECIPIENTS="project-inbox@example.com",
    )
    def test_falls_back_to_project_message_recipients(self) -> None:
        response = self.client.post(self.url, self.valid_payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(mail.outbox[0].to, ["project-inbox@example.com"])
