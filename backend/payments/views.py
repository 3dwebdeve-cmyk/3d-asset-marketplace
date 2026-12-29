import hashlib
import logging

import stripe
from django.conf import settings
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from uuid import UUID

from accounts.permissions import IsAdministrator, IsEmailVerified
from accounts.throttles import (
    PaymentCheckoutDailyRateThrottle,
    PaymentCheckoutRateThrottle,
)
from config.api_helpers import domain_error_body, domain_error_response, parse_choice, parse_uuid
from config.idempotency import (
    build_cache_key,
    get_or_set,
    idempotency_key_from_request,
)
from config.sentry import capture_webhook_failure
from payments.pagination import PaymentPagination
from payments.serializers import AdminPaymentDetailSerializer, AdminPaymentListSerializer
from payments.services import (
    ALLOWED_PAYMENT_STATUS_FILTERS,
    AdminPaymentError,
    AdminPaymentService,
    CheckoutError,
    CheckoutService,
    WebhookService,
)

logger = logging.getLogger(__name__)


def _checkout_error_body(exc: CheckoutError) -> dict:
    return domain_error_body(exc, default_code="checkout_error")


def _accepted_legal_from_request(request: Request):
    data = request.data
    if isinstance(data, dict):
        return data.get("accepted_legal")
    return None


def _withdrawal_waiver_from_request(request: Request) -> bool:
    """The buyer ticked "give me the files now; I lose my 14-day right to cancel"."""
    data = request.data
    return isinstance(data, dict) and data.get("withdrawal_waiver") is True


def _direct_fingerprint(user, selected) -> str:
    """As _cart_fingerprint, for Buy now: the chosen lines and their prices now."""
    from cart.services import line_key
    from orders.services import OrderService

    items, snapshots = OrderService.direct_lines(user, selected)
    parts = ["direct"]
    for item in items:
        snapshot = snapshots.get(line_key(item)) or {}
        parts.append(
            f"{item.product_type}:{item.product_id}:{item.package_kind}:"
            f"{snapshot.get('effective_price')}:{snapshot.get('currency')}:{snapshot.get('is_available')}"
        )
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:16]


def _cart_fingerprint(user, selected=None) -> str:
    """Hash of the cart's lines, prices and currency, so a replayed checkout key cannot
    return a session that was priced before the cart or the catalog changed."""
    from cart.services import CartService, line_key

    envelope = CartService.get_cart_envelope(user)
    parts = [str(envelope.totals.total), str(envelope.totals.currency)]
    parts.extend(sorted(f"{kind}:{pk}:{package}" for kind, pk, package in selected or ()))
    for item in sorted(envelope.items, key=lambda row: (row.product_type, str(row.product_id), row.package_kind)):
        snapshot = envelope.snapshots.get(line_key(item)) or {}
        parts.append(
            f"{item.product_type}:{item.product_id}:{item.package_kind}:{item.quantity}:"
            f"{snapshot.get('effective_price')}:{snapshot.get('is_available')}"
        )
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:16]


def _selected_items_from_request(request: Request):
    """Optional `items: [{product_type, product_id, package_kind}]`: buy only these cart
    lines (one line per package of a model; package_kind is blank for a plugin)."""
    data = request.data
    raw = data.get("items") if isinstance(data, dict) else None
    if raw is None:
        return None
    if not isinstance(raw, list) or not raw:
        raise ValidationError({"items": ["Select at least one item to buy."]})
    try:
        return {
            (str(row["product_type"]), UUID(str(row["product_id"])), str(row.get("package_kind") or ""))
            for row in raw
        }
    except (AttributeError, KeyError, TypeError, ValueError):
        raise ValidationError({"items": ["Each item needs a product_type and product_id."]}) from None


