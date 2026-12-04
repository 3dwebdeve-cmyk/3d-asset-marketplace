"""A buyer deletes their own account, or downloads a copy of their data (GDPR Art. 15, 17, 20).

Deleting anonymises instead of removing the row. Orders, payments, invoices and reviews point at
the user with PROTECT, and orders and invoices must be kept for tax law, so the account stays as a
disabled "Former customer" with every personal field cleared. Each order keeps the buyer's email
(``Order.customer_email``) as part of the tax record.

The confirmation link is a signed token holding the user id and ``token_version``. Any password
change, sign-out everywhere or the deletion itself bumps that version, so a link works once.
"""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from typing import Any

from django.core import signing
from django.db import transaction
from django.utils import timezone

from accounts.models import (
    AdminRecoveryCode,
    KnownDevice,
    User,
    UserProfile,
    UserSession,
)
from config.mail import frontend_base_url, send_text_mail
from mail_log.services import MailLogService

logger = logging.getLogger("accounts.account_deletion")

_TOKEN_SALT = "accounts.account_deletion"
TOKEN_MAX_AGE_SECONDS = 60 * 60
# A Stripe Checkout session expires after 24 hours; a pending payment younger than that may
# still be paid, and the order must not lose its owner's email mid-payment.
OPEN_CHECKOUT_WINDOW = timedelta(hours=24)
FORMER_CUSTOMER_NAME = "Former customer"
DELETED_EMAIL_DOMAIN = "deleted.invalid"


class AccountDeletionError(Exception):
    def __init__(self, message: str, *, code: str) -> None:
        super().__init__(message)
        self.message = message
        self.code = code


def _ensure_deletable(user: User) -> None:
    from accounts.services import AuthenticationService
    from payments.models import Payment

    if (
        user.is_staff
        or user.is_superuser
        or AuthenticationService.is_administrator(user)
        or user.catalog_api_keys.exists()
    ):
        raise AccountDeletionError(
            "Staff accounts cannot be deleted here. Ask another administrator to remove your "
            "staff access first.",
            code="staff_account",
        )
    open_checkout = Payment.objects.filter(
        order__user=user,
        status=Payment.Status.PENDING,
        created_at__gte=timezone.now() - OPEN_CHECKOUT_WINDOW,
    ).exists()
    if open_checkout:
        raise AccountDeletionError(
            "You have a checkout in progress. Finish or cancel it, or try again tomorrow.",
            code="checkout_in_progress",
        )


def make_token(user: User) -> str:
    return signing.dumps(
        {"uid": str(user.pk), "tv": int(user.token_version or 0)},
        salt=_TOKEN_SALT,
    )


def _user_from_token(token: str) -> User | None:
    try:
        payload = signing.loads(str(token or ""), salt=_TOKEN_SALT, max_age=TOKEN_MAX_AGE_SECONDS)
    except signing.BadSignature:  # Includes SignatureExpired.
        return None
    if not isinstance(payload, dict):
        return None
    try:
        user_id = uuid.UUID(str(payload.get("uid")))
    except ValueError:
        return None
    user = (
        User.objects.select_for_update()
        .filter(pk=user_id, is_active=True, deleted_at__isnull=True)
        .first()
    )
    if user is None or int(user.token_version or 0) != payload.get("tv"):
        return None
    return user


def _log(action: str, user_id: str) -> None:
    from accounts.security_log import security_logger

    security_logger.info("account_deletion action=%s user_id=%s", action, user_id)


