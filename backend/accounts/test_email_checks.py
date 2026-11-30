from unittest.mock import MagicMock, patch

import dns.exception
import dns.resolver
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts import email_checks
from accounts.email_checks import (
    DISPOSABLE_EMAIL_MESSAGE,
    UNDELIVERABLE_EMAIL_MESSAGE,
    email_problem,
    is_disposable_domain,
)
from accounts.models import User

LOCMEM_CACHE = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "email-check-tests",
    }
}


def _mx(*exchanges: str) -> list[MagicMock]:
    return [MagicMock(exchange=exchange) for exchange in exchanges]


class DisposableDomainTests(SimpleTestCase):
    def test_throwaway_services_and_their_subdomains(self) -> None:
        self.assertTrue(is_disposable_domain("mailinator.com"))
        self.assertTrue(is_disposable_domain("inbox.mailinator.com"))
        self.assertTrue(is_disposable_domain("10minutemail.co.uk"))

    def test_ordinary_domains(self) -> None:
        for domain in ("gmail.com", "example.com", "studio.in", "com", "notmailinator.example"):
            self.assertFalse(is_disposable_domain(domain), domain)

    def test_throwaway_is_refused_even_with_dns_checks_off(self) -> None:
        with override_settings(EMAIL_DOMAIN_CHECK_ENABLED=False):
            self.assertEqual(email_problem("a@yopmail.com"), DISPOSABLE_EMAIL_MESSAGE)


@override_settings(EMAIL_DOMAIN_CHECK_ENABLED=True, CACHES=LOCMEM_CACHE)
class DomainLookupTests(SimpleTestCase):
    def setUp(self) -> None:
        cache.clear()
        patcher = patch("dns.resolver.Resolver")
        self.resolver = patcher.start().return_value
        self.addCleanup(patcher.stop)

    def test_domain_with_mail_servers_is_fine(self) -> None:
        self.resolver.resolve.return_value = _mx("mx1.studio.in.")
        self.assertIsNone(email_problem("hello@studio.in"))

    def test_domain_that_does_not_exist_is_refused(self) -> None:
        self.resolver.resolve.side_effect = dns.resolver.NXDOMAIN()
        self.assertEqual(email_problem("someone@gmial.con"), UNDELIVERABLE_EMAIL_MESSAGE)

    def test_null_mx_means_no_mail(self) -> None:
        self.resolver.resolve.return_value = _mx(".")
        self.assertEqual(email_problem("someone@nomail.example"), UNDELIVERABLE_EMAIL_MESSAGE)

    def test_no_mx_but_an_address_record_still_takes_mail(self) -> None:
        def resolve(domain, record_type):
            if record_type == "MX":
                raise dns.resolver.NoAnswer()
            return MagicMock()

        self.resolver.resolve.side_effect = resolve
        self.assertIsNone(email_problem("someone@small-host.example"))

    def test_no_mx_and_no_address_is_refused(self) -> None:
        self.resolver.resolve.side_effect = dns.resolver.NoAnswer()
        self.assertEqual(email_problem("someone@parked.example"), UNDELIVERABLE_EMAIL_MESSAGE)

    def test_dns_outage_refuses_no_one(self) -> None:
        self.resolver.resolve.side_effect = dns.exception.Timeout()
        self.assertIsNone(email_problem("someone@studio.in"))
        self.resolver.resolve.side_effect = dns.resolver.NoNameservers()
        self.assertIsNone(email_problem("someone@studio.in"))

    def test_big_providers_need_no_lookup(self) -> None:
        self.assertIsNone(email_problem("someone@gmail.com"))
        self.resolver.resolve.assert_not_called()

    def test_each_domain_is_looked_up_once(self) -> None:
        self.resolver.resolve.return_value = _mx("mx.studio.in.")
        email_problem("a@studio.in")
        email_problem("b@studio.in")
        self.assertEqual(self.resolver.resolve.call_count, 1)

    def test_failed_lookup_is_not_cached(self) -> None:
        self.resolver.resolve.side_effect = dns.exception.Timeout()
        email_problem("a@studio.in")
        self.resolver.resolve.side_effect = None
        self.resolver.resolve.return_value = _mx("mx.studio.in.")
        email_problem("b@studio.in")
        self.assertEqual(self.resolver.resolve.call_count, 2)

    @override_settings(EMAIL_DOMAIN_CHECK_ENABLED=False)
    def test_switch_turns_dns_checks_off(self) -> None:
        self.assertIsNone(email_problem("someone@gmial.con"))
        self.resolver.resolve.assert_not_called()


@override_settings(CACHES=LOCMEM_CACHE)
class RegisterEmailCheckTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.url = reverse("accounts:register")

    def _payload(self, email: str) -> dict:
        return {
            "full_name": "New Customer",
            "email": email,
            "password": "StrongPass123!",
            "password_confirm": "StrongPass123!",
            "accepted_legal": {"terms": "2026-09-18", "privacy": "2026-11-30"},
        }

    def test_throwaway_email_cannot_register(self) -> None:
        response = self.client.post(self.url, self._payload("me@mailinator.com"), format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(str(response.data["email"][0]), DISPOSABLE_EMAIL_MESSAGE)
        self.assertFalse(User.objects.filter(email="me@mailinator.com").exists())

    @override_settings(EMAIL_DOMAIN_CHECK_ENABLED=True)
    def test_email_whose_domain_takes_no_mail_cannot_register(self) -> None:
        with patch.object(email_checks, "_lookup", return_value=False):
            response = self.client.post(self.url, self._payload("me@gmial.con"), format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(str(response.data["email"][0]), UNDELIVERABLE_EMAIL_MESSAGE)
        self.assertFalse(User.objects.filter(email="me@gmial.con").exists())
