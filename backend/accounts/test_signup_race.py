"""Two sign-ups with the same email at the same moment: the second gets the normal answer.

Both requests pass the "does this email exist?" check before either creates the user, and the
database's unique email refuses the second insert. That request must get the same answer as any
existing email (201, same shape, a notice to the owner), not a server error.
"""

from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.db import IntegrityError
from django.db.models import QuerySet
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.legal_service import LegalAcceptanceService
from accounts.models import Role, User
from accounts.services import RegistrationData, RegistrationService

EMAIL = "racer@example.com"


def _other_request_won_the_race():
    """The first email check answers 'free', as it did before the other request saved its user."""
    real_exists = QuerySet.exists
    state = {"first": True}

    def exists(queryset):
        if state["first"] and queryset.model is User:
            state["first"] = False
            return False
        return real_exists(queryset)

    return patch.object(QuerySet, "exists", autospec=True, side_effect=exists)


class SignupRaceTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.role = Role.objects.get(role_name="Customer")
        # The account the other, faster request already created.
        self.winner = User.objects.create_user(
            email=EMAIL, full_name="Faster Request", password="StrongPass123!", role=self.role
        )
        self.payload = {
            "full_name": "Slower Request",
            "email": EMAIL,
            "password": "StrongPass123!",
            "password_confirm": "StrongPass123!",
            "accepted_legal": LegalAcceptanceService.current_versions(),
        }

    def test_losing_request_gets_the_existing_email_answer(self) -> None:
        mail.outbox.clear()
        with _other_request_won_the_race():
            response = self.client.post(reverse("accounts:register"), self.payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["email"], EMAIL)
        self.assertNotEqual(response.data["id"], str(self.winner.pk))
        self.assertEqual(User.objects.filter(email=EMAIL).count(), 1)
        # The owner hears about it, exactly as for any sign-up with an existing email.
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [EMAIL])
        self.assertNotIn("/verify-email/", mail.outbox[0].body)

    def test_other_database_errors_still_surface(self) -> None:
        data = RegistrationData(
            full_name="New Person",
            email="new-person@example.com",
            password="StrongPass123!",
            accepted_legal=LegalAcceptanceService.current_versions(),
        )
        # Refused for another reason: no account with this email exists afterwards.
        with patch.object(User.objects, "create_user", side_effect=IntegrityError("other")):
            with self.assertRaises(IntegrityError):
                RegistrationService.register_user(data)