class AccountDeletionService:
    @classmethod
    def request(cls, user: User) -> None:
        """Email the signed-in buyer a link that confirms the deletion."""
        _ensure_deletable(user)
        from accounts.tasks import send_account_deletion_link_task
        from config.celery_utils import enqueue_after_commit

        enqueue_after_commit(send_account_deletion_link_task, str(user.pk))
        _log("request", str(user.pk))

    @classmethod
    def deliver_link(cls, user: User) -> None:
        """Build and send the confirmation email (in the worker). Raises on SMTP failure."""
        if not user.is_active or user.deleted_at or not (user.email or "").strip():
            MailLogService.record_skipped(
                event_type="account_deletion_link",
                reason="inactive_or_no_email",
                related_object_type="user",
                related_object_id=str(user.pk),
            )
            return
        link = f"{frontend_base_url()}/account/delete/confirm?token={make_token(user)}"
        subject = "Confirm deleting your 3D Asset Marketplace account"
        body = (
            "We received a request to delete your account.\n\n"
            f"Open this link to delete it:\n{link}\n\n"
            "Deleting removes your name, email, profile, cart, wishlist and sign-ins, and you can "
            "no longer download your purchases. Your orders and invoices are kept because tax "
            "law requires it, and your reviews stay as \"Former customer\".\n\n"
            "The link expires in 1 hour. If you did not ask for this, change your password; "
            "nothing is deleted unless the link is opened."
        )
        cls._send(event_type="account_deletion_link", user_id=str(user.pk),
                  email=user.email, subject=subject, body=body)

    @classmethod
    def deliver_deleted_notice(cls, email: str) -> None:
        """Tell the old address the account is gone (in the worker)."""
        subject = "Your 3D Asset Marketplace account was deleted"
        body = (
            "Your account has been deleted as you asked.\n\n"
            "Your orders and invoices are kept for tax records. You can create a new account "
            "with this email at any time.\n\n"
            "If you did not do this, contact us by replying to this email."
        )
        cls._send(event_type="account_deleted", user_id="", email=email,
                  subject=subject, body=body)

    @staticmethod
    def _send(*, event_type: str, user_id: str, email: str, subject: str, body: str) -> None:
        log_id = MailLogService.record_queued(
            event_type=event_type,
            recipients=[email],
            related_object_type="user" if user_id else "",
            related_object_id=user_id,
            subject=subject,
        )
        try:
            send_text_mail(subject=subject, body=body, recipients=[email])
        except Exception as exc:
            MailLogService.mark_failed(log_id, str(exc))
            raise
        MailLogService.mark_sent(log_id)

    @classmethod
    @transaction.atomic
    def confirm(cls, token: str) -> None:
        user = _user_from_token(token)
        if user is None:
            _log("confirm_failure", "-")
            raise AccountDeletionError(
                "This link is invalid or has expired. Ask for a new one from your profile.",
                code="invalid_token",
            )
        _ensure_deletable(user)
        old_email = user.email
        cls._anonymise(user)

        from accounts.tasks import send_account_deleted_notice_task
        from config.celery_utils import enqueue_after_commit

        enqueue_after_commit(send_account_deleted_notice_task, old_email)
        _log("deleted", str(user.pk))

    @staticmethod
    def _anonymise(user: User) -> None:
        from accounts.legal_service import keep_acceptances_for_deleted_user
        from accounts.services import AuthenticationService
        from accounts.storage import AvatarStorageService
        from cart.models import Cart
        from wishlist.models import WishlistItem

        # Stamp acceptance proof with the email hash before the email is replaced.
        keep_acceptances_for_deleted_user(user)

        AuthenticationService.blacklist_all_refresh_tokens(user)
        UserSession.objects.filter(user=user).delete()
        KnownDevice.objects.filter(user=user).delete()
        AdminRecoveryCode.objects.filter(user=user).delete()
        Cart.objects.filter(user=user).delete()
        WishlistItem.objects.filter(user=user).delete()
        UserProfile.objects.filter(user=user).update(
            company_name="", website="", address="", city="", state="", postal_code="",
            country="",
        )

        previous_avatar = user.avatar or ""
        if previous_avatar:
            transaction.on_commit(lambda: AvatarStorageService.delete_if_managed(previous_avatar))

        user.email = f"deleted-{uuid.uuid4().hex}@{DELETED_EMAIL_DOMAIN}"
        user.full_name = FORMER_CUSTOMER_NAME
        user.country = ""
        user.avatar = ""
        user.google_id = None
        user.set_unusable_password()
        user.is_active = False
        user.email_verified = False
        user.mfa_nonce = ""
        user.mfa_pending_nonce = ""
        user.mfa_enabled_at = None
        user.mfa_last_counter = 0
        AuthenticationService.bump_token_version(user)
        user.deleted_at = timezone.now()
        user.save()


def _iso(value) -> str | None:
    return value.isoformat() if value else None


