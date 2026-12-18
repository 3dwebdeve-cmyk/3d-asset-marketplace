from dataclasses import dataclass
import logging
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils.crypto import constant_time_compare
from django.utils.encoding import force_bytes, force_str
from django.utils.http import base36_to_int, urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import (
    BlacklistedToken,
    OutstandingToken,
)
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import Role, User, UserProfile
from accounts.security_log import (
    log_email_verification,
    log_password_change,
    log_password_reset,
)
from accounts.storage import AvatarStorageService
from accounts.tokens import VersionedRefreshToken, access_token_with_version
from accounts.upload_rules import validate_avatar_upload
from config.mail import frontend_base_url, send_text_mail
from mail_log.services import MailLogService

password_reset_token_generator = PasswordResetTokenGenerator()
dev_mail_logger = logging.getLogger("accounts.dev_mail")


class EmailVerificationTokenGenerator(PasswordResetTokenGenerator):
    """Token invalidates once email_verified becomes True.

    Django checks every token against PASSWORD_RESET_TIMEOUT (15 minutes here), which is too
    short for a sign-up email, so a verification link uses EMAIL_VERIFICATION_TIMEOUT instead.
    """

    def _make_hash_value(self, user, timestamp) -> str:
        email_verified = getattr(user, "email_verified", False)
        return f"{user.pk}{user.email}{email_verified}{timestamp}"

    def check_token(self, user, token) -> bool:
        # Same steps as Django's check_token, with this link's own time limit.
        if not (user and token):
            return False
        try:
            ts_b36, _ = token.split("-")
            ts = base36_to_int(ts_b36)
        except ValueError:
            return False
        for secret in [self.secret, *self.secret_fallbacks]:
            if constant_time_compare(self._make_token_with_timestamp(user, ts, secret), token):
                break
        else:
            return False
        return (self._num_seconds(self._now()) - ts) <= settings.EMAIL_VERIFICATION_TIMEOUT


email_verification_token_generator = EmailVerificationTokenGenerator()


class RegistrationError(Exception):
    def __init__(self, message: str) -> None:
        self.message = message
        super().__init__(message)


class AuthenticationError(Exception):
    def __init__(self, message: str, *, code: str = "authentication_failed") -> None:
        self.message = message
        self.code = code
        super().__init__(message)


@dataclass(frozen=True)
class RegistrationData:
    full_name: str
    email: str
    password: str
    country: str = ""
    accepted_legal: dict[str, str] | None = None


class RegistrationService:
    CUSTOMER_ROLE = "Customer"

    @classmethod
    @transaction.atomic
    def register_user(cls, data: RegistrationData) -> User:
        from accounts.legal_service import LegalAcceptanceService

        email = data.email.strip().lower()

        versions = LegalAcceptanceService.validate_offered(
            data.accepted_legal if data.accepted_legal is not None else {},
        )

        role = cls._get_customer_role()

        if User.objects.filter(email=email).exists():
            # The password is hashed anyway, so the response time does not reveal which
            # branch ran.
            make_password(data.password)
            return cls._existing_account_answer(data, email, role)

        try:
            # A savepoint: two sign-ups with the same email at the same moment both pass the
            # check above, and the database's unique email refuses the second one here.
            with transaction.atomic():
                user = User.objects.create_user(
                    email=email,
                    full_name=data.full_name,
                    password=data.password,
                    role=role,
                    country=data.country,
                    email_verified=False,
                )
        except IntegrityError:
            if not User.objects.filter(email=email).exists():
                raise
            # create_user already hashed the password, so the timing matches too.
            return cls._existing_account_answer(data, email, role)

        UserProfile.objects.create(
            user=user,
            country=data.country.strip(),
        )

        LegalAcceptanceService.record_acceptances(user, versions)

        EmailVerificationService.send_verification(user)

        return user

    @classmethod
    def _existing_account_answer(cls, data: RegistrationData, email: str, role: Role) -> User:
        """The answer for an email that already has an account.

        Same response shape as a new account, so the endpoint cannot be used to discover which
        emails are registered. The owner gets a notice instead, queued like the verification
        email. The returned user is never saved.
        """
        cls._notify_existing_account(email)
        return User(
            id=uuid4(),
            full_name=data.full_name,
            email=email,
            country=data.country,
            role=role,
        )

    @staticmethod
    def _notify_existing_account(email: str) -> None:
        from accounts.tasks import send_registration_notice_task
        from config.celery_utils import enqueue_after_commit

        enqueue_after_commit(send_registration_notice_task, email)

    @staticmethod
    def deliver_existing_account_notice(email: str) -> None:
        # Signed up before but never verified: a notice telling them to sign in or reset
        # would be a dead end, so send the link that finishes the account.
        unverified = User.objects.filter(email=email, is_active=True, email_verified=False).first()
        if unverified is not None:
            PasswordResetService.deliver_account_setup(unverified)
            return

        try:
            send_text_mail(
                subject="You already have an AssetHive3D account",
                body=(
                    "Someone tried to sign up with this email address, which already has "
                    "an account.\n\n"
                    f"Sign in: {frontend_base_url()}/login\n"
                    "If you signed up with Google, use \"Sign in with Google\".\n\n"
                    "Forgot your password, or want one as well as Google?\n"
                    f"{frontend_base_url()}/forgot-password\n\n"
                    "If this was not you, you can ignore this message.\n"
                ),
                recipients=[email],
            )
        except Exception:
            dev_mail_logger.exception("registration_notice_failed")

    @classmethod
    def _get_customer_role(cls) -> Role:
        role, _ = Role.objects.get_or_create(
            role_name=cls.CUSTOMER_ROLE,
            defaults={"description": "Marketplace customer"},
        )
        return role


