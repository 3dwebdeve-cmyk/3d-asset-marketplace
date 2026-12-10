"""The daily prune removes old sign-in records, old devices and never-verified sign-ups."""

from datetime import timedelta
from decimal import Decimal
from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from django.utils import timezone

from accounts.models import KnownDevice, LegalAcceptance, Role, User, UserProfile, UserSession
from cart.models import Cart
from monitoring.models import ErrorGroup, ErrorReference
from orders.models import Order


def _days_ago(days: int):
    return timezone.now() - timedelta(days=days)


def _prune(*args: str) -> str:
    out = StringIO()
    call_command("prune_expired_records", *args, stdout=out)
    return out.getvalue()


class _Base(TestCase):
    def setUp(self) -> None:
        self.role = Role.objects.get(role_name="Customer")
        self.counter = 0

    def _user(self, *, verified: bool = True, age_days: int = 0, **fields) -> User:
        self.counter += 1
        user = User.objects.create_user(
            email=f"person{self.counter}@example.com",
            full_name=f"Person {self.counter}",
            password="StrongPass123!",
            role=self.role,
            email_verified=verified,
        )
        UserProfile.objects.get_or_create(user=user)
        # Set afterwards: create_user takes no last_login, google_id or is_staff.
        User.objects.filter(pk=user.pk).update(created_at=_days_ago(age_days), **fields)
        return user

    def _session(self, user: User, *, last_used_days: int, revoked_days: int | None = None):
        session = UserSession.objects.create(
            user=user, device_hash="a" * 64, user_agent="Firefox", ip_address="203.0.113.7"
        )
        UserSession.objects.filter(pk=session.pk).update(
            last_used_at=_days_ago(last_used_days),
            revoked_at=None if revoked_days is None else _days_ago(revoked_days),
        )
        return session


class OldSignInRecordTests(_Base):
    def test_sessions_long_ended_or_unused_are_removed(self) -> None:
        user = self._user()
        signed_out_long_ago = self._session(user, last_used_days=100, revoked_days=95)
        unused_long_ago = self._session(user, last_used_days=91)
        signed_out_recently = self._session(user, last_used_days=40, revoked_days=40)
        in_use = self._session(user, last_used_days=0)

        _prune("--execute")

        remaining = set(UserSession.objects.values_list("pk", flat=True))
        self.assertNotIn(signed_out_long_ago.pk, remaining)
        self.assertNotIn(unused_long_ago.pk, remaining)
        self.assertIn(signed_out_recently.pk, remaining)
        self.assertIn(in_use.pk, remaining)

    def test_devices_not_seen_for_a_year_are_removed(self) -> None:
        user = self._user()
        old = KnownDevice.objects.create(user=user, device_hash="b" * 64, user_agent="Old phone")
        recent = KnownDevice.objects.create(user=user, device_hash="c" * 64, user_agent="Laptop")
        KnownDevice.objects.filter(pk=old.pk).update(last_seen_at=_days_ago(366))
        KnownDevice.objects.filter(pk=recent.pk).update(last_seen_at=_days_ago(10))

        _prune("--execute")

        self.assertEqual(list(KnownDevice.objects.values_list("pk", flat=True)), [recent.pk])

    def test_session_retention_must_outlast_a_sign_in(self) -> None:
        with self.assertRaises(CommandError):
            _prune("--session-days", "20")


class NeverVerifiedAccountTests(_Base):
    def test_old_never_verified_sign_up_is_removed_with_its_rows(self) -> None:
        user = self._user(verified=False, age_days=31)
        LegalAcceptance.objects.create(user=user, document_key="terms", version="v1")
        Cart.objects.create(user=user)
        self._session(user, last_used_days=1)

        output = _prune("--execute")

        self.assertIn("never_verified_accounts=1", output)
        self.assertFalse(User.objects.filter(pk=user.pk).exists())
        self.assertFalse(UserProfile.objects.filter(user_id=user.pk).exists())
        self.assertFalse(LegalAcceptance.objects.filter(user_id=user.pk).exists())
        self.assertFalse(Cart.objects.filter(user_id=user.pk).exists())
        self.assertFalse(UserSession.objects.filter(user_id=user.pk).exists())

    def test_these_accounts_are_kept(self) -> None:
        kept = {
            "still has time to verify": self._user(verified=False, age_days=10),
            "verified": self._user(verified=True, age_days=400),
            "signed in once": self._user(verified=False, age_days=60, last_login=_days_ago(59)),
            "google sign-in": self._user(verified=False, age_days=60, google_id="google-sub-1"),
            "staff": self._user(verified=False, age_days=60, is_staff=True),
        }
        with_order = self._user(verified=False, age_days=60)
        Order.objects.create(
            user=with_order, customer_email=with_order.email, invoice_number="INV-PRUNE-1",
            total_amount=Decimal("20.00"), currency="USD",
        )
        kept["has an order"] = with_order
        # An anonymised former customer: unverified, but its orders must stay for tax law.
        former = self._user(verified=False, age_days=400)
        User.objects.filter(pk=former.pk).update(deleted_at=_days_ago(300), is_active=False)
        kept["former customer"] = former

        _prune("--execute")

        for reason, user in kept.items():
            with self.subTest(reason=reason):
                self.assertTrue(User.objects.filter(pk=user.pk).exists())

    def test_dry_run_only_counts(self) -> None:
        user = self._user(verified=False, age_days=31)
        old_session = self._session(self._user(), last_used_days=100)

        output = _prune()

        self.assertIn("never_verified_accounts=1", output)
        self.assertIn("old_sign_in_sessions=1", output)
        self.assertIn("execute=False", output)
        self.assertTrue(User.objects.filter(pk=user.pk).exists())
        self.assertTrue(UserSession.objects.filter(pk=old_session.pk).exists())

class ErrorReferenceRetentionTests(TestCase):
    def test_codes_shown_to_visitors_go_after_30_days_and_the_error_stays(self) -> None:
        group = ErrorGroup.objects.create(fingerprint="f" * 64, source="backend", title="KeyError")
        old = ErrorReference.objects.create(group=group, reference="E-AAAAAA", created_at=_days_ago(31))
        recent = ErrorReference.objects.create(group=group, reference="E-BBBBBB", created_at=_days_ago(29))

        _prune("--execute")

        self.assertEqual(list(ErrorReference.objects.values_list("pk", flat=True)), [recent.pk])
        self.assertFalse(ErrorReference.objects.filter(pk=old.pk).exists())
        self.assertTrue(ErrorGroup.objects.filter(pk=group.pk).exists())
