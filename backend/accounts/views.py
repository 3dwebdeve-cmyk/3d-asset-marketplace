import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed, NotFound, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import UntypedToken

from accounts.auth_cookies import (
    clear_refresh_cookie,
    clear_signup_cookie,
    get_refresh_from_request,
    get_remember_from_request,
    set_refresh_cookie,
    set_signup_cookie,
    signup_cookie_matches,
)
from accounts.admin_user_service import (
    AdminUserCreateData,
    AdminUserError,
    AdminUserService,
    AdminUserUpdateData,
)
from accounts.pagination import AdminUserPagination
from config.api_helpers import domain_error_response
from accounts.permissions import IsAdministrator
from accounts.serializers import (
    AccountDeletionConfirmSerializer,
    ActivityLogSerializer,
    AdminMfaConfirmSerializer,
    AdminMfaSetupSerializer,
    AdminMfaVerifySerializer,
    AdminRecoveryCodesSerializer,
    AdminSessionSerializer,
    AdminStepUpSerializer,
    AdminUserCreateSerializer,
    AdminUserResponseSerializer,
    AdminUserUpdateSerializer,
    AvatarUploadSerializer,
    ChangePasswordSerializer,
    EmailVerificationConfirmSerializer,
    EmailVerificationResendSerializer,
    GoogleLoginSerializer,
    LegalAcceptSerializer,
    LoginSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfileResponseSerializer,
    ProfileUpdateSerializer,
    RegisterSerializer,
    UserResponseSerializer,
)
from accounts.account_deletion import (
    AccountDataExportService,
    AccountDeletionError,
    AccountDeletionService,
)
from accounts.activity_service import ActivityLogService
from accounts.legal_service import LegalAcceptanceService
from accounts.security_log import log_admin_action, log_auth_failure
from accounts.services import (
    AuthenticationError,
    AuthenticationService,
    EmailVerificationService,
    LoginData,
    PasswordResetService,
    ProfileService,
)
from accounts import login_guard, mfa, refresh_reuse, session_binding, sessions, step_up
from accounts.security_notices import (
    deliver_mfa_enrollment_code,
    notify_admin_sign_in,
    notify_mfa_enabled,
    register_sign_in,
)
from accounts.tokens import admin_session_expired
from django.db import transaction
from accounts.throttles import (
    AccountDataExportRateThrottle,
    AccountDeletionConfirmRateThrottle,
    AccountDeletionRequestRateThrottle,
    AdminStepUpRateThrottle,
    AvatarUploadRateThrottle,
    ChangePasswordRateThrottle,
    EmailVerificationConfirmRateThrottle,
    EmailVerificationResendEmailRateThrottle,
    EmailVerificationResendRateThrottle,
    LegalAcceptRateThrottle,
    LoginRateThrottle,
    PasswordResetConfirmRateThrottle,
    PasswordResetEmailRateThrottle,
    PasswordResetRateThrottle,
    RegisterRateThrottle,
    TokenRefreshRateThrottle,
)