@dataclass(frozen=True)
class LoginData:
    email: str
    password: str


class AuthenticationService:
    ADMINISTRATOR_ROLE = "Administrator"
    # Signs in to the SEO console only (/console/seo, /api/v1/seo/). Like an administrator it
    # needs two-factor sign-in and gets the short, never-remembered console session.
    SEO_EDITOR_ROLE = "SEO Editor"

    @staticmethod
    def authenticate_user(data: LoginData) -> User:
        email = data.email.strip().lower()
        user = authenticate(username=email, password=data.password)

        if user is None:
            raise AuthenticationError(
                "Invalid email or password.",
                code="invalid_credentials",
            )

        return user

    @classmethod
    def authenticate_administrator(cls, data: LoginData) -> User:
        """Authenticate credentials and require an active Administrator role."""
        user = cls.authenticate_user(data)
        if not cls.is_administrator(user):
            raise AuthenticationError("Administrator access required.")
        return user

    @classmethod
    def authenticate_seo_editor(cls, data: LoginData) -> User:
        """Authenticate credentials and require an active SEO Editor role.

        Administrators sign in on the administrator page; they still open the SEO console.
        """
        user = cls.authenticate_user(data)
        if not cls.is_seo_editor(user):
            # The same answer as a wrong password: this page must not confirm other accounts.
            raise AuthenticationError("Invalid email or password.", code="invalid_credentials")
        return user

    @classmethod
    def authenticate_customer(cls, data: LoginData) -> User:
        """Authenticate credentials and require a non-staff (customer) account."""
        user = cls.authenticate_user(data)
        if cls.is_console_staff(user):
            # Same answer as a wrong password: the public login must not confirm a console
            # password from outside the IP allowlist, or skip the two-factor step.
            raise AuthenticationError(
                "Invalid email or password.",
                code="invalid_credentials",
            )
        if not user.email_verified:
            raise AuthenticationError(
                "Please verify your email address before signing in.",
                code="email_not_verified",
            )
        return user

    @classmethod
    def is_administrator(cls, user: User) -> bool:
        if user is None or not user.is_active:
            return False
        role = getattr(user, "role", None)
        return role is not None and role.role_name == cls.ADMINISTRATOR_ROLE

    @classmethod
    def is_seo_editor(cls, user: User) -> bool:
        if user is None or not user.is_active:
            return False
        role = getattr(user, "role", None)
        return role is not None and role.role_name == cls.SEO_EDITOR_ROLE

    @classmethod
    def is_console_staff(cls, user: User) -> bool:
        """Administrator or SEO Editor: the accounts that sign in to a console.

        They share the console session rules: two-factor sign-in, the session and idle limits,
        a session tied to its browser, and no customer or Google sign-in.
        """
        return cls.is_administrator(user) or cls.is_seo_editor(user)

    @classmethod
    def build_tokens(
        cls,
        user: User,
        *,
        auth_time: int | None = None,
        mfa: bool = False,
        session_id=None,
    ) -> dict[str, str]:
        """Issue a session. ``auth_time`` and ``session_id`` carry through refreshes."""
        refresh = VersionedRefreshToken.for_user(
            user, auth_time=auth_time, mfa=mfa, session_id=session_id
        )
        is_staff = cls.is_console_staff(user)
        if is_staff:
            refresh.cap_to_admin_session()
        return {
            "refresh": str(refresh),
            "access": access_token_with_version(refresh, admin=is_staff),
        }

    @staticmethod
    def bump_token_version(user: User) -> int:
        """Advance ``token_version`` on the in-memory user (caller must save)."""
        next_version = int(getattr(user, "token_version", 0) or 0) + 1
        user.token_version = next_version
        return next_version

    @classmethod
    @transaction.atomic
    def authenticate_google_customer(cls, id_token: str) -> User:
        """Verify a Google ID token and return (or create) a customer user."""
        client_id = getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", "").strip()
        if not client_id:
            raise AuthenticationError("Google sign-in is not configured.")

        try:
            from google.auth.transport import requests as google_requests
            from google.oauth2 import id_token as google_id_token

            payload = google_id_token.verify_oauth2_token(
                id_token,
                google_requests.Request(),
                audience=client_id,
                # Local Windows clocks are often a few seconds behind Google.
                clock_skew_in_seconds=60,
            )
        except ImportError as exc:
            raise AuthenticationError(
                "Google sign-in is temporarily unavailable."
            ) from exc
        except ValueError as exc:
            raise AuthenticationError("Invalid Google sign-in token.") from exc

        issuer = payload.get("iss")
        if issuer not in {"accounts.google.com", "https://accounts.google.com"}:
            raise AuthenticationError("Invalid Google sign-in token.")

        google_sub = str(payload.get("sub") or "").strip()
        email = str(payload.get("email") or "").strip().lower()
        if not google_sub or not email:
            raise AuthenticationError("Google account is missing required profile data.")

        if not payload.get("email_verified"):
            raise AuthenticationError("Google email address is not verified.")

        full_name = str(payload.get("name") or "").strip() or email.split("@")[0]
        picture = str(payload.get("picture") or "").strip()

        user = User.objects.select_for_update().select_related("role").filter(google_id=google_sub).first()
        if user is None:
            user = User.objects.select_for_update().select_related("role").filter(email=email).first()

        if user is not None:
            if not user.is_active:
                raise AuthenticationError("This account is inactive.")
            if cls.is_console_staff(user):
                # Like the password login: the public page must not name the account as a
                # console account or point anyone to a console sign-in.
                raise AuthenticationError("This Google account can't sign in here.")
            if user.google_id and user.google_id != google_sub:
                raise AuthenticationError(
                    "This email is already linked to a different Google account."
                )

            update_fields: list[str] = []
            if not user.email_verified:
                # The original registrant has never proved ownership of this inbox.
                # Google ownership must not activate a password chosen by that person.
                user.set_unusable_password()
                cls.bump_token_version(user)
                update_fields.extend(["password", "token_version"])
                cls.blacklist_all_refresh_tokens(user)
            if not user.google_id:
                user.google_id = google_sub
                update_fields.append("google_id")
            if not user.email_verified:
                user.email_verified = True
                update_fields.append("email_verified")
            if picture and not user.avatar:
                user.avatar = picture
                update_fields.append("avatar")
            if update_fields:
                update_fields.append("updated_at")
                user.save(update_fields=update_fields)
            return user

        role = RegistrationService._get_customer_role()
        user = User(
            email=email,
            full_name=full_name[:255],
            role=role,
            google_id=google_sub,
            email_verified=True,
            avatar=picture[:200] if picture else "",
        )
        user.set_unusable_password()
        user.save()
        UserProfile.objects.create(user=user)
        return user

    @staticmethod
    def blacklist_refresh_token(
        refresh_token: str,
        *,
        user: User | None = None,
    ) -> None:
        try:
            token = RefreshToken(refresh_token)
            if user is not None:
                token_user_id = token.payload.get("user_id")
                if str(token_user_id) != str(user.pk):
                    raise AuthenticationError("Invalid refresh token.")
            token.blacklist()
        except TokenError as exc:
            raise AuthenticationError("Invalid refresh token.") from exc

    @staticmethod
    def blacklist_all_refresh_tokens(user: User) -> None:
        """Invalidate every outstanding refresh token for the user (e.g. after password change)."""
        from accounts import sessions

        for outstanding in OutstandingToken.objects.filter(user_id=user.pk):
            BlacklistedToken.objects.get_or_create(token=outstanding)
        sessions.end_all_sessions(user)

    @staticmethod
    @transaction.atomic
    def change_password(user: User, current_password: str, new_password: str) -> None:
        # Authentication may have loaded this user before another security change.
        user = User.objects.select_for_update().get(pk=user.pk)
        if not user.is_active:
            raise AuthenticationError('Account is inactive.')
        if not user.email_verified:
            raise AuthenticationError(
                "Please verify your email address before changing your password.",
                code="email_not_verified",
            )

        if not user.check_password(current_password):
            raise AuthenticationError("Current password is incorrect.")

        if current_password == new_password:
            raise AuthenticationError(
                "New password must be different from the current password."
            )

        user.set_password(new_password)
        AuthenticationService.bump_token_version(user)
        user.save(update_fields=["password", "token_version", "updated_at"])
        AuthenticationService.blacklist_all_refresh_tokens(user)
        log_password_change(
            action="change_success",
            email=user.email,
            user_id=str(user.pk),
        )

        from accounts.tasks import send_password_changed_task
        from config.celery_utils import enqueue_after_commit

        enqueue_after_commit(send_password_changed_task, str(user.pk))

    @classmethod
    def deliver_password_changed(cls, user: User) -> None:
        """Notify the account owner that their password was changed."""
        if not user.is_active or not (user.email or "").strip():
            MailLogService.record_skipped(
                event_type="password_changed",
                reason="inactive_or_no_email",
                related_object_type="user",
                related_object_id=str(user.pk),
            )
            return

        reset_link = f"{frontend_base_url()}/forgot-password"
        subject = "Your AssetHive3D password was changed"
        body = (
            "Your account password was just changed.\n\n"
            "If you made this change, no further action is needed.\n"
            "If you did not, reset your password immediately:\n"
            f"{reset_link}\n"
        )
        log_id = MailLogService.record_queued(
            event_type="password_changed",
            recipients=[user.email],
            related_object_type="user",
            related_object_id=str(user.pk),
            subject=subject,
        )
        try:
            send_text_mail(
                subject=subject,
                body=body,
                recipients=[user.email],
            )
        except Exception as exc:
            MailLogService.mark_failed(log_id, str(exc))
            raise
        MailLogService.mark_sent(log_id)


