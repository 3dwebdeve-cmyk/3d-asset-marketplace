"""A second sign-up on an account that never verified gets a link that finishes it."""

import re

from django.core import mail
from django.core.cache import cache
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Role, User

FIRST_PASSWORD = "FirstPassword123!"
NEW_PASSWORD = "ChosenByOwner456!"
EMAIL = "pending@example.com"


class FinishSignupLinkTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.user = User.objects.create_user(
            email=EMAIL,
            full_name="Pending User",
            password=FIRST_PASSWORD,
            role=Role.objects.get(role_name="Customer"),
            email_verified=False,
        )

    def _sign_up_again(self):
        mail.outbox.clear()
        response = self.client.post(
            reverse("accounts:register"),
            {
                "full_name": "Pending User",
                "email": EMAIL,
                "password": NEW_PASSWORD,
                "password_confirm": NEW_PASSWORD,
                "accepted_legal": {"terms": "2026-09-18", "privacy": "2026-11-30"},
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        return response

    def _confirm(self, uid: str, token: str):
        return self.client.post(
            reverse("accounts:password-reset-confirm"),
            {
                "uid": uid,
                "token": token,
                "new_password": NEW_PASSWORD,
                "new_password_confirm": NEW_PASSWORD,
            },
            format="json",
        )

    def _login(self, password: str):
        return self.client.post(
            reverse("accounts:login"), {"email": EMAIL, "password": password}, format="json"
        )

    def test_second_sign_up_sends_the_setup_link_and_changes_nothing_yet(self) -> None:
        self._sign_up_again()

        self.assertEqual(
            [m.subject for m in mail.outbox],
            ["Finish setting up your 3D Asset Marketplace account"],
        )
        self.assertRegex(mail.outbox[0].body, r"/reset-password/[^/\s]+/[^/\s?]+\?setup=1")
        self.user.refresh_from_db()
        self.assertFalse(self.user.email_verified)
        self.assertTrue(self.user.check_password(FIRST_PASSWORD))

    def test_the_link_verifies_the_email_and_only_the_new_password_works(self) -> None:
        self._sign_up_again()
        uid, token = re.search(
            r"/reset-password/([^/\s]+)/([^/\s?]+)", mail.outbox[0].body
        ).groups()

        response = self._confirm(uid, token)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("Your email is verified", response.data["detail"])
        self.user.refresh_from_db()
        self.assertTrue(self.user.email_verified)
        self.assertEqual(self._login(NEW_PASSWORD).status_code, status.HTTP_200_OK)
        self.assertNotEqual(self._login(FIRST_PASSWORD).status_code, status.HTTP_200_OK)
        self.assertEqual(self._confirm(uid, token).status_code, status.HTTP_400_BAD_REQUEST)

    def test_a_disabled_unverified_account_only_gets_the_notice(self) -> None:
        User.objects.filter(pk=self.user.pk).update(is_active=False)

        self._sign_up_again()

        self.assertEqual([m.subject for m in mail.outbox], ["You already have a 3D Asset Marketplace account"])