def _login_locked_response() -> Response:
    minutes = max(1, login_guard.retry_after_seconds() // 60)
    return Response(
        {
            "detail": (
                "Too many failed sign-in attempts for this account. "
                f"Please try again in {minutes} minutes."
            ),
            "code": "throttled",
        },
        status=status.HTTP_429_TOO_MANY_REQUESTS,
    )


def _issue_auth_response(
    user, *, remember: bool, mfa_passed: bool = False, request: Request | None = None
) -> Response:
    """Return access + user in JSON; refresh only via httpOnly cookie.

    Every sign-in opens a device session (``accounts.sessions``); only customers are limited.
    """
    is_admin = AuthenticationService.is_console_staff(user)
    session_id = sessions.start_session(user, request, limited=not is_admin).pk
    tokens = AuthenticationService.build_tokens(user, mfa=mfa_passed, session_id=session_id)
    response = Response(
        {
            "access": tokens["access"],
            "user": UserResponseSerializer(user).data,
        },
        status=status.HTTP_200_OK,
    )
    # A console session (administrator or SEO Editor) is never remembered: the cookie ends with
    # the browser session, whatever the sign-in form sent (see also the idle limit in
    # accounts.tokens).
    set_refresh_cookie(response, tokens["refresh"], remember=remember and not is_admin)
    return response


logger = logging.getLogger(__name__)


def _mfa_error(message: str, code: str = "mfa_invalid") -> Response:
    # 400, not 401: the browser has no session yet, so nothing should try a token refresh.
    return Response({"detail": message, "code": code}, status=status.HTTP_400_BAD_REQUEST)


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [RegisterRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        response_serializer = UserResponseSerializer(user)
        response = Response(response_serializer.data, status=status.HTTP_201_CREATED)
        # Set for an already registered email too (its id is random and matches no account),
        # so the answer does not say which emails have accounts.
        set_signup_cookie(response, user.pk)
        return response


class LegalDocumentsView(APIView):
    """Public current legal document versions (for register / checkout UIs)."""

    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request: Request) -> Response:
        return Response({"versions": LegalAcceptanceService.current_versions()})


class LegalAcceptView(APIView):
    """Record acceptance of current legal document versions for the auth user."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [LegalAcceptRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = LegalAcceptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        LegalAcceptanceService.record_acceptances(
            request.user,
            serializer.validated_data["accepted_legal"],
        )
        return Response(
            {
                "versions": LegalAcceptanceService.current_versions(),
                "accepted": True,
            },
            status=status.HTTP_200_OK,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        credentials = LoginData(
            email=serializer.validated_data["email"],
            password=serializer.validated_data["password"],
        )

        client_ip = LoginRateThrottle().get_ident(request)
        if login_guard.is_locked(credentials.email, client_ip):
            log_auth_failure(scope="customer_login_locked", email=credentials.email)
            return _login_locked_response()

        try:
            user = AuthenticationService.authenticate_customer(credentials)
        except AuthenticationError as exc:
            log_auth_failure(scope="customer_login", email=credentials.email)
            if exc.code == "invalid_credentials":
                login_guard.record_failure(credentials.email, client_ip)
            if exc.code == "email_not_verified":
                return Response(
                    {"detail": exc.message, "code": exc.code},
                    status=status.HTTP_403_FORBIDDEN,
                )
            raise AuthenticationFailed(exc.message) from exc

        login_guard.reset(credentials.email, client_ip)
        response = _issue_auth_response(
            user,
            remember=bool(serializer.validated_data.get("remember_me", True)),
            request=request,
        )
        register_sign_in(request, response, user)
        return response


class GoogleLoginView(APIView):
    """Exchange a Google ID token for marketplace customer JWTs."""

    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = GoogleLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            user = AuthenticationService.authenticate_google_customer(
                serializer.validated_data["id_token"]
            )
        except AuthenticationError as exc:
            log_auth_failure(scope="google_login", email=None)
            raise AuthenticationFailed(exc.message) from exc

        response = _issue_auth_response(
            user,
            remember=bool(serializer.validated_data.get("remember_me", True)),
            request=request,
        )
        register_sign_in(request, response, user)
        return response


def _send_enrollment_code(user) -> None:
    """Email the one-time code an un-enrolled administrator needs to start setup."""
    code = mfa.issue_enrollment_code(user)
    try:
        deliver_mfa_enrollment_code(user, code)
    except Exception:
        logger.exception("mfa_enrollment_code_email_failed")


def _log_console_sign_in(request: Request, user, *, console: str, method: str) -> None:
    """Activity log entry for a completed SEO console sign-in.

    Administrator sign-ins are already emailed to the administrator; SEO sign-ins are also
    listed in the console activity log, so administrators can see who worked in the SEO console.
    """
    if console != "seo":
        return
    log_admin_action(
        action="seo_sign_in",
        actor_id=str(user.pk),
        target_id=str(user.pk),
        metadata={"method": method, "ip": sessions.client_ip(request) or ""},
    )


class _ConsoleLoginView(APIView):
    """Password step of a console sign-in (administrator or SEO console).

    With ADMIN_MFA_REQUIRED (always on staging/production) this returns a short-lived
    ``mfa_token`` instead of a session; the code step issues the session.
    """

    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]
    console = "admin"

    def authenticate_credentials(self, credentials: LoginData):
        return AuthenticationService.authenticate_administrator(credentials)

    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        credentials = LoginData(
            email=serializer.validated_data["email"],
            password=serializer.validated_data["password"],
        )

        client_ip = LoginRateThrottle().get_ident(request)
        if login_guard.is_locked(credentials.email, client_ip):
            log_auth_failure(scope=f"{self.console}_login_locked", email=credentials.email)
            return _login_locked_response()

        try:
            user = self.authenticate_credentials(credentials)
        except AuthenticationError as exc:
            log_auth_failure(scope=f"{self.console}_login", email=credentials.email)
            if exc.code == "invalid_credentials":
                login_guard.record_failure(credentials.email, client_ip)
            raise AuthenticationFailed(exc.message) from exc

        if getattr(settings, "ADMIN_MFA_REQUIRED", True):
            # The password alone proves little: leave the failure counters alone so wrong
            # authenticator codes cannot be reset by re-entering the password. They are
            # cleared only after a correct code (AdminMfaVerifyView / AdminMfaConfirmView).
            enrolled = mfa.is_enrolled(user)
            if not enrolled:
                _send_enrollment_code(user)
            return Response(
                {
                    "mfa_required": True,
                    "setup_required": not enrolled,
                    "mfa_token": mfa.issue_mfa_token(user),
                },
                status=status.HTTP_200_OK,
            )
        login_guard.reset(credentials.email, client_ip)
        _log_console_sign_in(request, user, console=self.console, method="password")
        return _issue_auth_response(
            user,
            remember=bool(serializer.validated_data.get("remember_me", True)),
            request=request,
        )


class AdminLoginView(_ConsoleLoginView):
    """Password step of administrator sign-in."""

    console = "admin"


class SeoLoginView(_ConsoleLoginView):
    """Password step of SEO console sign-in. Only SEO Editor accounts pass.

    Under ``/api/v1/auth/seo/``, so the SEO office-IP lock (``SEO_CONSOLE_ALLOWED_IPS``)
    applies, not the administrator one.
    """

    console = "seo"

    def authenticate_credentials(self, credentials: LoginData):
        return AuthenticationService.authenticate_seo_editor(credentials)


class _AdminMfaStepView(APIView):
    """Shared checks for the code step of a console sign-in."""

    permission_classes = [AllowAny]
    throttle_classes = [LoginRateThrottle]
    console = "admin"

    def _allowed(self, user) -> bool:
        if self.console == "seo":
            return AuthenticationService.is_seo_editor(user)
        return AuthenticationService.is_administrator(user)

    def _pending_admin(self, token: str):
        user = mfa.user_from_mfa_token(token)
        if not self._allowed(user):
            raise mfa.MfaError("Your sign-in expired. Enter your email and password again.")
        return user


class AdminMfaSetupView(_AdminMfaStepView):
    """Start authenticator setup for an administrator who has none yet."""

    def post(self, request: Request) -> Response:
        serializer = AdminMfaSetupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            user = self._pending_admin(serializer.validated_data["mfa_token"])
        except mfa.MfaError as exc:
            return _mfa_error(str(exc), "mfa_expired")
        try:
            mfa.verify_enrollment_code(user, serializer.validated_data["enrollment_code"])
            secret, uri = mfa.start_enrollment(user)
        except mfa.MfaError as exc:
            log_auth_failure(scope=f"{self.console}_mfa_enrollment_code", email=user.email)
            return _mfa_error(str(exc))
        return Response({"secret": secret, "otpauth_uri": uri}, status=status.HTTP_200_OK)


class AdminMfaConfirmView(_AdminMfaStepView):
    """Finish setup with the first code; returns the session and the recovery codes."""

    def post(self, request: Request) -> Response:
        serializer = AdminMfaConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            user = self._pending_admin(serializer.validated_data["mfa_token"])
        except mfa.MfaError as exc:
            return _mfa_error(str(exc), "mfa_expired")

        client_ip = LoginRateThrottle().get_ident(request)
        if login_guard.is_locked(user.email, client_ip):
            return _login_locked_response()
        try:
            recovery_codes = mfa.confirm_enrollment(user, serializer.validated_data["code"])
        except mfa.MfaError as exc:
            login_guard.record_failure(user.email, client_ip)
            log_auth_failure(scope=f"{self.console}_mfa_setup", email=user.email)
            return _mfa_error(str(exc))

        login_guard.reset(user.email, client_ip)
        notify_mfa_enabled(user)
        notify_admin_sign_in(request, user, method="totp")
        _log_console_sign_in(request, user, console=self.console, method="totp")
        response = _issue_auth_response(
            user,
            remember=bool(serializer.validated_data.get("remember_me", True)),
            mfa_passed=True,
            # Records this browser and network on the session (accounts.session_binding).
            request=request,
        )
        response.data["recovery_codes"] = recovery_codes
        return response


class AdminMfaVerifyView(_AdminMfaStepView):
    """Code step of administrator sign-in: authenticator code or one recovery code."""

    def post(self, request: Request) -> Response:
        serializer = AdminMfaVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            user = self._pending_admin(serializer.validated_data["mfa_token"])
        except mfa.MfaError as exc:
            return _mfa_error(str(exc), "mfa_expired")

        client_ip = LoginRateThrottle().get_ident(request)
        if login_guard.is_locked(user.email, client_ip):
            return _login_locked_response()
        try:
            method = mfa.verify_second_factor(
                user,
                code=serializer.validated_data.get("code", ""),
                recovery_code=serializer.validated_data.get("recovery_code", ""),
            )
        except mfa.MfaError as exc:
            login_guard.record_failure(user.email, client_ip)
            log_auth_failure(scope=f"{self.console}_mfa_verify", email=user.email)
            return _mfa_error(str(exc))

        login_guard.reset(user.email, client_ip)
        notify_admin_sign_in(request, user, method=method)
        _log_console_sign_in(request, user, console=self.console, method=method)
        return _issue_auth_response(
            user,
            remember=bool(serializer.validated_data.get("remember_me", True)),
            mfa_passed=True,
            # Records this browser and network on the session (accounts.session_binding).
            request=request,
        )


class SeoMfaSetupView(AdminMfaSetupView):
    console = "seo"


class SeoMfaConfirmView(AdminMfaConfirmView):
    console = "seo"


class SeoMfaVerifyView(AdminMfaVerifyView):
    console = "seo"


class AdminRecoveryCodesView(APIView):
    """How many recovery codes are left, and a fresh set behind a current code."""

    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [ChangePasswordRateThrottle]

    def get(self, request: Request) -> Response:
        return Response(
            {
                "enrolled": mfa.is_enrolled(request.user),
                "remaining": mfa.remaining_recovery_codes(request.user),
            }
        )

    def post(self, request: Request) -> Response:
        serializer = AdminRecoveryCodesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        # A stolen access token must not be able to guess authenticator codes forever.
        client_ip = ChangePasswordRateThrottle().get_ident(request)
        if login_guard.is_locked(request.user.email, client_ip):
            return _login_locked_response()
        try:
            mfa.verify_second_factor(request.user, code=serializer.validated_data["code"])
        except mfa.MfaError as exc:
            login_guard.record_failure(request.user.email, client_ip)
            log_auth_failure(scope="admin_recovery_codes", email=request.user.email)
            return _mfa_error(str(exc))
        log_admin_action(
            action="mfa_recovery_codes_replaced",
            actor_id=str(request.user.pk),
            target_id=str(request.user.pk),
        )
        return Response({"recovery_codes": mfa.replace_recovery_codes(request.user)})


class AdminStepUpView(APIView):
    """A fresh authenticator code before dangerous console actions (``accounts.step_up``).

    A correct code, or one recovery code, opens a short window on this administrator's
    session. Wrong codes count toward the same lockout as sign-in.
    """

    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminStepUpRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = AdminStepUpSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not sessions.is_active(step_up.session_id(request), request.user):
            # Checked before the code, so a code is never spent on a session that cannot use it.
            return Response(
                {"detail": "Your session has ended. Please sign in again.", "code": "session_ended"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        client_ip = AdminStepUpRateThrottle().get_ident(request)
        if login_guard.is_locked(request.user.email, client_ip):
            return _login_locked_response()
        try:
            method = mfa.verify_second_factor(
                request.user,
                code=serializer.validated_data.get("code", ""),
                recovery_code=serializer.validated_data.get("recovery_code", ""),
            )
        except mfa.MfaError as exc:
            login_guard.record_failure(request.user.email, client_ip)
            log_auth_failure(scope="admin_step_up", email=request.user.email)
            return _mfa_error(str(exc))

        until = step_up.grant(request)
        if until is None:
            # The session ended while the code was being checked.
            return Response(
                {"detail": "Your session has ended. Please sign in again.", "code": "session_ended"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        log_admin_action(
            action="admin_step_up",
            actor_id=str(request.user.pk),
            target_id=step_up.session_id(request),
            metadata={"method": method},
        )
        return Response(
            {"step_up_until": until.isoformat(), "expires_in": step_up.window_seconds()},
            status=status.HTTP_200_OK,
        )


class AdminSessionListView(APIView):
    """The current administrator's signed-in browsers (Console -> Security)."""

    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request: Request) -> Response:
        serializer = AdminSessionSerializer(
            sessions.active_sessions(request.user),
            many=True,
            context={"current_session_id": step_up.session_id(request)},
        )
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)


