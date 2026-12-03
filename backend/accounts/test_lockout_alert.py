"""A login lockout starting is logged once at ERROR, so the error tracker alerts the team."""

from django.core.cache import cache
from django.test import TestCase, override_settings

from accounts import login_guard
from monitoring.models import ErrorGroup

LOGGER = "accounts.security"


@override_settings(LOGIN_LOCKOUT_MAX_FAILURES=3, LOGIN_LOCKOUT_ACCOUNT_MAX_FAILURES=6)
class LockoutAlertTests(TestCase):
    def setUp(self) -> None:
        cache.clear()

    def _errors(self, logs) -> list[str]:
        return [record.getMessage() for record in logs.records if record.levelname == "ERROR"]

    def test_failures_below_the_limit_raise_no_alert(self) -> None:
        with self.assertNoLogs(LOGGER, level="ERROR"):
            for _ in range(2):
                login_guard.record_failure("owner@example.com", "203.0.113.7")

    def test_lock_for_one_email_and_ip_is_logged_once(self) -> None:
        with self.assertLogs(LOGGER, level="ERROR") as logs:
            for _ in range(3):
                login_guard.record_failure("owner@example.com", "203.0.113.7")

        self.assertEqual(self._errors(logs), ["login_lockout_started kind=email_and_ip"])

    def test_more_attempts_while_locked_do_not_alert_again(self) -> None:
        for _ in range(3):
            login_guard.record_failure("owner@example.com", "203.0.113.7")

        with self.assertNoLogs(LOGGER, level="ERROR"):
            for _ in range(2):
                login_guard.record_failure("owner@example.com", "203.0.113.7")

    def test_spread_out_guessing_logs_the_account_wide_lock(self) -> None:
        with self.assertLogs(LOGGER, level="ERROR") as logs:
            for index in range(6):
                login_guard.record_failure("victim@example.com", f"203.0.113.{index}")

        self.assertEqual(self._errors(logs), ["login_lockout_started kind=account_wide"])

    def test_alert_names_no_email_or_ip(self) -> None:
        with self.assertLogs(LOGGER, level="ERROR") as logs:
            for _ in range(3):
                login_guard.record_failure("owner@example.com", "203.0.113.7")

        for message in self._errors(logs):
            self.assertNotIn("owner", message)
            self.assertNotIn("203.0.113", message)

    @override_settings(ERROR_TRACKING_ENABLED=True)  # off in tests by default (settings.py)
    def test_lockouts_reach_the_error_tracker_as_one_group(self) -> None:
        for email in ("first@example.com", "second@example.com"):
            for _ in range(3):
                login_guard.record_failure(email, "203.0.113.7")

        groups = ErrorGroup.objects.filter(title="login_lockout_started kind=email_and_ip")
        self.assertEqual(groups.count(), 1)
        group = groups.get()
        self.assertEqual(group.count, 2)
        self.assertTrue(group.pending_alert)
