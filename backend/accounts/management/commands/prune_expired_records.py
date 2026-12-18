"""Bound retention for expired credentials and sensitive operational rows."""

from datetime import timedelta

from django.conf import settings
from django.contrib.sessions.models import Session
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken

from accounts.models import ActivityLog, KnownDevice, LegalAcceptance, User, UserSession
from cart.models import Cart
from mail_log.models import OutboundEmailLog
from monitoring.models import ErrorGroup, ErrorReference, Incident
from orders.models import Order
from payments.models import IdempotencyRecord
from reviews.models import Review, ReviewReply
from wishlist.models import WishlistItem


# The database cache table (CACHES["default"]["LOCATION"] in settings). Spelled out in the SQL
# below so no query text is ever assembled from a variable.
CACHE_TABLE = "marketplace_cache"


def _uses_database_cache_table() -> bool:
    cache = settings.CACHES.get("default", {})
    return (
        cache.get("BACKEND") == "django.core.cache.backends.db.DatabaseCache"
        and cache.get("LOCATION") == CACHE_TABLE
    )


class _ExpiredCacheRows:
    """Expired rows of the database cache. Django only removes them once the table is full,
    and until then it counts the whole table on every cache write (each rate-limited request)."""

    def __init__(self, now):
        self.now = now

    def count(self) -> int:
        with connection.cursor() as cursor:
            cursor.execute("SELECT COUNT(*) FROM marketplace_cache WHERE expires < %s", [self.now])
            return cursor.fetchone()[0]

    def delete(self) -> None:
        with connection.cursor() as cursor:
            cursor.execute("DELETE FROM marketplace_cache WHERE expires < %s", [self.now])


def never_verified_accounts(cutoff):
    """Sign-ups that never confirmed their email by ``cutoff``, and never used the shop.

    Left out: anonymised former customers (``deleted_at``, their orders stay for tax law),
    staff and administrators, Google sign-ins, anyone who ever signed in, and anyone with an
    order, review, reply or API key.
    """
    return (
        User.objects.filter(
            email_verified=False,
            created_at__lt=cutoff,
            deleted_at__isnull=True,
            last_login__isnull=True,
            is_staff=False,
            is_superuser=False,
        )
        .filter(Q(google_id__isnull=True) | Q(google_id=""))
        .exclude(role__role_name__in=("Administrator", "SEO Editor"))
        .exclude(Exists(Order.objects.filter(user=OuterRef("pk"))))
        .exclude(Exists(Review.objects.filter(user=OuterRef("pk"))))
        .exclude(Exists(ReviewReply.objects.filter(user=OuterRef("pk"))))
        .exclude(catalog_api_keys__isnull=False)
    )


class _NeverVerifiedAccounts:
    """Delete never-verified sign-ups with the rows that would block or outlive them."""

    def __init__(self, cutoff):
        self.cutoff = cutoff

    def count(self) -> int:
        return never_verified_accounts(self.cutoff).count()

    def delete(self) -> None:
        ids = list(never_verified_accounts(self.cutoff).values_list("pk", flat=True))
        if not ids:
            return
        # Cart and wishlist protect the user row; consent records of an account that never
        # started have nothing left to prove. The rest (profile, sign-ins) goes with the user.
        Cart.objects.filter(user_id__in=ids).delete()
        WishlistItem.objects.filter(user_id__in=ids).delete()
        LegalAcceptance.objects.filter(user_id__in=ids).delete()
        User.objects.filter(pk__in=ids).delete()


class Command(BaseCommand):
    help = (
        "Dry-run or delete expired session/token/idempotency/cache rows, aged operational logs, "
        "old sign-in records (IP address and browser) and never-verified sign-ups."
    )

    def add_arguments(self, parser):
        parser.add_argument("--execute", action="store_true")
        parser.add_argument("--activity-days", type=int, default=365)
        parser.add_argument("--mail-log-days", type=int, default=90)
        # A sign-in session lasts 30 days at most, so 90 days only reaches ended ones.
        parser.add_argument("--session-days", type=int, default=90)
        parser.add_argument("--device-days", type=int, default=365)
        parser.add_argument("--unverified-days", type=int, default=30)

    def handle(self, *args, **options):
        activity_days = options["activity_days"]
        mail_days = options["mail_log_days"]
        session_days = options["session_days"]
        device_days = options["device_days"]
        unverified_days = options["unverified_days"]
        if min(activity_days, mail_days, session_days, device_days, unverified_days) < 1:
            raise CommandError("Retention days must be positive.")
        if session_days < 31:
            raise CommandError("--session-days must be longer than a sign-in (30 days).")
        now = timezone.now()
        session_cutoff = now - timedelta(days=session_days)
        targets = {
            "expired_sessions": Session.objects.filter(expire_date__lt=now),
            "expired_refresh_tokens": OutstandingToken.objects.filter(expires_at__lt=now),
            "expired_idempotency": IdempotencyRecord.objects.filter(expires_at__lt=now),
            "aged_activity_logs": ActivityLog.objects.filter(created_at__lt=now - timedelta(days=activity_days)),
            "aged_mail_logs": OutboundEmailLog.objects.filter(created_at__lt=now - timedelta(days=mail_days)),
            "old_fixed_errors": ErrorGroup.objects.filter(resolved_at__lt=now - timedelta(days=90)),
            # The codes visitors were shown for an error: kept 30 days for support questions.
            "old_error_references": ErrorReference.objects.filter(created_at__lt=now - timedelta(days=30)),
            "old_incidents": Incident.objects.filter(ended_at__lt=now - timedelta(days=365)),
            # Each sign-in keeps the IP address and browser; drop sessions long ended or unused.
            "old_sign_in_sessions": UserSession.objects.filter(
                Q(revoked_at__lt=session_cutoff) | Q(last_used_at__lt=session_cutoff)
            ),
            "old_known_devices": KnownDevice.objects.filter(
                last_seen_at__lt=now - timedelta(days=device_days)
            ),
            "never_verified_accounts": _NeverVerifiedAccounts(now - timedelta(days=unverified_days)),
        }
        if _uses_database_cache_table():
            targets["expired_cache_entries"] = _ExpiredCacheRows(now)
        counts = {name: rows.count() for name, rows in targets.items()}
        self.stdout.write(" ".join(f"{name}={count}" for name, count in counts.items()))
        self.stdout.write(f"execute={options['execute']}")
        if options["execute"]:
            with transaction.atomic():
                for rows in targets.values():
                    rows.delete()