class CreateCheckoutSessionView(APIView):
    permission_classes = [IsAuthenticated, IsEmailVerified]
    throttle_classes = [PaymentCheckoutRateThrottle, PaymentCheckoutDailyRateThrottle]

    def post(self, request: Request) -> Response:
        selected = _selected_items_from_request(request)
        # Buy now: pay for `items` straight away, whether or not they are in the cart.
        direct = isinstance(request.data, dict) and request.data.get("direct") is True
        if direct and selected is None:
            raise ValidationError({"items": ["Select at least one item to buy."]})
        if not _withdrawal_waiver_from_request(request):
            # EU/UK buyers keep a 14-day right to cancel a digital purchase unless they agree,
            # before paying, to get the files at once and lose that right.
            return Response(
                _checkout_error_body(
                    CheckoutError(
                        "Please confirm you want immediate access to the files and understand "
                        "you lose the 14-day right to cancel.",
                        field="withdrawal_waiver",
                        code="withdrawal_waiver_required",
                    )
                ),
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            accepted_legal = _accepted_legal_from_request(request)
            waiver_at = timezone.now()

            def _produce() -> tuple[dict, int]:
                try:
                    result = CheckoutService.create_checkout_session(
                        request.user,
                        accepted_legal=accepted_legal,
                        selected=selected,
                        direct=direct,
                        withdrawal_waiver_at=waiver_at,
                    )
                except CheckoutError as exc:
                    return _checkout_error_body(exc), status.HTTP_400_BAD_REQUEST
                return result, status.HTTP_201_CREATED

            idem_key = idempotency_key_from_request(request)
            if idem_key:
                body, code = get_or_set(
                    build_cache_key(
                        "checkout",
                        request.user.pk,
                        f"{idem_key}:{(_direct_fingerprint if direct else _cart_fingerprint)(request.user, selected)}",
                    ),
                    _produce,
                    ttl=30 * 60,
                )
                return Response(body, status=code)

            body, code = _produce()
            return Response(body, status=code)
        except Exception:
            # Keep implementation details out of the API response while
            # preserving the complete traceback in Render application logs.
            logger.exception(
                "checkout_session_create_failed user_id=%s",
                request.user.pk,
            )
            return Response(
                {
                    "detail": "Unable to start checkout. Please try again.",
                    "code": "checkout_internal_error",
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class StripeWebhookView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def post(self, request: Request) -> Response:
        payload = request.body
        sig_header = request.META.get("HTTP_STRIPE_SIGNATURE", "")

        if not settings.STRIPE_WEBHOOK_SECRET:
            capture_webhook_failure(
                "Stripe webhook secret is not configured",
                reason="secret_missing",
                level="error",
            )
            return Response(
                {"detail": "Webhook not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            event = stripe.Webhook.construct_event(
                payload,
                sig_header,
                settings.STRIPE_WEBHOOK_SECRET,
            )
        except (ValueError, stripe.error.SignatureVerificationError):
            capture_webhook_failure(
                "Stripe webhook signature verification failed",
                reason="invalid_signature",
                level="warning",
            )
            return Response(
                {"detail": "Invalid webhook payload or signature."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            WebhookService.handle_event(event)
        except Exception as exc:
            logger.exception(
                "stripe_webhook_handler_failed event_type=%s",
                getattr(event, "type", None),
            )
            capture_webhook_failure(
                "Stripe webhook handler failed",
                reason="handler_exception",
                level="error",
                event_type=getattr(event, "type", None),
                exc=exc,
            )
            return Response(
                {"detail": "Webhook processing failed."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response(status=status.HTTP_200_OK)


class ConfirmCheckoutSessionView(APIView):
    """Owner-only Stripe session sync used by /checkout/success when webhooks lag."""

    permission_classes = [IsAuthenticated, IsEmailVerified]
    throttle_classes = [PaymentCheckoutRateThrottle, PaymentCheckoutDailyRateThrottle]

    def post(self, request: Request) -> Response:
        if not isinstance(request.data, dict):
            raise ValidationError({"order_id": ["This field is required."]})
        raw_order_id = request.data.get("order_id")
        if not raw_order_id:
            raise ValidationError({"order_id": ["This field is required."]})
        order_id = parse_uuid(str(raw_order_id), "order_id")
        if order_id is None:
            raise ValidationError({"order_id": ["This field is required."]})

        try:
            order = CheckoutService.confirm_checkout_session(request.user, order_id)
        except CheckoutError as exc:
            if exc.message == "Order not found.":
                raise NotFound(detail=exc.message) from exc
            return domain_error_response(
                exc,
                default_code="checkout_confirm_error",
            )

        return Response(
            {
                "order_id": str(order.id),
                "payment_status": order.payment_status,
                "order_status": order.order_status,
            },
            status=status.HTTP_200_OK,
        )


class AdminPaymentListView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    pagination_class = PaymentPagination

    def get(self, request: Request) -> Response:
        try:
            queryset = AdminPaymentService.list_admin(
                status=parse_choice(
                    request.query_params.get("status"),
                    "status",
                    ALLOWED_PAYMENT_STATUS_FILTERS,
                ),
                search=request.query_params.get("search") or None,
                created_after=request.query_params.get("created_after") or None,
                created_before=request.query_params.get("created_before") or None,
                ordering=request.query_params.get("ordering") or "-created_at",
            )
        except AdminPaymentError as exc:
            if exc.field:
                raise ValidationError({exc.field: [exc.message]}) from exc
            raise ValidationError({"detail": [exc.message]}) from exc

        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(
            AdminPaymentListSerializer(page, many=True).data
        )


class AdminPaymentDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request: Request, payment_id: UUID) -> Response:
        try:
            payment = AdminPaymentService.get(payment_id)
        except AdminPaymentError as exc:
            raise NotFound(detail=exc.message) from exc
        return Response(AdminPaymentDetailSerializer(payment).data)