def _current_session_response() -> Response:
    return Response(
        {
            "detail": "This is the browser you are using. Use Sign out instead.",
            "code": "current_session",
        },
        status=status.HTTP_400_BAD_REQUEST,
    )


class AdminSessionDetailView(APIView):
    """Sign out one of the current administrator's other browsers.

    Asks for a fresh authenticator code, so a copied session cannot sign the real
    administrator out of their own browsers.
    """

    permission_classes = [IsAuthenticated, IsAdministrator, step_up.RequiresAdminStepUp]

    def delete(self, request: Request, session_id) -> Response:
        if str(session_id) == step_up.session_id(request):
            return _current_session_response()
        if not sessions.end_user_session(
            session_id, request.user, reason=sessions.REASON_SIGNED_OUT_REMOTELY
        ):
            raise NotFound("That browser is not signed in.")
        log_admin_action(
            action="admin_session_signed_out",
            actor_id=str(request.user.pk),
            target_id=str(session_id),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminSessionSignOutOthersView(APIView):
    """Sign out every browser of the current administrator except this one."""

    permission_classes = [IsAuthenticated, IsAdministrator, step_up.RequiresAdminStepUp]

    def post(self, request: Request) -> Response:
        current = step_up.session_id(request)
        if not sessions.is_active(current, request.user):
            return Response(
                {"detail": "Your session has ended. Please sign in again.", "code": "session_ended"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        ended = sessions.end_other_sessions(
            request.user, keep_session_id=current, reason=sessions.REASON_SIGNED_OUT_REMOTELY
        )
        log_admin_action(
            action="admin_sessions_signed_out_others",
            actor_id=str(request.user.pk),
            target_id=current,
            metadata={"signed_out": ended},
        )
        return Response({"signed_out": ended}, status=status.HTTP_200_OK)


class CurrentUserView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        serializer = UserResponseSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)


class AdminCurrentUserView(APIView):
    """Administrator-only session probe for the React admin shell."""

    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request: Request) -> Response:
        serializer = UserResponseSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)


