import logging
from datetime import timedelta
from unittest.mock import Mock, patch

from django.core import mail
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from django.urls import include, path
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import AdminNotification, Role, User
from accounts.throttles import ClientErrorRateThrottle
from mail_log.models import BackgroundJob
from monitoring import checks
from monitoring.alerts import send_due_alerts
from monitoring.capture import OVERFLOW_TITLE, capture, fingerprint, scrub
from monitoring.handler import DISALLOWED_HOST_TITLE
from monitoring.management.commands.run_monitor import run_cycle
from monitoring.models import ErrorGroup, ErrorReference, Incident
from monitoring.reference import REFERENCE_PATTERN, new_reference, normalize_reference

TRACKING = override_settings(
    ERROR_TRACKING_ENABLED=True,
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    OPS_REPORT_RECIPIENTS="team@assethive3d.com",
    FRONTEND_BASE_URL="https://assethive3d.com",
)


class ScrubAndFingerprintTests(SimpleTestCase):
    def test_scrub_removes_private_details(self):
        text = scrub(
            "user ada@example.com password=hunter2 Bearer abc.def sk_live_51Hxyz "
            "/reset-password/MQ/abc-123 jwt eyJfake.eyJfake.sig"
        )
        for secret in ("ada@example.com", "hunter2", "abc.def", "sk_live_51Hxyz", "abc-123", "eyJfake"):
            self.assertNotIn(secret, text)

    def test_scrub_caps_length(self):
        self.assertEqual(len(scrub("x" * 20000)), 8000)

    def test_numbers_and_ids_do_not_split_a_group(self):
        first = fingerprint("backend", "Order 15 failed for 3f2b8c1e-1d2a-4b5c-8d9e-0a1b2c3d4e5f")
        second = fingerprint("backend", "Order 99 failed for 7a6b5c4d-1d2a-4b5c-8d9e-0a1b2c3d4e5f")
        self.assertEqual(first, second)
        self.assertNotEqual(first, fingerprint("browser", "Order 15 failed for x"))
        self.assertNotEqual(first, fingerprint("backend", "Order 15 failed for x", "views.py:10"))


@TRACKING
class CaptureTests(TestCase):
    def test_new_error_waits_for_an_alert(self):
        capture("backend", "KeyError: 'price'", location="orders/views.py:12 in create")
        group = ErrorGroup.objects.get()
        self.assertEqual((group.count, group.pending_alert, group.source), (1, True, "backend"))

    def test_repeat_soon_after_an_alert_only_counts(self):
        capture("backend", "KeyError: 'price'")
        ErrorGroup.objects.update(pending_alert=False, alerted_at=timezone.now())
        capture("backend", "KeyError: 'price'")
        group = ErrorGroup.objects.get()
        self.assertEqual((group.count, group.pending_alert), (2, False))

    def test_still_happening_an_hour_later_alerts_again(self):
        capture("backend", "KeyError: 'price'")
        ErrorGroup.objects.update(pending_alert=False, alerted_at=timezone.now() - timedelta(hours=2))
        capture("backend", "KeyError: 'price'")
        self.assertTrue(ErrorGroup.objects.get().pending_alert)

    def test_fixed_error_that_comes_back_reopens(self):
        capture("backend", "KeyError: 'price'")
        ErrorGroup.objects.update(pending_alert=False, alerted_at=timezone.now(), resolved_at=timezone.now())
        capture("backend", "KeyError: 'price'")
        group = ErrorGroup.objects.get()
        self.assertIsNone(group.resolved_at)
        self.assertTrue(group.pending_alert)

    @patch("monitoring.capture.MAX_NEW_BROWSER_GROUPS", 2)
    def test_a_flood_of_new_browser_errors_is_counted_in_one_group(self):
        for word in ("alpha", "beta", "gamma", "delta", "epsilon"):
            capture("browser", f"Error: {word}", location="/cart")
        capture("browser", "Error: alpha")  # a known error still counts in its own group
        for word in ("one", "two", "three"):
            capture("backend", f"KeyError: '{word}'")  # only browser reports are open to anyone

        browser = ErrorGroup.objects.filter(source="browser")
        self.assertEqual(browser.count(), 3)
        self.assertEqual(browser.get(title=OVERFLOW_TITLE).count, 3)
        self.assertEqual(browser.get(title="Error: alpha").count, 2)
        self.assertEqual(ErrorGroup.objects.filter(source="backend").count(), 3)

    @override_settings(ERROR_TRACKING_ENABLED=False)
    def test_switch_off_records_nothing(self):
        capture("backend", "KeyError: 'price'")
        self.assertFalse(ErrorGroup.objects.exists())

    def test_never_raises(self):
        with patch("monitoring.capture._record", side_effect=RuntimeError("db down")):
            capture("backend", "KeyError: 'price'")


