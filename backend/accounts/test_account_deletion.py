import json
import re
import uuid
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.core import mail, signing
from django.core.cache import cache
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts import account_deletion
from accounts.account_deletion import AccountDeletionService, make_token
from accounts.legal_service import acceptances_for_email
from accounts.models import KnownDevice, LegalAcceptance, Role, User, UserProfile, UserSession
from cart.models import Cart, CartItem
from orders.models import Order
from payments.models import Payment
from reviews.models import Review
from wishlist.models import WishlistItem

PASSWORD = "StrongPass123!"


def _token_from_outbox() -> str:
    match = re.search(r"token=(\S+)", mail.outbox[-1].body)
    assert match, mail.outbox[-1].body
    return match.group(1)


class AccountDeletionTestBase(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.customer_role = Role.objects.get(role_name="Customer")
        self.user = self._make_user("buyer@example.com", "Real Buyer")
        self.request_url = reverse("accounts:account-delete-request")
        self.confirm_url = reverse("accounts:account-delete-confirm")
        self.export_url = reverse("accounts:account-export")

    def _make_user(
        self, email: str, name: str, *, role: Role | None = None, is_staff: bool = False
    ) -> User:
        user = User.objects.create_user(
            email=email,
            full_name=name,
            password=PASSWORD,
            role=role or self.customer_role,
            country="India",
            phone="+911234567890",
            email_verified=True,
        )
        if is_staff:
            user.is_staff = True
            user.save(update_fields=["is_staff"])
        UserProfile.objects.get_or_create(user=user)
        return user

    def _sign_in(self, user: User) -> str:
        response = self.client.post(
            reverse("accounts:login"),
            {"email": user.email, "password": PASSWORD},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        return response.data["access"]

    def _order(self, user: User, number: str) -> Order:
        return Order.objects.create(
            user=user,
            customer_email=user.email,
            invoice_number=number,
            total_amount=Decimal("20.00"),
            currency="USD",
            order_status=Order.OrderStatus.PAID,
            payment_status=Order.PaymentStatus.PAID,
        )


class AccountDeletionRequestTests(AccountDeletionTestBase):
    def test_request_emails_a_confirmation_link(self) -> None:
        self.client.force_authenticate(self.user)
        response = self.client.post(self.request_url)

        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["buyer@example.com"])
        self.assertIn("/account/delete/confirm?token=", mail.outbox[0].body)
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)
        self.assertIsNone(self.user.deleted_at)

    def test_request_needs_sign_in(self) -> None:
        response = self.client.post(self.request_url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(len(mail.outbox), 0)

    def test_staff_accounts_are_refused(self) -> None:
        admin_role = Role.objects.get(role_name="Administrator")
        admin = self._make_user("admin@example.com", "Admin", role=admin_role, is_staff=True)
        self.client.force_authenticate(admin)

        response = self.client.post(self.request_url)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["code"], "staff_account")
        self.assertEqual(len(mail.outbox), 0)

    def test_open_checkout_is_refused(self) -> None:
        order = self._order(self.user, "INV-DEL-OPEN")
        Payment.objects.create(
            order=order,
            stripe_checkout_session_id="cs_test_open",
            amount=order.total_amount,
            currency="USD",
            status=Payment.Status.PENDING,
        )
        self.client.force_authenticate(self.user)

        response = self.client.post(self.request_url)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data["code"], "checkout_in_progress")

    def test_old_pending_checkout_does_not_block(self) -> None:
        order = self._order(self.user, "INV-DEL-OLD")
        payment = Payment.objects.create(
            order=order,
            stripe_checkout_session_id="cs_test_old",
            amount=order.total_amount,
            currency="USD",
            status=Payment.Status.PENDING,
        )
        Payment.objects.filter(pk=payment.pk).update(
            created_at=timezone.now() - timedelta(hours=25)
        )
        self.client.force_authenticate(self.user)

        response = self.client.post(self.request_url)

        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)