def _unverified_claims(raw: str) -> dict:
    """Claims of a refresh token that blacklist_refresh_token has already verified."""
    try:
        return UntypedToken(raw, verify=False).payload
    except TokenError:
        return {}


def _request_user(request: Request):
    """The user named by a valid access header, else None. A stale header must not block sign-out."""
    try:
        user = request.user
    except AuthenticationFailed:
        return None
    return user if user.is_authenticated else None


def _signed_refresh_claims(raw: str) -> dict:
    """Claims of a refresh token whose signature and expiry check out, blacklisted or not.

    A token can be blacklisted only because a renewal running at the same moment replaced it;
    the session behind it is then still live and must still be ended by sign-out.
    """
    from rest_framework_simplejwt.exceptions import TokenBackendError
    from rest_framework_simplejwt.settings import api_settings
    from rest_framework_simplejwt.state import token_backend

    try:
        payload = token_backend.decode(raw, verify=True)
    except TokenBackendError:
        return {}
    return payload if payload.get(api_settings.TOKEN_TYPE_CLAIM) == "refresh" else {}


def _end_device_session(user_id, session_id) -> None:
    """Revoke one session. A console user (administrator or SEO Editor) is signed out everywhere."""
    user = get_user_model().objects.filter(pk=user_id).first()
    if user is None:
        return
    if AuthenticationService.is_console_staff(user):
        AuthenticationService.blacklist_all_refresh_tokens(user)  # also ends every session
    else:
        sessions.end_session(session_id)