class AccountDataExportService:
    """Everything the site holds about the signed-in buyer, as one JSON document."""

    @classmethod
    def build(cls, user: User) -> dict[str, Any]:
        from cart.models import CartItem
        from downloads.models import DownloadHistory
        from orders.models import Order
        from reviews.models import Review, ReviewReply
        from wishlist.models import WishlistItem

        profile = UserProfile.objects.filter(user=user).first()
        orders = Order.objects.filter(user=user).prefetch_related("items").order_by("created_at")

        return {
            "exported_at": timezone.now().isoformat(),
            "account": {
                "id": str(user.pk),
                "full_name": user.full_name,
                "email": user.email,
                "country": user.country,
                "avatar": user.avatar,
                "email_verified": user.email_verified,
                "signs_in_with_google": bool(user.google_id),
                "created_at": _iso(user.created_at),
            },
            "profile": {
                "company_name": profile.company_name,
                "website": profile.website,
                "address": profile.address,
                "city": profile.city,
                "state": profile.state,
                "postal_code": profile.postal_code,
                "country": profile.country,
            } if profile else None,
            "orders": [
                {
                    "invoice_number": order.invoice_number,
                    "created_at": _iso(order.created_at),
                    "order_status": order.order_status,
                    "payment_status": order.payment_status,
                    "total_amount": str(order.total_amount),
                    "currency": order.currency,
                    "customer_email": order.customer_email,
                    "withdrawal_waiver_at": _iso(order.withdrawal_waiver_at),
                    "refund_policy_version": order.refund_policy_version,
                    "items": [
                        {
                            "title": item.title,
                            "product_type": item.product_type,
                            "product_id": str(item.product_id),
                            "package_kind": item.package_kind,
                            "quantity": item.quantity,
                            "purchase_price": str(item.purchase_price),
                            "license_code": item.license_code,
                            "license_type": item.license_type,
                            "license_issued_at": _iso(item.license_issued_at),
                            "downloads_used": item.downloads_used,
                            "download_window_started_at": _iso(item.download_window_started_at),
                        }
                        for item in order.items.all()
                    ],
                }
                for order in orders
            ],
            "downloads": [
                {
                    "file_name": row.file_name,
                    "product_type": row.product_type,
                    "product_id": str(row.product_id),
                    "downloaded_at": _iso(row.downloaded_at),
                }
                for row in DownloadHistory.objects.filter(user=user).order_by("downloaded_at")
            ],
            "reviews": [
                {
                    "product_type": review.product_type,
                    "product_id": str(review.product_id),
                    "rating": review.rating,
                    "text": review.review_text,
                    "hidden_by_moderator": review.is_hidden,
                    "created_at": _iso(review.created_at),
                }
                for review in Review.objects.filter(user=user).order_by("created_at")
            ],
            "review_replies": [
                {"text": reply.text, "created_at": _iso(reply.created_at)}
                for reply in ReviewReply.objects.filter(user=user).order_by("created_at")
            ],
            "wishlist": [
                {
                    "product_type": row.product_type,
                    "product_id": str(row.product_id),
                    "added_at": _iso(row.created_at),
                }
                for row in WishlistItem.objects.filter(user=user).order_by("created_at")
            ],
            "cart": [
                {
                    "product_type": row.product_type,
                    "product_id": str(row.product_id),
                    "package_kind": row.package_kind,
                    "quantity": row.quantity,
                }
                for row in CartItem.objects.filter(cart__user=user).order_by("created_at")
            ],
            "legal_acceptances": [
                {
                    "document": row.document_key,
                    "version": row.version,
                    "accepted_at": _iso(row.accepted_at),
                }
                for row in user.legal_acceptances.order_by("accepted_at")
            ],
            "sign_in_sessions": [
                {
                    "started_at": _iso(row.created_at),
                    "last_used_at": _iso(row.last_used_at),
                    "browser": row.user_agent,
                    "ip_address": row.ip_address,
                    "ended_at": _iso(row.revoked_at),
                }
                for row in UserSession.objects.filter(user=user).order_by("created_at")
            ],
            "known_devices": [
                {
                    "browser": row.user_agent,
                    "first_seen_at": _iso(row.created_at),
                    "last_seen_at": _iso(row.last_seen_at),
                }
                for row in KnownDevice.objects.filter(user=user).order_by("created_at")
            ],
        }
