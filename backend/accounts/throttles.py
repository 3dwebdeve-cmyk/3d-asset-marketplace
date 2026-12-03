import hashlib

from config.admin_lock import request_client_ip
from rest_framework.permissions import SAFE_METHODS
from rest_framework.throttling import SimpleRateThrottle, UserRateThrottle


class IPRateThrottle(SimpleRateThrottle):
    """Key by client IP for every caller.

    Unlike ``AnonRateThrottle``, authenticated requests are not exempt, so an
    attacker cannot skip auth limits by sending their own valid Bearer token.

    The IP is the same edge-verified one the account lockout uses (``request_client_ip``),
    not DRF's default, which trusts ``X-Forwarded-For``: a client could forge that header
    to get a fresh bucket on every request.
    """

    def get_ident(self, request):
        return request_client_ip(request)

    def get_cache_key(self, request, view):
        return self.cache_format % {
            "scope": self.scope,
            "ident": self.get_ident(request),
        }


class SignedInUserRateThrottle(UserRateThrottle):
    """The global ``user`` limit, for signed-in callers only.

    Anonymous callers already meet the stricter ``anon`` limit, keyed by the same IP, so
    counting them here too only doubled the cache reads and writes on every request.
    """

    def get_cache_key(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return None
        return super().get_cache_key(request, view)


def hash_email(value) -> str | None:
    email = str(value or "").strip().lower()
    if not email:
        return None
    return hashlib.sha256(email.encode("utf-8")).hexdigest()


class EmailScopedRateThrottle(SimpleRateThrottle):
    """Key by the submitted ``email`` so one inbox cannot be flooded from many IPs."""

    def get_cache_key(self, request, view):
        data = getattr(request, "data", None)
        email = data.get("email") if hasattr(data, "get") else None
        ident = hash_email(email)
        if ident is None:
            return None
        return self.cache_format % {"scope": self.scope, "ident": ident}


class LoginRateThrottle(IPRateThrottle):
    scope = "auth_login"


class RegisterRateThrottle(IPRateThrottle):
    scope = "auth_register"


class LegalAcceptRateThrottle(UserRateThrottle):
    scope = "legal_accept"


class PasswordResetRateThrottle(IPRateThrottle):
    scope = "auth_password_reset"


class PasswordResetEmailRateThrottle(EmailScopedRateThrottle):
    scope = "auth_password_reset_email"


class PasswordResetConfirmRateThrottle(IPRateThrottle):
    scope = "auth_password_reset_confirm"


class ChangePasswordRateThrottle(UserRateThrottle):
    scope = "auth_change_password"


class AdminStepUpRateThrottle(UserRateThrottle):
    """Codes entered before dangerous console actions. Wrong codes also count toward the
    sign-in lockout (accounts.login_guard), which is what stops guessing."""

    scope = "auth_admin_step_up"


class EmailVerificationResendRateThrottle(IPRateThrottle):
    scope = "auth_email_verification_resend"


class EmailVerificationResendEmailRateThrottle(EmailScopedRateThrottle):
    scope = "auth_email_verification_resend_email"


class EmailVerificationConfirmRateThrottle(IPRateThrottle):
    scope = "auth_email_verification_confirm"


class TokenRefreshRateThrottle(IPRateThrottle):
    scope = "auth_token_refresh"


class AvatarUploadRateThrottle(UserRateThrottle):
    scope = "avatar_upload"


class AccountDeletionRequestRateThrottle(UserRateThrottle):
    """Each request emails a link; keep one account from flooding its own inbox."""

    scope = "account_deletion_request"


class AccountDeletionConfirmRateThrottle(IPRateThrottle):
    scope = "account_deletion_confirm"


class AccountDataExportRateThrottle(UserRateThrottle):
    """The export reads every table that holds the buyer's data."""

    scope = "account_data_export"


class AdminCategoryWriteRateThrottle(UserRateThrottle):
    scope = "admin_category_write"


class AdminProductWriteRateThrottle(UserRateThrottle):
    """Admin product changes. Page loads on the same views count separately.

    The products list and detail views also answer GET, and the console loads them many times
    while an admin browses (every QA tab and count). On one shared counter those loads used up
    the allowance, so a save after quick browsing was refused with 429. Reads (GET, HEAD,
    OPTIONS) now use ``admin_product_read`` and changes keep ``admin_product_write``; neither
    limit went up.
    """

    scope = "admin_product_write"
    read_scope = "admin_product_read"

    def allow_request(self, request, view) -> bool:
        if request.method in SAFE_METHODS:
            # DRF builds a fresh throttle for every request, so switching here is safe.
            self.scope = self.read_scope
            self.rate = self.get_rate()
            self.num_requests, self.duration = self.parse_rate(self.rate)
        return super().allow_request(request, view)


class AdminPricingReadRateThrottle(UserRateThrottle):
    """Pricing page list and preview: read-only, called often while filtering and typing."""

    scope = "admin_pricing_read"


class AdminUploadRateThrottle(UserRateThrottle):
    """Bound costly image/package uploads separately from small admin writes."""

    scope = "admin_upload"


class AdminPluginWriteRateThrottle(UserRateThrottle):
    scope = "admin_plugin_write"


class AdminOrderWriteRateThrottle(UserRateThrottle):
    scope = "admin_order_write"


class WishlistWriteRateThrottle(UserRateThrottle):
    scope = "wishlist_write"


class CartWriteRateThrottle(UserRateThrottle):
    scope = "cart_write"


class ReviewWriteRateThrottle(UserRateThrottle):
    scope = "review_write"


class AdminReviewWriteRateThrottle(UserRateThrottle):
    scope = "admin_review_write"


class DownloadRateThrottle(UserRateThrottle):
    scope = "download"


class AcceptedOnlyThrottleMixin:
    """Check the limit on every request, but count only requests the view accepted.

    The view calls ``record()`` once it has taken the request, so a visitor fixing a
    validation error (bad email, file too large) does not use up their tries.
    """

    def allow_request(self, request, view) -> bool:
        self.key = None
        if self.rate is None:
            return True
        self.key = self.get_cache_key(request, view)
        if self.key is None:
            return True
        self.history = self.cache.get(self.key, [])
        self.now = self.timer()
        while self.history and self.history[-1] <= self.now - self.duration:
            self.history.pop()
        if len(self.history) >= self.num_requests:
            return self.throttle_failure()
        return True

    def record(self) -> None:
        if getattr(self, "key", None) is None:
            return
        self.history.insert(0, self.now)
        self.cache.set(self.key, self.history, self.duration)


class ContactFormRateThrottle(AcceptedOnlyThrottleMixin, IPRateThrottle):
    """Sent enquiries per network address. Generous: offices and mobile networks share one."""

    scope = "contact_form"


class ContactFormEmailRateThrottle(AcceptedOnlyThrottleMixin, EmailScopedRateThrottle):
    """Sent enquiries per email address typed in the form."""

    scope = "contact_form_email"


class CategoryClickRateThrottle(IPRateThrottle):
    scope = "category_click"


class FunnelEventRateThrottle(IPRateThrottle):
    """Anonymous product-view counts; caps how far one client can inflate them."""

    scope = "funnel_event"


class CatalogSearchRateThrottle(IPRateThrottle):
    scope = "catalog_search"


class LicenseVerifyRateThrottle(IPRateThrottle):
    """Public license lookups; limits brute-force guessing of license codes."""

    scope = "license_verify"


class ClientErrorRateThrottle(IPRateThrottle):
    """Browser crash reports (monitoring) are open to anyone: keep them from flooding the table."""

    scope = "client_error"


class CspReportRateThrottle(IPRateThrottle):
    """Keep anonymous CSP reports from becoming a log-amplification vector."""

    scope = "csp_report"


class PaymentCheckoutRateThrottle(UserRateThrottle):
    scope = "payment_checkout"


class PaymentCheckoutDailyRateThrottle(UserRateThrottle):
    """Daily circuit breaker for calls that create/sync Stripe sessions."""

    scope = "payment_checkout_daily"


class CatalogIngestRateThrottle(UserRateThrottle):
    scope = "catalog_ingest"