@TRACKING
class LoggingHandlerTests(TestCase):
    def test_logged_exception_is_grouped_at_our_code(self):
        for _ in range(2):
            try:
                {}["price"]
            except KeyError:
                logging.getLogger("orders.views").exception("checkout failed for ada@example.com")
        group = ErrorGroup.objects.get()
        self.assertEqual(group.count, 2)
        self.assertEqual(group.title, "KeyError: 'price'")
        self.assertIn("monitoring/tests.py", group.location)
        self.assertIn("Traceback", group.sample)
        self.assertNotIn("ada@example.com", group.sample)

    def test_warnings_and_the_trackers_own_logs_are_ignored(self):
        logging.getLogger("orders.views").warning("slow checkout")
        logging.getLogger("monitoring.alerts").error("alert failed")
        self.assertFalse(ErrorGroup.objects.exists())

    def test_background_job_that_gives_up_is_tracked_but_a_retry_is_not(self):
        logger = logging.getLogger("mail_log.management.commands.process_background_jobs")
        logger.warning("background_job_failed job_id=%s attempt=%s", 7, 1)
        logger.error("background_job_gave_up task=%s job_id=%s", "contact.send_submission", 7)
        self.assertEqual(ErrorGroup.objects.get().title, "background_job_gave_up task=contact.send_submission job_id=7")

    @override_settings(ALLOWED_HOSTS=["assethive3d.com"])
    def test_unknown_host_is_listed_in_one_row_but_never_emailed(self):
        for host in ("api.assethive3d.com", "evil.example", "api.assethive3d.com"):
            self.assertEqual(self.client.get("/api/v1/healthz/", HTTP_HOST=host).status_code, 400)

        group = ErrorGroup.objects.get()
        self.assertEqual((group.title, group.count), (DISALLOWED_HOST_TITLE, 3))
        self.assertIn("api.assethive3d.com", group.sample)  # the host name stays in the details
        self.assertFalse(group.pending_alert)
        self.assertEqual(send_due_alerts(), 0)
        self.assertEqual(mail.outbox, [])
        self.assertFalse(AdminNotification.objects.exists())

    def test_unknown_host_stays_quiet_when_it_comes_back_after_mark_fixed(self):
        logger = logging.getLogger("django.security.DisallowedHost")
        logger.error("Invalid HTTP_HOST header: 'a.example'.")
        ErrorGroup.objects.update(resolved_at=timezone.now())
        logger.error("Invalid HTTP_HOST header: 'b.example'.")
        group = ErrorGroup.objects.get()
        self.assertEqual((group.count, group.resolved_at, group.pending_alert), (2, None, False))

    def test_other_errors_still_alert_next_to_unknown_hosts(self):
        logging.getLogger("django.security.DisallowedHost").error("Invalid HTTP_HOST header: 'a.example'.")
        logging.getLogger("orders.views").error("checkout failed")
        self.assertEqual(send_due_alerts(), 1)
        self.assertIn("checkout failed", mail.outbox[0].body)
        self.assertNotIn("unknown host", mail.outbox[0].body)


