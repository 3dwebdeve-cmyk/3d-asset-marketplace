"""Production refuses to start unless the refresh cookie is SameSite=Lax or Strict.

SameSite is what keeps other sites from sending the refresh cookie to the cookie-only refresh
and logout endpoints (CSRF). Settings guards run at import time, so each case imports the real
settings in a fresh interpreter.
"""

from django.test import SimpleTestCase

from config.test_admin_ip_lock_optout import _load_settings

MESSAGE = "Refresh cookies must be SameSite=Lax or Strict on staging and production."


class RefreshCookieSameSiteGuardTests(SimpleTestCase):
    def _load(self, **overrides):
        return _load_settings(ADMIN_CONSOLE_IP_LOCK_OFF="true", **overrides)

    def test_production_starts_with_lax_or_strict(self):
        for value in ("Lax", "Strict", "lax"):
            with self.subTest(value=value):
                result = self._load(JWT_REFRESH_COOKIE_SAMESITE=value)
                self.assertEqual(result.returncode, 0, result.stderr)

    def test_production_refuses_none(self):
        for value in ("None", "none"):
            with self.subTest(value=value):
                result = self._load(JWT_REFRESH_COOKIE_SAMESITE=value)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(MESSAGE, result.stderr)

    def test_staging_refuses_none_too(self):
        result = self._load(DEPLOYMENT_PROFILE="staging", JWT_REFRESH_COOKIE_SAMESITE="None")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(MESSAGE, result.stderr)

    def test_development_may_still_choose_none(self):
        result = self._load(DEPLOYMENT_PROFILE="development", JWT_REFRESH_COOKIE_SAMESITE="None")
        self.assertEqual(result.returncode, 0, result.stderr)
