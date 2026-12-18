"""Star ratings given apart from the comment thread (PUT /api/v1/reviews/rating/)."""

from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Role, User
from categories.models import Category
from orders.models import Order
from orders.services import OrderCreateData, OrderItemCreateData, OrderService
from products.models import Product
from products.testing import sell_package
from reviews.models import Review


class RatingAPITests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        customer = Role.objects.get(role_name="Customer")
        admin = Role.objects.get(role_name="Administrator")
        self.password = "StrongPass123!"
        self.buyer = User.objects.create_user(
            email="rating-buyer@example.com", full_name="Rating Buyer",
            password=self.password, role=customer, email_verified=True,
        )
        self.visitor = User.objects.create_user(
            email="rating-visitor@example.com", full_name="Rating Visitor",
            password=self.password, role=customer, email_verified=True,
        )
        self.admin = User.objects.create_user(
            email="rating-admin@example.com", full_name="Rating Admin",
            password=self.password, role=admin, email_verified=True,
        )
        category = Category.objects.create(name="Props", slug="props")
        self.paid = Product.objects.create(
            category=category, name="Paid Lamp", slug="paid-lamp",
            price=Decimal("19.00"), status=Product.Status.PUBLISHED,
        )
        sell_package(self.paid)
        self.free = Product.objects.create(
            category=category, name="Free Crate", slug="free-crate",
            price=Decimal("0.00"), status=Product.Status.PUBLISHED,
        )
        self.made_free = Product.objects.create(
            category=category, name="Gifted Vase", slug="gifted-vase",
            price=Decimal("25.00"), status=Product.Status.PUBLISHED,
            free_from=timezone.now() - timedelta(hours=1),
        )
        self.draft = Product.objects.create(
            category=category, name="Draft Free", slug="draft-free",
            price=Decimal("0.00"), status=Product.Status.DRAFT,
        )
        self.rating_url = reverse("reviews:review-rating")
        self.list_url = reverse("reviews:review-list-create")
        self.eligibility_url = reverse("reviews:review-eligibility")
        self.products_url = reverse("products:product-list")

    def login(self, user: User) -> None:
        url = reverse("accounts:admin-login" if user == self.admin else "accounts:login")
        response = self.client.post(url, {"email": user.email, "password": self.password}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")

    def buy(self, user: User, product: Product) -> None:
        order = OrderService.create(
            OrderCreateData(
                user_id=user.pk,
                items=(OrderItemCreateData(
                    product_type="product", product_id=product.pk,
                    package_kind="glb_only", quantity=1,
                ),),
                currency="USD",
            )
        )
        OrderService.update_order_status(order, Order.OrderStatus.PAID)
        OrderService.update_payment_status(order, Order.PaymentStatus.PAID)

    def rate(self, product: Product, stars, product_type: str = "product"):
        return self.client.put(
            self.rating_url,
            {"product_type": product_type, "product_id": str(product.pk), "rating": stars},
            format="json",
        )

    def test_signed_out_cannot_rate(self) -> None:
        self.assertEqual(self.rate(self.free, 5).status_code, status.HTTP_401_UNAUTHORIZED)

    def test_any_signed_in_user_can_rate_a_free_model(self) -> None:
        self.login(self.visitor)
        response = self.rate(self.free, 4)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data, {"my_rating": 4, "average_rating": "4.00", "review_count": 1})
        self.free.refresh_from_db()
        self.assertEqual(self.free.average_rating, Decimal("4.00"))
        self.assertEqual(self.free.review_count, 1)

    def test_a_model_made_free_counts_as_free(self) -> None:
        self.login(self.visitor)
        self.assertEqual(self.rate(self.made_free, 3).status_code, status.HTTP_200_OK)

    def test_paid_model_needs_a_purchase(self) -> None:
        self.login(self.visitor)
        response = self.rate(self.paid, 5)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(Review.objects.filter(product_id=self.paid.pk).exists())

        self.buy(self.visitor, self.paid)
        self.assertEqual(self.rate(self.paid, 5).status_code, status.HTTP_200_OK)

    def test_unpublished_model_cannot_be_rated(self) -> None:
        self.login(self.visitor)
        self.assertEqual(self.rate(self.draft, 5).status_code, status.HTTP_400_BAD_REQUEST)

    def test_rating_out_of_range_is_refused(self) -> None:
        self.login(self.visitor)
        for stars in (0, 6, "five", None):
            self.assertEqual(self.rate(self.free, stars).status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Review.objects.exists())

    def test_rating_again_changes_the_one_rating(self) -> None:
        self.login(self.visitor)
        self.rate(self.free, 2)
        response = self.rate(self.free, 5)
        self.assertEqual(response.data["my_rating"], 5)
        self.assertEqual(response.data["review_count"], 1)
        self.assertEqual(response.data["average_rating"], "5.00")
        self.assertEqual(Review.objects.filter(user=self.visitor, product_id=self.free.pk).count(), 1)

    def test_average_over_several_users(self) -> None:
        self.login(self.visitor)
        self.rate(self.free, 5)
        self.login(self.buyer)
        response = self.rate(self.free, 2)
        self.assertEqual(response.data["average_rating"], "3.50")
        self.assertEqual(response.data["review_count"], 2)

    def test_star_rating_is_not_a_comment(self) -> None:
        self.login(self.visitor)
        self.rate(self.free, 4)
        self.client.post(
            self.list_url,
            {"product_type": "product", "product_id": str(self.free.pk), "review_text": "Nice crate"},
            format="json",
        )
        thread = self.client.get(self.list_url, {"product_type": "product", "product_id": str(self.free.pk)})
        self.assertEqual(thread.status_code, status.HTTP_200_OK)
        self.assertEqual([item["review_text"] for item in thread.data["results"]], ["Nice crate"])
        # The comment carries no stars and does not change the count of ratings.
        self.free.refresh_from_db()
        self.assertEqual(self.free.review_count, 1)

    def test_star_rating_does_not_use_up_the_comment_limit(self) -> None:
        self.login(self.visitor)
        self.rate(self.free, 4)
        for index in range(5):
            response = self.client.post(
                self.list_url,
                {"product_type": "product", "product_id": str(self.free.pk), "review_text": f"Note {index}"},
                format="json",
            )
            self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

    def test_changing_stars_on_a_comment_that_carried_them(self) -> None:
        self.buy(self.buyer, self.paid)
        self.login(self.buyer)
        self.client.post(
            self.list_url,
            {"product_type": "product", "product_id": str(self.paid.pk), "rating": 2, "review_text": "Meh"},
            format="json",
        )
        response = self.rate(self.paid, 4)
        self.assertEqual(response.data["review_count"], 1)
        comment = Review.objects.get(user=self.buyer, product_id=self.paid.pk)
        self.assertEqual((comment.rating, comment.review_text), (4, "Meh"))

    def test_eligibility_reports_my_rating(self) -> None:
        self.login(self.visitor)
        query = {"product_type": "product", "product_id": str(self.free.pk)}
        before = self.client.get(self.eligibility_url, query)
        self.assertTrue(before.data["can_rate"])
        self.assertIsNone(before.data["my_rating"])
        self.rate(self.free, 3)
        after = self.client.get(self.eligibility_url, query)
        self.assertEqual(after.data["my_rating"], 3)

        paid = self.client.get(self.eligibility_url, {"product_type": "product", "product_id": str(self.paid.pk)})
        self.assertFalse(paid.data["can_rate"])

    def test_hidden_rating_stays_hidden_when_changed(self) -> None:
        self.login(self.visitor)
        self.rate(self.free, 1)
        review = Review.objects.get(user=self.visitor, product_id=self.free.pk)
        self.login(self.admin)
        hide = self.client.patch(
            reverse("reviews_admin:admin-review-detail", kwargs={"review_id": review.pk}),
            {"is_hidden": True},
            format="json",
        )
        self.assertEqual(hide.status_code, status.HTTP_200_OK)
        self.free.refresh_from_db()
        self.assertEqual(self.free.review_count, 0)

        self.login(self.visitor)
        response = self.rate(self.free, 5)
        self.assertEqual(response.data["review_count"], 0)
        self.assertEqual(response.data["average_rating"], "0.00")
        self.assertTrue(Review.objects.get(pk=review.pk).is_hidden)

    def test_catalogue_sorts_top_rated_first(self) -> None:
        self.login(self.visitor)
        self.rate(self.free, 3)
        self.rate(self.made_free, 5)
        self.client.credentials()
        response = self.client.get(self.products_url, {"ordering": "-average_rating"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        slugs = [item["slug"] for item in response.data["results"]]
        self.assertEqual(slugs[:2], ["gifted-vase", "free-crate"])
        self.assertEqual(response.data["results"][0]["average_rating"], "5.00")
        self.assertEqual(response.data["results"][0]["review_count"], 1)