@TRACKING
class AlertTests(TestCase):
    def test_one_email_lists_every_waiting_error_and_rings_the_bell(self):
        capture("backend", "KeyError: 'price'", location="orders/views.py:12 in create")
        capture("browser", "TypeError: x is undefined", location="/cart")

        self.assertEqual(send_due_alerts(), 2)

        self.assertEqual(len(mail.outbox), 1)
        email = mail.outbox[0]
        self.assertEqual(email.to, ["team@assethive3d.com"])
        self.assertIn("NEW: KeyError: 'price'", email.body)
        self.assertIn("https://assethive3d.com/console/errors", email.body)
        self.assertFalse(ErrorGroup.objects.filter(pending_alert=True).exists())
        self.assertEqual(AdminNotification.objects.filter(kind="site_error", resolved_at=None).count(), 2)
        self.assertEqual(send_due_alerts(), 0)

    def test_at_most_one_email_an_hour_and_waiting_errors_go_in_the_next(self):
        capture("backend", "KeyError: 'price'")
        self.assertEqual(send_due_alerts(), 1)
        capture("browser", "TypeError: x is undefined", location="/cart")
        self.assertEqual(send_due_alerts(), 0)  # within the hour
        self.assertTrue(ErrorGroup.objects.get(source="browser").pending_alert)

        ErrorGroup.objects.exclude(alerted_at=None).update(alerted_at=timezone.now() - timedelta(minutes=61))
        self.assertEqual(send_due_alerts(), 1)
        self.assertEqual(len(mail.outbox), 2)
        self.assertIn("NEW: TypeError: x is undefined", mail.outbox[1].body)

    @patch("monitoring.alerts.MAX_PER_EMAIL", 2)
    def test_new_error_is_not_crowded_out_by_recurring_ones(self):
        for name in ("old one", "old two"):
            capture("backend", f"KeyError: '{name}'")
        ErrorGroup.objects.update(alerted_at=timezone.now() - timedelta(hours=2), pending_alert=True)
        capture("backend", "KeyError: 'new'")
        self.assertEqual(send_due_alerts(), 2)
        self.assertIn("NEW: KeyError: 'new'", mail.outbox[0].body)

    def test_gap_counts_from_when_the_email_went_out(self):
        capture("backend", "KeyError: 'price'")
        started, sent = timezone.now(), timezone.now() + timedelta(minutes=2)
        with patch("monitoring.alerts.timezone.now", side_effect=[started, sent]):
            send_due_alerts()
        self.assertEqual(ErrorGroup.objects.get().alerted_at, sent)

    def test_email_carries_no_links_from_a_report(self):
        capture("browser", "Error: fix it at https://evil.example/login or www.evil.example now")
        send_due_alerts()
        body = mail.outbox[0].body
        self.assertNotIn("evil.example", body)
        self.assertIn("Error: fix it at [link] or [link] now", body)
        self.assertIn("https://assethive3d.com/console/errors", body)  # our own link stays

    def test_failed_email_keeps_errors_waiting(self):
        capture("backend", "KeyError: 'price'")
        with patch("monitoring.alerts.send_text_mail", side_effect=RuntimeError("provider down")):
            self.assertEqual(send_due_alerts(), 0)
        self.assertTrue(ErrorGroup.objects.get().pending_alert)

    @patch("monitoring.management.commands.run_monitor.close_old_connections")  # keep the test's DB
    def test_monitor_cycle_survives_a_failing_step(self, _close):
        with patch("monitoring.management.commands.run_monitor.send_due_alerts", side_effect=RuntimeError):
            self.assertEqual(run_cycle()["error_alerts"], False)


@TRACKING
class ClientErrorViewTests(APITestCase):
    url = "/api/v1/monitoring/client-errors/"

    def setUp(self):
        cache.clear()

    def test_browser_crash_is_recorded_without_the_query_string(self):
        response = self.client.post(self.url, {
            "message": "TypeError: x is undefined", "stack": "at Cart (index.js:1:2)",
            "url": "https://assethive3d.com/reset-password/a/b?token=secret",
        }, format="json")
        self.assertEqual(response.status_code, 204)
        group = ErrorGroup.objects.get()
        self.assertEqual(group.source, "browser")
        self.assertNotIn("secret", group.location + group.sample)

    def test_bad_and_oversized_reports_are_refused(self):
        self.assertEqual(self.client.post(self.url, {}, format="json").status_code, 400)
        big = self.client.post(self.url, {"message": "x", "stack": "y" * 20000}, format="json")
        self.assertEqual(big.status_code, 413)
        self.assertFalse(ErrorGroup.objects.exists())

    @patch.object(ClientErrorRateThrottle, "rate", "1/min", create=True)
    def test_reports_are_rate_limited(self):
        self.assertEqual(self.client.post(self.url, {"message": "a"}, format="json").status_code, 204)
        self.assertEqual(self.client.post(self.url, {"message": "b"}, format="json").status_code, 429)


