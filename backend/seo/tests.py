"""SEO console phase 1: the SEO Editor role, its sign-in, its API and the office-IP lock."""

from __future__ import annotations

import base64
import os
import re
import subprocess
import sys
from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts import mfa
from accounts.models import ActivityLog, Role, User
from accounts.security_notices import (
    deliver_admin_session_ip_changed_alert,
    deliver_admin_sign_in_alert,
    deliver_mfa_enabled,
    deliver_mfa_enrollment_code,
)
from accounts.services import AuthenticationService

PASSWORD = "Seo-Strong-Pass-2026!"
NOW = 1_800_000_000.0  # Fixed clock so authenticator codes are predictable.
OFFICE_IP = "203.0.113.10"
ELSEWHERE_IP = "198.51.100.77"


def _code(secret_b32: str, at: float) -> str:
    padded = secret_b32 + "=" * (-len(secret_b32) % 8)
    return mfa.hotp(base64.b32decode(padded), mfa.current_counter(at))


def _make_user(email: str, role_name: str, **extra) -> User:
    return User.objects.create_user(
        email=email,
        full_name=extra.pop("full_name", "Test Person"),
        password=PASSWORD,
        role=Role.objects.get(role_name=role_name),
        email_verified=True,
        **extra,
    )


def _bearer(user: User, *, mfa_passed: bool = True) -> str:
    tokens = AuthenticationService.build_tokens(user, mfa=mfa_passed)
    return f"Bearer {tokens['access']}"


class SeoEditorRoleTests(APITestCase):
    def test_the_role_exists_after_migrations(self) -> None:
        self.assertTrue(Role.objects.filter(role_name="SEO Editor").exists())

    def test_role_helpers(self) -> None:
        seo = _make_user("seo-role@example.com", "SEO Editor")
        admin = _make_user("admin-role@example.com", "Administrator")
        customer = _make_user("customer-role@example.com", "Customer")

        self.assertTrue(AuthenticationService.is_seo_editor(seo))
        self.assertFalse(AuthenticationService.is_administrator(seo))
        self.assertTrue(AuthenticationService.is_console_staff(seo))
        self.assertTrue(AuthenticationService.is_console_staff(admin))
        self.assertFalse(AuthenticationService.is_console_staff(customer))

        seo.is_active = False
        self.assertFalse(AuthenticationService.is_console_staff(seo))


