"""Opening the verification link signs in only the browser that did the sign-up."""

import re

from django.core import mail
from django.core.cache import cache
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from accounts.auth_cookies import SIGNUP_COOKIE_NAME
from accounts.models import Role, User

PASSWORD = "StrongPass123!"
EMAIL = "newcomer@example.com"


class VerifySignsInTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()

    def _sign_up(self, client, email=EMAIL):
        mail.outbox.clear()
        response = client.post(
            reverse("accounts:register"),
            {
                "full_name": "New Comer",
                "email": email,
                "password": PASSWORD,
                "password_confirm": PASSWORD,
                "accepted_legal": {"terms": "2026-09-18", "privacy": "2026-11-30"},
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        return response

    def _link(self):
        uid, token = re.search(r"/verify-email/([^/\s]+)/([^/\s]+)", mail.outbox[0].body).groups()
        return {"uid": uid, "token": token}

    def _confirm(self, client, payload):
        return client.post(reverse("accounts:email-verification-confirm"), payload, format="json")

    def test_the_same_browser_is_signed_in(self) -> None:
        self._sign_up(self.client)

        response = self._confirm(self.client, self._link())

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["user"]["email"], EMAIL)
        self.assertTrue(response.data["access"])
        self.assertTrue(response.cookies["refresh_token"].value)
        self.assertEqual(response.cookies[SIGNUP_COOKIE_NAME]["max-age"], 0)

    def test_another_browser_is_verified_but_not_signed_in(self) -> None:
        self._sign_up(self.client)

        response = self._confirm(APIClient(), self._link())

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh_token", response.cookies)
        self.assertTrue(User.objects.get(email=EMAIL).email_verified)

    def test_a_used_link_does_not_sign_in_again(self) -> None:
        self._sign_up(self.client)
        link = self._link()
        self._confirm(APIClient(), link)

        response = self._confirm(self.client, link)

        self.assertNotIn("access", response.data)

    def test_the_cookie_of_another_sign_up_does_not_sign_in(self) -> None:
        self._sign_up(self.client)
        link = self._link()
        other = APIClient()
        self._sign_up(other, "someone.else@example.com")

        response = self._confirm(other, link)

        self.assertNotIn("access", response.data)

    def test_a_forged_cookie_does_not_sign_in(self) -> None:
        self._sign_up(self.client)
        link = self._link()
        forger = APIClient()
        forger.cookies[SIGNUP_COOKIE_NAME] = str(User.objects.get(email=EMAIL).pk)

        response = self._confirm(forger, link)

        self.assertNotIn("access", response.data)

    def test_sign_up_sets_the_same_cookie_for_a_registered_email(self) -> None:
        User.objects.create_user(
            email=EMAIL,
            full_name="Taken",
            password=PASSWORD,
            role=Role.objects.get(role_name="Customer"),
            email_verified=True,
        )

        response = self._sign_up(self.client)

        self.assertTrue(response.cookies[SIGNUP_COOKIE_NAME]["httponly"])
        self.assertIn("/forgot-password", mail.outbox[0].body)
        self.assertIn("/login", mail.outbox[0].body)