class PasswordResetService:
    @classmethod
    def request_reset(cls, email: str) -> None:
        """Enqueue a reset email when the account exists. Always no-op-safe for unknowns."""
        normalized = email.strip().lower()
        log_password_reset(action="request", email=normalized)
        user = User.objects.filter(email=normalized, is_active=True).first()
        if user is None:
            return

        from accounts.tasks import send_password_reset_task
        from config.celery_utils import enqueue_after_commit

        enqueue_after_commit(send_password_reset_task, str(user.pk))

    @classmethod
    def deliver_reset(cls, user: User) -> None:
        """Build and send a password reset email. Raises on SMTP failure."""
        if not user.is_active or not (user.email or "").strip():
            MailLogService.record_skipped(
                event_type="password_reset",
                reason="inactive_or_no_email",
                related_object_type="user",
                related_object_id=str(user.pk),
            )
            return

        cls._send_account_link(
            user,
            event_type="password_reset",
            subject="Reset your AssetHive3D password",
            body=(
                "We received a request to reset your password.\n\n"
                f"Open this link to choose a new password:\n{cls._build_reset_link(user)}\n\n"
                "The link works once and expires in 15 minutes. If it has expired, ask for a new "
                "one on the sign-in page.\n\n"
                "If you did not request this, you can ignore this email."
            ),
        )

    @classmethod
    def deliver_account_setup(cls, user: User) -> None:
        """A second sign-up for an account that never verified.

        The mailbox owner chooses the password here instead of only confirming the address:
        whoever signed up first may have been someone else, and their password must not
        start working.
        """
        cls._send_account_link(
            user,
            event_type="account_setup",
            subject="Finish setting up your AssetHive3D account",
            body=(
                "You signed up with this email address, but it has not been verified yet.\n\n"
                "Open this link to choose your password and verify your email:\n"
                f"{cls._build_reset_link(user)}?setup=1\n\n"
                "The link works once and expires in 15 minutes. If it has expired, use "
                "\"Forgot password?\" on the sign-in page to get a new one.\n\n"
                "If you did not sign up, you can ignore this email."
            ),
        )

    @staticmethod
    def _build_reset_link(user: User) -> str:
        uid = urlsafe_base64_encode(force_bytes(str(user.pk)))
        token = password_reset_token_generator.make_token(user)
        return f"{frontend_base_url()}/reset-password/{uid}/{token}"

    @staticmethod
    def _send_account_link(user: User, *, event_type: str, subject: str, body: str) -> None:
        log_id = MailLogService.record_queued(
            event_type=event_type,
            recipients=[user.email],
            related_object_type="user",
            related_object_id=str(user.pk),
            subject=subject,
        )
        try:
            send_text_mail(
                subject=subject,
                body=body,
                recipients=[user.email],
            )
        except Exception as exc:
            MailLogService.mark_failed(log_id, str(exc))
            raise
        MailLogService.mark_sent(log_id)

    @classmethod
    @transaction.atomic
    def confirm_reset(
        cls,
        uid: str,
        token: str,
        new_password: str,
    ) -> bool:
        """Set the new password. Returns True when this also verified the email address."""
        user = cls._get_user_from_uid(uid, for_update=True)
        if user is None or not password_reset_token_generator.check_token(user, token):
            log_password_reset(action="confirm_failure", email=None)
            raise AuthenticationError("Invalid or expired password reset link.")

        # Checked only for a valid link, with the account, so the similarity rule compares
        # the password with this person's email and name. Raises ValidationError.
        validate_password(new_password, user)

        user.set_password(new_password)
        AuthenticationService.bump_token_version(user)
        user.save(update_fields=["password", "token_version", "updated_at"])
        AuthenticationService.blacklist_all_refresh_tokens(user)
        # Opening a link from the inbox proves the address, the same as a verification link.
        newly_verified = not user.email_verified
        if newly_verified:
            EmailVerificationService.mark_verified(user, action="confirm_by_password_reset")
        from accounts.tasks import send_password_changed_task
        from config.celery_utils import enqueue_after_commit

        enqueue_after_commit(send_password_changed_task, str(user.pk))
        log_password_reset(
            action="confirm_success",
            email=user.email,
            user_id=str(user.pk),
        )
        return newly_verified

    @staticmethod
    def _get_user_from_uid(uid: str, *, for_update: bool = False) -> User | None:
        """Resolve a urlsafe base64 user id. Invalid/truncated uids return None."""
        try:
            user_id = force_str(urlsafe_base64_decode(uid))
            queryset = User.objects.filter(pk=user_id, is_active=True)
            if for_update:
                queryset = queryset.select_for_update()
            return queryset.first()
        except (TypeError, ValueError, OverflowError, ValidationError):
            return None