@override_settings(ADMIN_MFA_REQUIRED=True, SEO_CONSOLE_ALLOWED_IPS=[])
class SeoSignInTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.seo = _make_user("seo-sign-in@example.com", "SEO Editor", full_name="Sam Seo")
        self.clock = patch("accounts.mfa.time.time", return_value=NOW)
        self.clock.start()
        self.addCleanup(self.clock.stop)

    def _login(self, email: str, url_name: str = "accounts:seo-login"):
        cache.clear()
        return self.client.post(
            reverse(url_name), {"email": email, "password": PASSWORD}, format="json"
        )

    def _enrollment_code(self) -> str:
        messages = [m for m in mail.outbox if "two-factor setup code" in m.subject]
        self.assertTrue(messages, "no setup code email was sent")
        return re.search(r"Setup code: (\S+)", messages[-1].body).group(1)

    def _enroll(self) -> dict:
        login = self._login(self.seo.email)
        self.assertEqual(login.status_code, status.HTTP_200_OK, login.data)
        self.assertTrue(login.data["mfa_required"])
        self.assertTrue(login.data["setup_required"])
        token = login.data["mfa_token"]
        setup = self.client.post(
            reverse("accounts:seo-mfa-setup"),
            {"mfa_token": token, "enrollment_code": self._enrollment_code()},
            format="json",
        )
        self.assertEqual(setup.status_code, status.HTTP_200_OK, setup.data)
        confirm = self.client.post(
            reverse("accounts:seo-mfa-confirm"),
            {"mfa_token": token, "code": _code(setup.data["secret"], NOW)},
            format="json",
        )
        self.assertEqual(confirm.status_code, status.HTTP_200_OK, confirm.data)
        return {"secret": setup.data["secret"], "confirm": confirm.data}

    def test_full_sign_in_with_setup_gives_a_two_factor_session(self) -> None:
        result = self._enroll()["confirm"]

        self.assertEqual(result["user"]["role"], "SEO Editor")
        self.assertEqual(len(result["recovery_codes"]), 10)
        me = self.client.get(
            reverse("seo:me"), HTTP_AUTHORIZATION=f"Bearer {result['access']}"
        )
        self.assertEqual(me.status_code, status.HTTP_200_OK, me.data)
        self.assertEqual(me.data["email"], self.seo.email)

    def test_later_sign_in_verifies_the_authenticator_code(self) -> None:
        secret = self._enroll()["secret"]
        login = self._login(self.seo.email)
        self.assertFalse(login.data["setup_required"])

        with patch("accounts.mfa.time.time", return_value=NOW + 60):
            verify = self.client.post(
                reverse("accounts:seo-mfa-verify"),
                {"mfa_token": login.data["mfa_token"], "code": _code(secret, NOW + 60)},
                format="json",
            )
        self.assertEqual(verify.status_code, status.HTTP_200_OK, verify.data)
        self.assertIn("access", verify.data)

    def test_sign_in_is_recorded_in_the_activity_log(self) -> None:
        self._enroll()

        entry = ActivityLog.objects.filter(action="seo_sign_in").first()
        self.assertIsNotNone(entry)
        self.assertEqual(entry.actor_id, self.seo.pk)
        self.assertEqual(entry.metadata.get("method"), "totp")

    def test_setup_email_speaks_of_the_seo_console_not_administrators(self) -> None:
        self._login(self.seo.email)

        message = [m for m in mail.outbox if "two-factor setup code" in m.subject][-1]
        self.assertEqual(message.subject, "Your SEO console two-factor setup code")
        self.assertNotIn("administrator", message.body.lower())

    def test_seo_login_refuses_administrators_and_customers_like_a_wrong_password(self) -> None:
        _make_user("admin-on-seo@example.com", "Administrator")
        _make_user("customer-on-seo@example.com", "Customer")

        for email in ("admin-on-seo@example.com", "customer-on-seo@example.com"):
            with self.subTest(email=email):
                response = self._login(email)
                self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
                self.assertNotIn("mfa_token", response.data)

    def test_admin_login_refuses_an_seo_editor(self) -> None:
        response = self._login(self.seo.email, "accounts:admin-login")

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_customer_login_refuses_an_seo_editor(self) -> None:
        """The public sign-in must not hand out a session that skips the second factor."""
        response = self._login(self.seo.email, "accounts:login")

        self.assertIn(
            response.status_code, (status.HTTP_400_BAD_REQUEST, status.HTTP_401_UNAUTHORIZED)
        )
        self.assertNotIn("access", response.data)

    def test_an_admin_mfa_token_cannot_finish_on_the_seo_endpoints(self) -> None:
        admin = _make_user("admin-token@example.com", "Administrator")
        token = mfa.issue_mfa_token(admin)

        response = self.client.post(
            reverse("accounts:seo-mfa-verify"), {"mfa_token": token, "code": "123456"}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["code"], "mfa_expired")


@override_settings(ADMIN_MFA_REQUIRED=True, SEO_CONSOLE_ALLOWED_IPS=[], ADMIN_CONSOLE_ALLOWED_IPS=[])
class SeoApiPermissionTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.seo = _make_user("seo-perm@example.com", "SEO Editor")
        self.admin = _make_user("admin-perm@example.com", "Administrator")
        self.customer = _make_user("customer-perm@example.com", "Customer")

    def test_seo_editors_and_administrators_open_the_seo_api(self) -> None:
        for user in (self.seo, self.admin):
            with self.subTest(role=user.role.role_name):
                response = self.client.get(reverse("seo:me"), HTTP_AUTHORIZATION=_bearer(user))
                self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_customers_and_visitors_are_refused(self) -> None:
        response = self.client.get(reverse("seo:me"), HTTP_AUTHORIZATION=_bearer(self.customer))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get(reverse("seo:me")).status_code, status.HTTP_401_UNAUTHORIZED)

    def test_an_seo_editor_cannot_reach_admin_apis(self) -> None:
        header = _bearer(self.seo)
        for url in (
            reverse("accounts:admin-me"),
            reverse("accounts:admin-users"),
            "/api/v1/admin/orders/",
            "/api/v1/admin/payments/",
            "/api/v1/admin/products/",
            "/api/v1/admin/dashboard/stats/",
            "/api/v1/admin/activity-logs/",
        ):
            with self.subTest(url=url):
                response = self.client.get(url, HTTP_AUTHORIZATION=header)
                self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN, url)

    def test_an_seo_session_without_the_second_factor_is_refused(self) -> None:
        response = self.client.get(
            reverse("seo:me"), HTTP_AUTHORIZATION=_bearer(self.seo, mfa_passed=False)
        )

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_seo_answers_are_never_cached(self) -> None:
        response = self.client.get(reverse("seo:me"), HTTP_AUTHORIZATION=_bearer(self.seo))

        self.assertIn("no-store", response["Cache-Control"])