class AccountDeletionConfirmTests(AccountDeletionTestBase):
    def setUp(self) -> None:
        super().setUp()
        self.order = self._order(self.user, "INV-DEL-0001")
        self.review = Review.objects.create(
            user=self.user, product_type="product", product_id=uuid.uuid4(),
            rating=5, review_text="Great model",
        )
        cart, _ = Cart.objects.get_or_create(user=self.user)
        CartItem.objects.create(
            cart=cart, product_type="product", product_id=uuid.uuid4(), quantity=1
        )
        WishlistItem.objects.create(user=self.user, product_type="product", product_id=uuid.uuid4())
        KnownDevice.objects.create(user=self.user, device_hash="a" * 64, user_agent="Firefox")
        LegalAcceptance.objects.create(user=self.user, document_key="terms", version="v1")
        UserProfile.objects.filter(user=self.user).update(
            address="1 Main St", city="Pune", postal_code="411001", company_name="Studio"
        )

    def _confirm(self, token: str):
        return self.client.post(self.confirm_url, {"token": token}, format="json")

    def test_confirm_anonymises_the_account_and_keeps_orders(self) -> None:
        access = self._sign_in(self.user)
        self.client.force_authenticate(self.user)
        self.client.post(self.request_url)
        self.client.force_authenticate(None)

        response = self._confirm(_token_from_outbox())

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        user = User.objects.get(pk=self.user.pk)
        self.assertTrue(user.email.endswith("@deleted.invalid"))
        self.assertEqual(user.full_name, "Former customer")
        self.assertEqual((user.phone, user.country, user.avatar), ("", "", ""))
        self.assertIsNone(user.google_id)
        self.assertFalse(user.has_usable_password())
        self.assertFalse(user.is_active)
        self.assertIsNotNone(user.deleted_at)

        profile = UserProfile.objects.get(user=user)
        self.assertEqual((profile.address, profile.city, profile.company_name), ("", "", ""))
        self.assertFalse(Cart.objects.filter(user=user).exists())
        self.assertFalse(WishlistItem.objects.filter(user=user).exists())
        self.assertFalse(KnownDevice.objects.filter(user=user).exists())
        self.assertFalse(UserSession.objects.filter(user=user).exists())

        # Kept: the order with its email (tax record), the review, legal acceptance proof.
        order = Order.objects.get(pk=self.order.pk)
        self.assertEqual(order.customer_email, "buyer@example.com")
        self.assertTrue(Review.objects.filter(pk=self.review.pk, user=user).exists())
        self.assertEqual(acceptances_for_email("buyer@example.com").count(), 1)

        # The old access token no longer works.
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        me = self.client.get(reverse("accounts:me"))
        self.assertEqual(me.status_code, status.HTTP_401_UNAUTHORIZED)

        # The old address gets a final notice.
        self.assertEqual(mail.outbox[-1].to, ["buyer@example.com"])
        self.assertIn("was deleted", mail.outbox[-1].subject)

    def test_the_old_email_can_register_again(self) -> None:
        self._confirm(make_token(self.user))
        self.assertFalse(User.objects.filter(email="buyer@example.com").exists())

    def test_invoice_still_shows_the_buyer_email(self) -> None:
        from orders import invoice

        self._confirm(make_token(self.user))
        order = Order.objects.get(pk=self.order.pk)
        with mock.patch("orders.invoice.Paragraph", wraps=invoice.Paragraph) as paragraph:
            invoice.build_invoice_pdf(order)
        texts = [str(call.args[0]) for call in paragraph.call_args_list]
        self.assertIn("buyer@example.com", texts)

    def test_link_works_once(self) -> None:
        token = make_token(self.user)
        self.assertEqual(self._confirm(token).status_code, status.HTTP_200_OK)
        second = self._confirm(token)
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(second.data["code"], "invalid_token")

    def test_tampered_token_is_refused(self) -> None:
        response = self._confirm(make_token(self.user) + "x")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(User.objects.get(pk=self.user.pk).is_active)

    def test_token_signed_for_another_purpose_is_refused(self) -> None:
        token = signing.dumps({"uid": str(self.user.pk), "tv": 0}, salt="something.else")
        self.assertEqual(self._confirm(token).status_code, status.HTTP_400_BAD_REQUEST)

    def test_expired_token_is_refused(self) -> None:
        token = make_token(self.user)
        with mock.patch.object(account_deletion, "TOKEN_MAX_AGE_SECONDS", -1):
            response = self._confirm(token)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(User.objects.get(pk=self.user.pk).is_active)

    def test_password_change_cancels_an_emailed_link(self) -> None:
        token = make_token(self.user)
        self.user.token_version += 1
        self.user.save(update_fields=["token_version"])
        self.assertEqual(self._confirm(token).status_code, status.HTTP_400_BAD_REQUEST)

    def test_admin_cannot_edit_a_deleted_account(self) -> None:
        from accounts.admin_user_service import (
            AdminUserError,
            AdminUserService,
            AdminUserUpdateData,
        )

        admin_role = Role.objects.get(role_name="Administrator")
        admin = self._make_user("admin2@example.com", "Admin", role=admin_role, is_staff=True)
        self._confirm(make_token(self.user))
        with self.assertRaises(AdminUserError):
            AdminUserService.update_user(
                actor=admin,
                target=User.objects.get(pk=self.user.pk),
                data=AdminUserUpdateData(is_active=True),
            )


class AccountDataExportTests(AccountDeletionTestBase):
    def test_export_returns_the_buyers_own_data(self) -> None:
        mine = self._order(self.user, "INV-EXP-MINE")
        other = self._make_user("other@example.com", "Other Buyer")
        self._order(other, "INV-EXP-OTHER")
        WishlistItem.objects.create(user=self.user, product_type="product", product_id=uuid.uuid4())
        self.client.force_authenticate(self.user)

        response = self.client.get(self.export_url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("attachment;", response["Content-Disposition"])
        data = json.loads(response.content)
        self.assertEqual(data["account"]["email"], "buyer@example.com")
        self.assertEqual([o["invoice_number"] for o in data["orders"]], [mine.invoice_number])
        self.assertEqual(len(data["wishlist"]), 1)
        self.assertNotIn("other@example.com", response.content.decode())
        self.assertNotIn("password", data["account"])

    def test_export_needs_sign_in(self) -> None:
        self.assertEqual(
            self.client.get(self.export_url).status_code, status.HTTP_401_UNAUTHORIZED
        )

    def test_export_is_limited_per_day(self) -> None:
        self.client.force_authenticate(self.user)
        codes = [self.client.get(self.export_url).status_code for _ in range(6)]
        self.assertEqual(codes[:5], [status.HTTP_200_OK] * 5)
        self.assertEqual(codes[5], status.HTTP_429_TOO_MANY_REQUESTS)


class AccountDeletionServiceTests(AccountDeletionTestBase):
    def test_request_does_not_change_the_account(self) -> None:
        AccountDeletionService.request(self.user)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "buyer@example.com")