class EmailVerificationService:
    @staticmethod
    def _frontend_base_url() -> str:
        return frontend_base_url()

    @staticmethod
    def _build_verification_link(user: User) -> str:
        uid = urlsafe_base64_encode(force_bytes(str(user.pk)))
        token = email_verification_token_generator.make_token(user)
        return (
            f"{EmailVerificationService._frontend_base_url()}"
            f"/verify-email/{uid}/{token}"
        )

    @classmethod
    def send_verification(cls, user: User) -> None:
        """Enqueue a verification email when the account is active and unverified."""
        if user.email_verified or not user.is_active:
            return

        from accounts.tasks import send_email_verification_task
        from config.celery_utils import enqueue_after_commit

        enqueue_after_commit(send_email_verification_task, str(user.pk))

    @classmethod
    def deliver_verification(cls, user: User) -> None:
        """Build and send a verification email. Raises on SMTP failure."""
        if user.email_verified or not user.is_active or not (user.email or "").strip():
            MailLogService.record_skipped(
                event_type="email_verification",
                reason="verified_inactive_or_no_email",
                related_object_type="user",
                related_object_id=str(user.pk),
            )
            return

        verification_link = cls._build_verification_link(user)
        subject = "Verify your AssetHive3D email"
        body = (
            "Thanks for registering.\n\n"
            f"Confirm your email address by opening this link:\n{verification_link}\n\n"
            "If you did not create this account, you can ignore this email."
        )
        log_id = MailLogService.record_queued(
            event_type="email_verification",
            recipients=[user.email],
            related_object_type="user",
            related_object_id=str(user.pk),
            subject=subject,
        )
        try:
            send_text_mail(
                subject=subject,
                body=body,
                recipients=[user.email],
            )
        except Exception as exc:
            MailLogService.mark_failed(log_id, str(exc))
            raise
        MailLogService.mark_sent(log_id)
        # Local DX: console EmailBackend already prints the message; this line
        # is easy to copy from `runserver` when SMTP is not configured.
        if settings.DEBUG:
            dev_mail_logger.warning(
                "EMAIL VERIFICATION LINK for %s:\n%s",
                user.email,
                verification_link,
            )

    @classmethod
    def resend_verification(cls, email: str) -> None:
        """Enqueue verification email when the account exists and is unverified."""
        normalized = email.strip().lower()
        log_email_verification(action="resend", email=normalized)
        user = User.objects.filter(
            email=normalized,
            is_active=True,
            email_verified=False,
        ).first()
        if user is None:
            return

        cls.send_verification(user)

    @classmethod
    @transaction.atomic
    def confirm_verification(cls, uid: str, token: str) -> tuple[User, bool]:
        """Returns the user, and True when this link is what verified the address."""
        user = PasswordResetService._get_user_from_uid(uid)
        if user is None:
            log_email_verification(action="confirm_failure", email=None)
            raise AuthenticationError("Invalid or expired email verification link.")

        if user.email_verified:
            log_email_verification(
                action="confirm_already_verified",
                email=user.email,
                user_id=str(user.pk),
            )
            return user, False

        if not email_verification_token_generator.check_token(user, token):
            log_email_verification(action="confirm_failure", email=user.email)
            raise AuthenticationError("Invalid or expired email verification link.")

        cls.mark_verified(user, action="confirm_success")
        return user, True

    @classmethod
    def mark_verified(cls, user: User, *, action: str = "mark_verified") -> User:
        """Mark an active user verified (confirm link, admin, or management command)."""
        if user.email_verified:
            return user
        user.email_verified = True
        user.save(update_fields=["email_verified", "updated_at"])
        log_email_verification(
            action=action,
            email=user.email,
            user_id=str(user.pk),
        )
        return user


