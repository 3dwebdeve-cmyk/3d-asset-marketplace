"""Sign-out ends the session even when the cookie was just renewed or is missing.

Before the fix, a renewal running at the moment of sign-out replaced the cookie's token, so
logout found it blacklisted, answered 401 and ended nothing: the renewed token stayed valid
and, for an administrator, every other browser stayed signed in. Sign-out without the cookie
ended nothing either, although the access header said who was signing out.
"""

from __future__ import annotations

from django.conf import settings
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from accounts.models import Role, User, UserSession


@override_settings(MAX_CUSTOMER_SESSIONS=5, ADMIN_MFA_REQUIRED=False)
class LogoutAlwaysEndsSessionTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.password = "StrongPass123!"
        self.customer = self._user("logout-customer@example.com", "Customer")
        self.admin = self._user("logout-admin@example.com", "Administrator")
        self.cookie = settings.JWT_REFRESH_COOKIE_NAME
        self.logout_url = reverse("accounts:logout")
        self.refresh_url = reverse("accounts:token-refresh")

    def _user(self, email: str, role: str) -> User:
        return User.objects.create_user(
            email=email,
            full_name=role,
            password=self.password,
            role=Role.objects.get(role_name=role),
            email_verified=True,
        )

    def _sign_in(self, user: User) -> APIClient:
        url = reverse("accounts:admin-login" if user == self.admin else "accounts:login")
        client = APIClient()
        response = client.post(url, {"email": user.email, "password": self.password}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
        return client

    def _me(self, user: User) -> str:
        return reverse("accounts:admin-me" if user == self.admin else "accounts:me")

    def _renew_then_present_old_cookie(self, client: APIClient) -> str:
        """A renewal replaces the cookie while sign-out still carries the old one."""
        old = client.cookies[self.cookie].value
        renewed = client.post(self.refresh_url, {}, format="json")
        self.assertEqual(renewed.status_code, status.HTTP_200_OK, renewed.data)
        new = renewed.cookies[self.cookie].value
        client.cookies[self.cookie] = old
        return new

    def _active(self, user: User) -> int:
        return UserSession.objects.filter(user=user, revoked_at__isnull=True).count()

    def test_customer_sign_out_with_a_just_renewed_cookie_ends_the_session(self) -> None:
        client = self._sign_in(self.customer)
        renewed_token = self._renew_then_present_old_cookie(client)

        logout = client.post(self.logout_url, {}, format="json")

        self.assertEqual(logout.status_code, status.HTTP_204_NO_CONTENT, logout.data)
        self.assertEqual(self._active(self.customer), 0)
        # The token the renewal handed out no longer works either.
        thief = APIClient()
        thief.cookies[self.cookie] = renewed_token
        self.assertEqual(
            thief.post(self.refresh_url, {}, format="json").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

    def test_admin_sign_out_with_a_just_renewed_cookie_signs_out_every_browser(self) -> None:
        client = self._sign_in(self.admin)
        other_browser = self._sign_in(self.admin)
        self._renew_then_present_old_cookie(client)

        logout = client.post(self.logout_url, {}, format="json")

        self.assertEqual(logout.status_code, status.HTTP_204_NO_CONTENT, logout.data)
        self.assertEqual(self._active(self.admin), 0)
        self.assertEqual(
            other_browser.get(self._me(self.admin)).status_code, status.HTTP_401_UNAUTHORIZED
        )

    def test_customer_sign_out_without_the_cookie_ends_the_session_of_the_access_header(
        self,
    ) -> None:
        client = self._sign_in(self.customer)
        other_device = self._sign_in(self.customer)
        client.cookies.clear()

        logout = client.post(self.logout_url, {}, format="json")

        self.assertEqual(logout.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(client.get(self._me(self.customer)).status_code, status.HTTP_401_UNAUTHORIZED)
        # A customer's sign-out ends only this device.
        self.assertEqual(other_device.get(self._me(self.customer)).status_code, status.HTTP_200_OK)

    def test_admin_sign_out_without_the_cookie_signs_out_every_browser(self) -> None:
        client = self._sign_in(self.admin)
        other_browser = self._sign_in(self.admin)
        client.cookies.clear()

        logout = client.post(self.logout_url, {}, format="json")

        self.assertEqual(logout.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(self._active(self.admin), 0)
        self.assertEqual(
            other_browser.get(self._me(self.admin)).status_code, status.HTTP_401_UNAUTHORIZED
        )

    def test_another_accounts_cookie_is_refused_and_that_account_stays_signed_in(self) -> None:
        victim = self._sign_in(self.customer)
        caller = self._sign_in(self.admin)
        caller.cookies[self.cookie] = victim.cookies[self.cookie].value

        logout = caller.post(self.logout_url, {}, format="json")

        self.assertEqual(logout.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(victim.get(self._me(self.customer)).status_code, status.HTTP_200_OK)
        # The caller asked to sign out, so their own session still ends.
        self.assertEqual(self._active(self.admin), 0)

    def test_a_token_with_a_bad_signature_ends_nothing(self) -> None:
        victim = self._sign_in(self.customer)
        header, payload, _signature = victim.cookies[self.cookie].value.split(".")
        stranger = APIClient()
        stranger.cookies[self.cookie] = f"{header}.{payload}.forged"

        logout = stranger.post(self.logout_url, {}, format="json")

        self.assertEqual(logout.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(victim.get(self._me(self.customer)).status_code, status.HTTP_200_OK)