class LogoutView(APIView):
    """Blacklist the refresh cookie, end its session and clear the cookies.

    The session always ends, even when the cookie's token was just replaced by a renewal
    running at the same moment, or the cookie is missing but a valid access header says
    who is signing out. Before this, both cases left the session (and, for an
    administrator, every other browser) signed in.
    """

    permission_classes = [AllowAny]
    # DRF authenticates and throttles before post() runs, and both reject a stale access
    # header, which would stop the cookie from being revoked. post() reads the user itself.
    throttle_classes = ()

    def perform_authentication(self, request: Request) -> None:
        pass

    def post(self, request: Request) -> Response:
        response = Response(status=status.HTTP_204_NO_CONTENT)
        user = _request_user(request)
        refresh = get_refresh_from_request(request)
        if refresh:
            try:
                AuthenticationService.blacklist_refresh_token(refresh, user=user)
            except AuthenticationError as exc:
                claims = _signed_refresh_claims(refresh)
                if claims and (user is None or str(claims.get("user_id")) == str(user.pk)):
                    # Genuine, only already replaced: end the session it belongs to.
                    _end_device_session(claims.get("user_id"), claims.get("sid"))
                else:
                    # Unreadable, expired or another account's token.
                    response = Response(
                        {"detail": exc.message}, status=status.HTTP_401_UNAUTHORIZED
                    )
            else:
                claims = _unverified_claims(refresh)
                _end_device_session(claims.get("user_id"), claims.get("sid"))
        if user is not None:
            # The access header proves who is signing out: end its session too, so sign-out
            # works without the cookie (and never leaves the caller's own session running).
            access_sid = request.auth.get("sid") if request.auth is not None else None
            _end_device_session(user.pk, access_sid)
        clear_refresh_cookie(response)
        return response


def _session_ended_response(session_id) -> Response:
    """401 for a device whose session ended; ``session_replaced`` means another device took it."""
    replaced = sessions.revoked_reason(session_id) == sessions.REASON_REPLACED
    response = Response(
        {
            "detail": (
                "You were signed out because your account was signed in on another device."
                if replaced
                else "Your session has ended. Please sign in again."
            ),
            "code": "session_replaced" if replaced else "session_ended",
        },
        status=status.HTTP_401_UNAUTHORIZED,
    )
    clear_refresh_cookie(response)
    return response