@TRACKING
class AdminErrorViewTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email="errors-admin@example.com", password="TestPass123!",
            full_name="Admin", role=Role.objects.get(role_name="Administrator"))
        self.customer = User.objects.create_user(email="errors-customer@example.com", password="TestPass123!",
            full_name="Customer", role=Role.objects.get(role_name="Customer"))
        capture("backend", "KeyError: 'price'", details="Traceback ...")
        self.group = ErrorGroup.objects.get()
        self.detail = f"/api/v1/admin/monitoring/errors/{self.group.pk}/"

    def test_only_administrators(self):
        self.assertEqual(self.client.get("/api/v1/admin/monitoring/errors/").status_code, 401)
        self.client.force_authenticate(self.customer)
        self.assertEqual(self.client.get("/api/v1/admin/monitoring/errors/").status_code, 403)
        self.assertEqual(self.client.post(self.detail, {"action": "resolve"}, format="json").status_code, 403)

    def test_list_detail_resolve_and_reopen(self):
        self.client.force_authenticate(self.admin)
        send_due_alerts()
        listing = self.client.get("/api/v1/admin/monitoring/errors/")
        self.assertIn("no-store", listing["Cache-Control"])
        self.assertEqual([row["title"] for row in listing.data["results"]], ["KeyError: 'price'"])
        self.assertEqual(self.client.get(self.detail).data["sample"], "Traceback ...")

        self.assertEqual(self.client.post(self.detail, {"action": "resolve"}, format="json").status_code, 200)
        self.assertEqual(self.client.get("/api/v1/admin/monitoring/errors/").data["results"], [])
        self.assertEqual(len(self.client.get("/api/v1/admin/monitoring/errors/?status=fixed").data["results"]), 1)
        self.assertFalse(AdminNotification.objects.filter(kind="site_error", resolved_at=None).exists())

        self.assertEqual(self.client.post(self.detail, {"action": "reopen"}, format="json").status_code, 200)
        self.assertIsNone(ErrorGroup.objects.get().resolved_at)
        self.assertEqual(self.client.post(self.detail, {"action": "delete"}, format="json").status_code, 400)


LOCMEM = override_settings(CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache",
                                               "LOCATION": "monitoring-tests"}})