@dataclass(frozen=True)
class ProfileUpdateData:
    full_name: str | None = None
    company_name: str | None = None
    website: str | None = None
    address: str | None = None
    city: str | None = None
    country: str | None = None


class ProfileService:
    @staticmethod
    def get_or_create_profile(user: User) -> UserProfile:
        profile, _ = UserProfile.objects.get_or_create(
            user=user,
            defaults={"country": user.country or ""},
        )
        return profile

    @classmethod
    @transaction.atomic
    def update_profile(cls, user: User, data: ProfileUpdateData) -> UserProfile:
        profile = cls.get_or_create_profile(user)
        user_updates = {
            field: value
            for field, value in (
                ("full_name", data.full_name),
            )
            if value is not None and getattr(user, field) != value
        }
        if user_updates:
            for field, value in user_updates.items():
                setattr(user, field, value)
            user.save(update_fields=[*user_updates.keys(), "updated_at"])

        updates = {
            field: value
            for field, value in (
                ("company_name", data.company_name),
                ("website", data.website),
                ("address", data.address),
                ("city", data.city),
                ("country", data.country),
            )
            if value is not None
        }

        if not updates:
            return profile

        for field, value in updates.items():
            setattr(profile, field, value)
        profile.save(update_fields=[*updates.keys(), "updated_at"])

        # Keep User.country aligned with the profile country when it changes.
        if "country" in updates and user.country != updates["country"]:
            user.country = updates["country"]
            user.save(update_fields=["country", "updated_at"])

        return profile

    @classmethod
    @transaction.atomic
    def update_avatar(cls, user: User, uploaded_file) -> UserProfile:
        validated = validate_avatar_upload(uploaded_file)
        previous_url = user.avatar or ""
        avatar_url = AvatarStorageService.save_avatar(
            user_id=str(user.id),
            uploaded=validated.file,
            extension=validated.extension,
        )
        user.avatar = avatar_url
        user.save(update_fields=["avatar", "updated_at"])
        AvatarStorageService.delete_if_managed(previous_url)
        return cls.get_or_create_profile(user)

    @classmethod
    @transaction.atomic
    def clear_avatar(cls, user: User) -> UserProfile:
        previous_url = user.avatar or ""
        if previous_url:
            user.avatar = ""
            user.save(update_fields=["avatar", "updated_at"])
            AvatarStorageService.delete_if_managed(previous_url)
        return cls.get_or_create_profile(user)