class SeoOfficeIpLockTests(APITestCase):
    """SEO_CONSOLE_ALLOWED_IPS guards /api/v1/auth/seo/* and /api/v1/seo/*."""

    def setUp(self) -> None:
        cache.clear()

    def _post_login(self, ip: str):
        return self.client.post(
            reverse("accounts:seo-login"),
            {"email": "nobody@example.com", "password": "wrong-password"},
            format="json",
            REMOTE_ADDR=ip,
        )

    @override_settings(SEO_CONSOLE_ALLOWED_IPS=[f"{OFFICE_IP}/32"])
    def test_outside_the_office_the_sign_in_and_api_answer_403(self) -> None:
        self.assertEqual(self._post_login(ELSEWHERE_IP).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            self.client.get(reverse("seo:me"), REMOTE_ADDR=ELSEWHERE_IP).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    @override_settings(SEO_CONSOLE_ALLOWED_IPS=[f"{OFFICE_IP}/32"])
    def test_from_the_office_the_request_reaches_the_view(self) -> None:
        # A wrong password, not the lock: 401.
        self.assertEqual(self._post_login(OFFICE_IP).status_code, status.HTTP_401_UNAUTHORIZED)

    @override_settings(SEO_CONSOLE_ALLOWED_IPS=[], DEPLOYMENT_PROFILE="production")
    def test_production_without_an_office_ip_keeps_the_seo_console_closed(self) -> None:
        self.assertEqual(self._post_login(OFFICE_IP).status_code, status.HTTP_403_FORBIDDEN)

    @override_settings(SEO_CONSOLE_ALLOWED_IPS=[], DEPLOYMENT_PROFILE="local")
    def test_local_development_without_an_office_ip_stays_open(self) -> None:
        self.assertEqual(self._post_login(OFFICE_IP).status_code, status.HTTP_401_UNAUTHORIZED)

    @override_settings(
        SEO_CONSOLE_ALLOWED_IPS=[f"{OFFICE_IP}/32"],
        ADMIN_CONSOLE_ALLOWED_IPS=["192.0.2.1/32"],
    )
    def test_the_two_locks_are_separate(self) -> None:
        # The admin lock does not open the SEO console, and the SEO lock does not open admin.
        self.assertEqual(self._post_login(OFFICE_IP).status_code, status.HTTP_401_UNAUTHORIZED)
        admin_login = self.client.post(
            reverse("accounts:admin-login"),
            {"email": "nobody@example.com", "password": "wrong-password"},
            format="json",
            REMOTE_ADDR=OFFICE_IP,
        )
        self.assertEqual(admin_login.status_code, status.HTTP_403_FORBIDDEN)

    @override_settings(SEO_CONSOLE_ALLOWED_IPS=[f"{OFFICE_IP}/32"])
    def test_forged_forwarded_headers_do_not_pass_the_lock(self) -> None:
        response = self.client.post(
            reverse("accounts:seo-login"),
            {"email": "nobody@example.com", "password": "wrong-password"},
            format="json",
            REMOTE_ADDR=ELSEWHERE_IP,
            HTTP_X_FORWARDED_FOR=OFFICE_IP,
            HTTP_CF_CONNECTING_IP=OFFICE_IP,
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


@override_settings(ADMIN_STEP_UP_REQUIRED=False, ADMIN_CONSOLE_ALLOWED_IPS=[])
class AdminUsersSeoRoleTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.admin = _make_user("admin-users-seo@example.com", "Administrator")
        self.client.force_authenticate(self.admin)

    def test_an_administrator_creates_an_seo_editor(self) -> None:
        response = self.client.post(
            reverse("accounts:admin-users"),
            {
                "full_name": "New Seo",
                "email": "new-seo@example.com",
                "password": PASSWORD,
                "password_confirm": PASSWORD,
                "role": "SEO Editor",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        created = User.objects.get(email="new-seo@example.com")
        self.assertEqual(created.role.role_name, "SEO Editor")
        # Django's is_staff is for administrators only.
        self.assertFalse(created.is_staff)
        self.assertTrue(ActivityLog.objects.filter(action="user_create").exists())

    def test_the_users_list_filters_by_the_seo_role(self) -> None:
        _make_user("listed-seo@example.com", "SEO Editor")

        response = self.client.get(reverse("accounts:admin-users"), {"role": "SEO Editor"})

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([row["email"] for row in response.data["results"]], ["listed-seo@example.com"])

    def test_a_customer_becomes_an_seo_editor_and_is_signed_out(self) -> None:
        customer = _make_user("promote@example.com", "Customer")
        version = customer.token_version

        response = self.client.patch(
            reverse("accounts:admin-user-detail", args=[customer.pk]),
            {"role": "SEO Editor"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        customer.refresh_from_db()
        self.assertEqual(customer.role.role_name, "SEO Editor")
        self.assertGreater(customer.token_version, version)


class SeoSecurityEmailWordingTests(APITestCase):
    """Emails to the SEO team name the SEO console and the site owner, never administrators."""

    def test_seo_editor_emails(self) -> None:
        seo = _make_user("seo-mail@example.com", "SEO Editor")
        deliver_mfa_enrollment_code(seo, "ABCD-1234")
        deliver_admin_sign_in_alert(seo, "Firefox", "totp")
        deliver_admin_session_ip_changed_alert(seo, "192.0.2.1", "192.0.2.2", "Firefox")
        deliver_mfa_enabled(seo)

        self.assertEqual(len(mail.outbox), 4)
        for message in mail.outbox:
            with self.subTest(subject=message.subject):
                self.assertNotIn("administrator", f"{message.subject}\n{message.body}".lower())
                self.assertIn("SEO console", f"{message.subject}\n{message.body}")

    def test_administrator_emails_are_unchanged(self) -> None:
        admin = _make_user("admin-mail@example.com", "Administrator")
        deliver_mfa_enrollment_code(admin, "ABCD-1234")
        deliver_admin_sign_in_alert(admin, "Firefox", "totp")

        subjects = [message.subject for message in mail.outbox]
        self.assertEqual(
            subjects,
            ["Your administrator two-factor setup code", "Administrator sign-in to AssetHive3D"],
        )


SETTINGS_BASE_ENV = {
    "DEBUG": "False", "DEPLOYMENT_PROFILE": "production",
    "SECRET_KEY": "startup-regression-test-key-not-used-in-production-123456789",
    "E2E_STRIPE_SIMULATE": "False", "PACKAGE_SCAN_HOST": "",
    "DJANGO_ADMIN_ENABLED": "False", "DJANGO_ADMIN_ALLOWED_IPS": "",
    "JWT_REFRESH_COOKIE_SECURE": "True", "FRONTEND_BASE_URL": "https://shop.example.test",
    "ALLOW_LOCALHOST_FRONTEND": "False",
    "EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend",
    "BREVO_API_KEY": "", "SENTRY_DSN": "",
    "BEHIND_TRUSTED_NGINX": "True",
    "ADMIN_CONSOLE_ALLOWED_IPS": "192.0.2.10/32",
}


def _load_settings(**overrides):
    env = os.environ.copy()
    env.update(SETTINGS_BASE_ENV)
    env.update(overrides)
    return subprocess.run(
        [sys.executable, "-c", "from config import settings as s; print(s.SEO_CONSOLE_ALLOWED_IPS)"],
        env=env, capture_output=True, text=True, timeout=60,
    )


class SeoIpSettingTests(SimpleTestCase):
    def test_production_boots_without_an_office_ip(self) -> None:
        result = _load_settings(SEO_CONSOLE_ALLOWED_IPS="")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_several_office_ips_are_read(self) -> None:
        result = _load_settings(SEO_CONSOLE_ALLOWED_IPS="203.0.113.10, 203.0.113.11")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("'203.0.113.10', '203.0.113.11'", result.stdout)

    def test_the_whole_internet_is_refused(self) -> None:
        result = _load_settings(SEO_CONSOLE_ALLOWED_IPS="0.0.0.0/0")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SEO_CONSOLE_ALLOWED_IPS must not allow the whole internet", result.stderr)

    def test_an_invalid_address_is_refused(self) -> None:
        result = _load_settings(SEO_CONSOLE_ALLOWED_IPS="not-an-ip")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SEO_CONSOLE_ALLOWED_IPS contains an invalid IP/CIDR", result.stderr)