@TRACKING
@LOCMEM
class HealthCheckTests(TestCase):
    def setUp(self):
        cache.clear()
        checks._database_down_since = None

    def test_healthy_site_has_no_problems(self):
        self.assertEqual(checks.run_checks(), {"database": None, "cache": None, "jobs": None})

    def test_jobs_waiting_too_long_are_a_problem(self):
        BackgroundJob.objects.create(task_name="contact.send_submission",
                                     available_at=timezone.now() - timedelta(minutes=20))
        BackgroundJob.objects.create(task_name="contact.send_submission")  # just queued: fine
        self.assertEqual(checks.run_checks()["jobs"], "1 email(s) or job(s) waiting more than 15 minutes")

    def test_a_crashing_check_is_reported_not_raised(self):
        with patch.dict(checks.CHECKS, {"cache": Mock(side_effect=ConnectionError)}):
            self.assertEqual(checks.run_checks()["cache"], "Cache failed (ConnectionError)")

    def test_problem_opens_once_then_resolves(self):
        checks.update_incidents({"database": None, "jobs": "3 waiting"})
        checks.update_incidents({"database": None, "jobs": "4 waiting"})
        incident = Incident.objects.get()
        self.assertIsNone(incident.ended_at)
        self.assertEqual([m.subject for m in mail.outbox], ["AssetHive3D: Problem: Emails and background jobs"])
        self.assertTrue(AdminNotification.objects.filter(kind="incident", resolved_at=None).exists())

        checks.update_incidents({"database": None, "jobs": None})
        self.assertIsNotNone(Incident.objects.get().ended_at)
        self.assertEqual(mail.outbox[-1].subject, "AssetHive3D: Resolved: Emails and background jobs")
        self.assertFalse(AdminNotification.objects.filter(kind="incident", resolved_at=None).exists())

    def test_database_outage_is_emailed_at_once_and_saved_when_it_returns(self):
        checks.update_incidents({"database": "down", "jobs": "anything"})
        checks.update_incidents({"database": "down", "jobs": "anything"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertFalse(Incident.objects.exists())

        checks.update_incidents({"database": None, "jobs": None})
        incident = Incident.objects.get()
        self.assertEqual((incident.kind, incident.ended_at is not None), ("database", True))
        self.assertEqual(mail.outbox[-1].subject, "AssetHive3D: Resolved: Database")


@TRACKING
@LOCMEM
class HeartbeatAndUptimeTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_first_and_regular_heartbeats_record_nothing(self):
        checks.record_heartbeat()
        cache.set(checks.HEARTBEAT_KEY, timezone.now() - timedelta(minutes=2), timeout=None)
        checks.record_heartbeat()
        self.assertFalse(Incident.objects.exists())

    def test_long_gap_means_the_backend_was_down(self):
        cache.set(checks.HEARTBEAT_KEY, timezone.now() - timedelta(minutes=30), timeout=None)
        checks.record_heartbeat()
        incident = Incident.objects.get()
        self.assertEqual(incident.kind, "backend")
        self.assertEqual(mail.outbox[0].subject, "AssetHive3D: The backend was down")

    def test_gap_caused_by_a_database_outage_is_not_reported_twice(self):
        cache.set(checks.HEARTBEAT_KEY, timezone.now() - timedelta(minutes=30), timeout=None)
        Incident.objects.create(kind="database", started_at=timezone.now() - timedelta(minutes=29),
                                ended_at=timezone.now())
        checks.record_heartbeat()
        self.assertEqual(Incident.objects.count(), 1)

    def test_uptime_counts_overlapping_downtime_once_and_ignores_other_checks(self):
        now = timezone.now()
        self.assertEqual(checks.uptime_percent(1), 100.0)
        Incident.objects.create(kind="backend", started_at=now - timedelta(hours=3), ended_at=now - timedelta(hours=2))
        Incident.objects.create(kind="database", started_at=now - timedelta(hours=2, minutes=30),
                                ended_at=now - timedelta(hours=1, minutes=48))
        Incident.objects.create(kind="jobs", started_at=now - timedelta(hours=10), ended_at=now)
        # 3h ago to 1h48m ago = 72 minutes down out of 1440.
        self.assertAlmostEqual(checks.uptime_percent(1), 95.0, places=1)


@TRACKING
@LOCMEM
class StatusViewTests(APITestCase):
    url = "/api/v1/admin/monitoring/status/"

    def test_only_administrators(self):
        self.assertEqual(self.client.get(self.url).status_code, 401)
        customer = User.objects.create_user(email="status-customer@example.com", password="TestPass123!",
            full_name="Customer", role=Role.objects.get(role_name="Customer"))
        self.client.force_authenticate(customer)
        self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_live_checks_uptime_and_incidents(self):
        admin = User.objects.create_user(email="status-admin@example.com", password="TestPass123!",
            full_name="Admin", role=Role.objects.get(role_name="Administrator"))
        Incident.objects.create(kind="jobs", started_at=timezone.now(), detail="3 waiting")
        self.client.force_authenticate(admin)

        data = self.client.get(self.url).data

        self.assertEqual([row["problem"] for row in data["checks"]], [None, None, None])
        self.assertEqual(data["uptime"], {"day": 100.0, "week": 100.0, "month": 100.0})
        self.assertEqual(data["incidents"][0]["label"], "Emails and background jobs")


def _api_crash(request):
    raise KeyError("price")


def _api_json_500(request):
    from django.http import JsonResponse
    try:
        {}["price"]
    except KeyError:
        logging.getLogger("orders.views").exception("storage failed")
    return JsonResponse({"detail": "Storage failed.", "code": "storage"}, status=503)


def _api_quiet_503(request):
    from django.http import JsonResponse
    return JsonResponse({"detail": "Down for maintenance."}, status=503)


def _page_crash(request):
    raise KeyError("price")


urlpatterns = [
    path("api/test-crash/", _api_crash),
    path("api/test-json-500/", _api_json_500),
    path("api/test-quiet-503/", _api_quiet_503),
    path("page-crash/", _page_crash),
    path("api/v1/", include("config.api_urls")),
]


class ReferenceFormatTests(SimpleTestCase):
    def test_new_codes_match_the_pattern_and_differ(self):
        codes = {new_reference() for _ in range(50)}
        self.assertTrue(all(REFERENCE_PATTERN.match(code) for code in codes))
        self.assertGreater(len(codes), 45)

    def test_what_an_admin_types_is_normalized(self):
        for typed in ("E-7K3Q9A", "e-7k3q9a", " e7k3q9a ", "7k3q9a", "E - 7K3Q9A"):
            self.assertEqual(normalize_reference(typed), "E-7K3Q9A")
        self.assertEqual(normalize_reference("   "), "")


@TRACKING
class ErrorReferenceTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_user(email="ref-admin@example.com", password="TestPass123!",
            full_name="Admin", role=Role.objects.get(role_name="Administrator"))

    def test_capture_files_the_reference_with_its_group(self):
        self.assertTrue(capture("backend", "KeyError: 'price'", reference="E-AAAAAA"))
        capture("backend", "KeyError: 'price'", reference="E-BBBBBB")
        group = ErrorGroup.objects.get()
        self.assertEqual(sorted(group.references.values_list("reference", flat=True)), ["E-AAAAAA", "E-BBBBBB"])

    @override_settings(ERROR_TRACKING_ENABLED=False)
    def test_capture_says_when_nothing_was_filed(self):
        self.assertFalse(capture("backend", "x", reference="E-AAAAAA"))
        self.assertFalse(ErrorReference.objects.exists())

    def test_browser_report_keeps_a_valid_code_and_drops_a_bad_one(self):
        url = "/api/v1/monitoring/client-errors/"
        self.assertEqual(self.client.post(url, {"message": "TypeError: a", "reference": "E-CCCCCC"},
                                          format="json").status_code, 204)
        self.assertEqual(self.client.post(url, {"message": "TypeError: b", "reference": "<script>"},
                                          format="json").status_code, 204)
        self.assertEqual(ErrorGroup.objects.count(), 2)
        self.assertEqual(list(ErrorReference.objects.values_list("reference", flat=True)), ["E-CCCCCC"])

    def test_admin_finds_errors_by_reference_open_or_fixed(self):
        capture("backend", "KeyError: 'price'", reference="E-DDDDDD")
        capture("backend", "Other error", reference="E-EEEEEE")
        ErrorGroup.objects.filter(title="KeyError: 'price'").update(resolved_at=timezone.now())
        self.client.force_authenticate(self.admin)
        found = self.client.get("/api/v1/admin/monitoring/errors/", {"reference": " e-dddddd "})
        self.assertEqual([row["title"] for row in found.data["results"]], ["KeyError: 'price'"])
        none = self.client.get("/api/v1/admin/monitoring/errors/", {"reference": "E-ZZZZZZ"})
        self.assertEqual(none.data["results"], [])

    def test_customers_cannot_search_references(self):
        self.assertEqual(self.client.get("/api/v1/admin/monitoring/errors/", {"reference": "E-DDDDDD"}).status_code,
                         401)


@TRACKING
@override_settings(ROOT_URLCONF="monitoring.tests")
class ErrorReferenceMiddlewareTests(TestCase):
    def setUp(self):
        self.client.raise_request_exception = False

    def test_api_crash_answers_json_with_the_filed_reference(self):
        response = self.client.get("/api/test-crash/")
        self.assertEqual(response.status_code, 500)
        body = response.json()
        self.assertEqual(body["code"], "server_error")
        self.assertRegex(body["reference"], REFERENCE_PATTERN)
        self.assertEqual(response["X-Error-Reference"], body["reference"])
        group = ErrorReference.objects.get(reference=body["reference"]).group
        self.assertEqual(group.title, "KeyError: 'price'")

    def test_json_failure_keeps_its_message_and_gains_the_reference(self):
        body = self.client.get("/api/test-json-500/").json()
        self.assertEqual((body["detail"], body["code"]), ("Storage failed.", "storage"))
        self.assertTrue(ErrorReference.objects.filter(reference=body["reference"]).exists())

    def test_failure_without_a_filed_error_shows_no_reference(self):
        response = self.client.get("/api/test-quiet-503/")
        self.assertNotIn("reference", response.json())
        self.assertFalse(response.has_header("X-Error-Reference"))

    def test_each_request_gets_its_own_code(self):
        first = self.client.get("/api/test-crash/").json()["reference"]
        second = self.client.get("/api/test-crash/").json()["reference"]
        self.assertNotEqual(first, second)

    def test_pages_outside_the_api_are_left_alone(self):
        response = self.client.get("/page-crash/")
        self.assertEqual(response.status_code, 500)
        self.assertFalse(response.has_header("X-Error-Reference"))

    def test_errors_logged_outside_a_request_have_no_reference(self):
        logging.getLogger("orders.views").error("nightly job failed")
        self.assertTrue(ErrorGroup.objects.exists())
        self.assertFalse(ErrorReference.objects.exists())