class CookieTokenRefreshView(APIView):
    """Rotate refresh from httpOnly cookie; return access only."""

    # The cookie is the credential. A stale Bearer header from a signed-out device must not
    # turn the reply into a generic 401 before the view can say why the session ended.
    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [TokenRefreshRateThrottle]

    def get_authenticate_header(self, request: Request) -> str:
        # With no authenticators DRF would downgrade AuthenticationFailed to 403; keep 401.
        return 'Bearer realm="api"'

    def post(self, request: Request) -> Response:
        from rest_framework_simplejwt.exceptions import TokenError
        from rest_framework_simplejwt.tokens import RefreshToken

        from accounts.models import User

        raw = get_refresh_from_request(request)
        if not raw:
            raise AuthenticationFailed("Refresh token cookie is missing.")

        remember = get_remember_from_request(request)

        try:
            old_refresh = RefreshToken(raw)
            user_id = old_refresh.payload.get("user_id")
            try:
                user = User.objects.get(pk=user_id)
            except User.DoesNotExist as exc:
                raise AuthenticationFailed("Invalid refresh token.") from exc
            if not user.is_active:
                raise AuthenticationFailed("Invalid refresh token.")

            try:
                refresh_tv = int(old_refresh.payload.get("tv", 0) or 0)
            except (TypeError, ValueError) as exc:
                raise TokenError("Token is invalid or expired") from exc
            if refresh_tv != int(getattr(user, "token_version", 0) or 0):
                raise TokenError("Token is invalid or expired")

            auth_time = old_refresh.payload.get("auth_time")
            mfa_passed = bool(old_refresh.payload.get("mfa"))
            # Administrators and SEO Editors share the console session rules.
            is_admin = AuthenticationService.is_console_staff(user)
            if is_admin and (
                admin_session_expired(auth_time)
                or (getattr(settings, "ADMIN_MFA_REQUIRED", True) and not mfa_passed)
            ):
                raise TokenError("Administrator session expired")

            session_id = old_refresh.payload.get("sid")
            if session_id and not sessions.is_active(session_id, user):
                return _session_ended_response(session_id)
            if is_admin and session_id:
                # A different browser presenting this session ends it (accounts.session_binding).
                ended_session = session_binding.check_refresh(session_id, user, request)
                if ended_session:
                    return _session_ended_response(ended_session)

            # Recheck token validity after obtaining the account lock. Concurrent
            # requests must not both consume the same refresh token.
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=user.pk)
                old_refresh = RefreshToken(raw)
                if not user.is_active or refresh_tv != user.token_version:
                    raise TokenError("Token is invalid or expired")
                old_refresh.blacklist()
                if not session_id:
                    # Signed in before device sessions existed: open one now.
                    session_id = sessions.start_session(user, request, limited=not is_admin).pk
                tokens = AuthenticationService.build_tokens(
                    user,
                    auth_time=int(auth_time) if auth_time is not None else None,
                    mfa=mfa_passed,
                    session_id=session_id,
                )
            if session_id:
                sessions.touch(session_id)
        except TokenError as exc:
            already_rotated = "blacklist" in str(exc).lower()
            if already_rotated:
                # An administrator cookie used again after its rotation is a copied cookie:
                # end the session for every browser holding it (accounts.refresh_reuse).
                ended_session = refresh_reuse.end_session_if_reused(raw, request)
                if ended_session:
                    return _session_ended_response(ended_session)
            response = Response(
                {"detail": "Token is invalid or expired", "code": "token_not_valid"},
                status=status.HTTP_401_UNAUTHORIZED,
            )
            # An already-rotated token is rejected, but deleting the cookie here
            # races the successful rotation's Set-Cookie and signs the buyer out
            # when checkout returns from Stripe. Expired or malformed tokens
            # still clear the dead cookie.
            if not already_rotated:
                clear_refresh_cookie(response)
            return response

        response = Response({"access": tokens["access"]}, status=status.HTTP_200_OK)
        # Never remembered for an administrator, even if an older sign-in left the remember cookie.
        set_refresh_cookie(response, tokens["refresh"], remember=remember and not is_admin)
        return response


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ChangePasswordRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = ChangePasswordSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)

        # A stolen access token must not be able to guess the current password forever.
        client_ip = ChangePasswordRateThrottle().get_ident(request)
        if login_guard.is_locked(request.user.email, client_ip):
            return _login_locked_response()
        try:
            AuthenticationService.change_password(
                request.user,
                current_password=serializer.validated_data["current_password"],
                new_password=serializer.validated_data["new_password"],
            )
        except AuthenticationError as exc:
            if exc.code == "email_not_verified":
                return Response(
                    {"detail": exc.message, "code": exc.code},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if "Current password" in exc.message:
                login_guard.record_failure(request.user.email, client_ip)
                log_auth_failure(scope="change_password", email=request.user.email)
                return Response(
                    {"current_password": [exc.message]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(
                {"new_password": [exc.message]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_refresh_cookie(response)
        return response


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle, PasswordResetEmailRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        PasswordResetService.request_reset(serializer.validated_data["email"])
        # Always succeed to avoid account enumeration.
        return Response(
            {
                "detail": (
                    "If an account exists for that email, "
                    "password reset instructions have been sent."
                )
            },
            status=status.HTTP_200_OK,
        )


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetConfirmRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            newly_verified = PasswordResetService.confirm_reset(
                uid=serializer.validated_data["uid"],
                token=serializer.validated_data["token"],
                new_password=serializer.validated_data["new_password"],
            )
        except AuthenticationError as exc:
            return Response(
                {"detail": exc.message},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except DjangoValidationError as exc:
            # Same shape as a form error, so the page shows it under the password field.
            raise ValidationError({"new_password": list(exc.messages)}) from exc

        detail = (
            "Your email is verified. You can now sign in with your new password."
            if newly_verified
            else "Password has been reset. You can sign in with your new password."
        )
        response = Response(
            {"detail": detail},
            status=status.HTTP_200_OK,
        )
        clear_refresh_cookie(response)
        return response


class EmailVerificationResendView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [
        EmailVerificationResendRateThrottle,
        EmailVerificationResendEmailRateThrottle,
    ]

    def post(self, request: Request) -> Response:
        serializer = EmailVerificationResendSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        EmailVerificationService.resend_verification(serializer.validated_data["email"])
        return Response(
            {
                "detail": (
                    "If an unverified account exists for that email, "
                    "a verification link has been sent."
                )
            },
            status=status.HTTP_200_OK,
        )


class EmailVerificationConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [EmailVerificationConfirmRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = EmailVerificationConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            user, newly_verified = EmailVerificationService.confirm_verification(
                uid=serializer.validated_data["uid"],
                token=serializer.validated_data["token"],
            )
        except AuthenticationError as exc:
            return Response(
                {"detail": exc.message, "code": exc.code},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Signed in only when the link was just used and this browser did the sign-up: the
        # link alone signs nobody in, and a stranger's sign-up gets no session from it.
        if (
            newly_verified
            and signup_cookie_matches(request, user.pk)
            and not AuthenticationService.is_console_staff(user)
        ):
            response = _issue_auth_response(user, remember=True, request=request)
            response.data["detail"] = "Your email is verified. You are signed in."
            clear_signup_cookie(response)
            register_sign_in(request, response, user)
            return response

        return Response(
            {
                "detail": (
                    "Your email has been verified. You can now sign in to your account."
                )
            },
            status=status.HTTP_200_OK,
        )


class ProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        profile = ProfileService.get_or_create_profile(request.user)
        serializer = ProfileResponseSerializer(profile)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def patch(self, request: Request) -> Response:
        profile = ProfileService.get_or_create_profile(request.user)
        serializer = ProfileUpdateSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated_profile = serializer.save()
        response_serializer = ProfileResponseSerializer(updated_profile)
        return Response(response_serializer.data, status=status.HTTP_200_OK)


class AvatarUploadView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [AvatarUploadRateThrottle]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request) -> Response:
        serializer = AvatarUploadSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        profile = serializer.save()
        response_serializer = ProfileResponseSerializer(profile)
        return Response(response_serializer.data, status=status.HTTP_200_OK)

    def delete(self, request: Request) -> Response:
        profile = ProfileService.clear_avatar(request.user)
        response_serializer = ProfileResponseSerializer(profile)
        return Response(response_serializer.data, status=status.HTTP_200_OK)


def _account_deletion_error(exc: AccountDeletionError) -> Response:
    return Response(
        {"detail": exc.message, "code": exc.code},
        status=status.HTTP_400_BAD_REQUEST,
    )


class AccountDeletionRequestView(APIView):
    """Email the signed-in buyer a link that deletes their account."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [AccountDeletionRequestRateThrottle]

    def post(self, request: Request) -> Response:
        try:
            AccountDeletionService.request(request.user)
        except AccountDeletionError as exc:
            return _account_deletion_error(exc)
        return Response(
            {
                "detail": (
                    "We emailed you a link to confirm. Your account is deleted only when you "
                    "open it. The link expires in 1 hour."
                )
            },
            status=status.HTTP_202_ACCEPTED,
        )


class AccountDeletionConfirmView(APIView):
    """Open from the emailed link. The link proves the request, so no sign-in is needed."""

    permission_classes = [AllowAny]
    throttle_classes = [AccountDeletionConfirmRateThrottle]

    def post(self, request: Request) -> Response:
        serializer = AccountDeletionConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            AccountDeletionService.confirm(serializer.validated_data["token"])
        except AccountDeletionError as exc:
            return _account_deletion_error(exc)
        response = Response(
            {"detail": "Your account has been deleted."},
            status=status.HTTP_200_OK,
        )
        clear_refresh_cookie(response)
        return response


class AccountDataExportView(APIView):
    """Download everything the site holds about the signed-in buyer, as a JSON file."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [AccountDataExportRateThrottle]

    def get(self, request: Request) -> Response:
        from django.utils import timezone

        data = AccountDataExportService.build(request.user)
        filename = f"assethive3d-my-data-{timezone.now():%Y-%m-%d}.json"
        response = Response(data, status=status.HTTP_200_OK)
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


def _admin_user_error_response(exc: AdminUserError) -> Response:
    return domain_error_response(exc, default_code="admin_user_error")


class AdminUserListCreateView(APIView):
    # Creating an account (it may be another administrator) asks for a fresh code.
    permission_classes = [IsAuthenticated, IsAdministrator, step_up.RequiresAdminStepUp]
    pagination_class = AdminUserPagination

    def get(self, request: Request) -> Response:
        role_name = request.query_params.get("role") or None
        if role_name and role_name not in AdminUserService.ALLOWED_ROLES:
            raise ValidationError({"role": ["Invalid role filter."]})

        search = request.query_params.get("search") or None
        is_active_param = request.query_params.get("is_active")
        is_active: bool | None = None
        if is_active_param is not None:
            normalized = is_active_param.strip().lower()
            if normalized in {"true", "1"}:
                is_active = True
            elif normalized in {"false", "0"}:
                is_active = False
            else:
                raise ValidationError({"is_active": ["Must be true or false."]})

        queryset = AdminUserService.list_users(
            role_name=role_name,
            is_active=is_active,
            search=search,
        )
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = AdminUserResponseSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request: Request) -> Response:
        serializer = AdminUserCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            user = AdminUserService.create_user(
                AdminUserCreateData(
                    full_name=serializer.validated_data["full_name"],
                    email=serializer.validated_data["email"],
                    password=serializer.validated_data["password"],
                    role_name=serializer.validated_data["role"],
                    country=serializer.validated_data.get("country", ""),
                )
            )
        except AdminUserError as exc:
            return _admin_user_error_response(exc)

        log_admin_action(
            action="user_create",
            actor_id=str(request.user.pk),
            target_id=str(user.pk),
        )
        return Response(
            AdminUserResponseSerializer(user).data,
            status=status.HTTP_201_CREATED,
        )


def _changes_account_access(target, validated: dict) -> bool:
    """True when the update changes the role, active status or email verification.

    Those decide what the account can do. The console form sends every field on each save, so
    a value equal to the current one is not a change; name and country edits never ask.
    """
    role = validated.get("role")
    if role is not None and role != getattr(getattr(target, "role", None), "role_name", None):
        return True
    return any(
        validated.get(field) is not None and validated[field] != getattr(target, field)
        for field in ("is_active", "email_verified")
    )


class AdminUserDetailView(APIView):
    # Deactivating asks for a fresh code; an update asks only when it changes access (patch()).
    permission_classes = [IsAuthenticated, IsAdministrator, step_up.RequiresAdminStepUp]
    step_up_methods = frozenset({"DELETE"})

    def get(self, request: Request, user_id) -> Response:
        try:
            user = AdminUserService.get_user(user_id)
        except AdminUserError as exc:
            raise NotFound(exc.message) from exc

        return Response(
            AdminUserResponseSerializer(user).data,
            status=status.HTTP_200_OK,
        )

    def patch(self, request: Request, user_id) -> Response:
        try:
            target = AdminUserService.get_user(user_id)
        except AdminUserError as exc:
            raise NotFound(exc.message) from exc

        serializer = AdminUserUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if _changes_account_access(target, serializer.validated_data):
            step_up.require(request)

        try:
            user = AdminUserService.update_user(
                actor=request.user,
                target=target,
                data=AdminUserUpdateData(
                    full_name=serializer.validated_data.get("full_name"),
                    country=serializer.validated_data.get("country"),
                    role_name=serializer.validated_data.get("role"),
                    is_active=serializer.validated_data.get("is_active"),
                    email_verified=serializer.validated_data.get("email_verified"),
                ),
            )
        except AdminUserError as exc:
            return _admin_user_error_response(exc)

        log_admin_action(
            action="user_update",
            actor_id=str(request.user.pk),
            target_id=str(user.pk),
        )
        return Response(
            AdminUserResponseSerializer(user).data,
            status=status.HTTP_200_OK,
        )

    def delete(self, request: Request, user_id) -> Response:
        try:
            target = AdminUserService.get_user(user_id)
        except AdminUserError as exc:
            raise NotFound(exc.message) from exc

        try:
            user = AdminUserService.deactivate_user(
                actor=request.user,
                target=target,
            )
        except AdminUserError as exc:
            return _admin_user_error_response(exc)

        log_admin_action(
            action="user_deactivate",
            actor_id=str(request.user.pk),
            target_id=str(user.pk),
        )
        return Response(
            AdminUserResponseSerializer(user).data,
            status=status.HTTP_200_OK,
        )


class AdminActivityLogListView(APIView):
    """Paginated durable admin audit trail."""

    permission_classes = [IsAuthenticated, IsAdministrator]
    pagination_class = AdminUserPagination

    def get(self, request: Request) -> Response:
        action = request.query_params.get("action") or None
        target_id = request.query_params.get("target_id") or None
        actor_param = request.query_params.get("actor_id")
        actor_id = None
        if actor_param:
            try:
                from uuid import UUID

                actor_id = UUID(str(actor_param))
            except (TypeError, ValueError) as exc:
                raise ValidationError({"actor_id": ["Must be a valid UUID."]}) from exc

        queryset = ActivityLogService.list_logs(
            action=action,
            actor_id=actor_id,
            target_id=target_id,
        )
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = ActivityLogSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)
