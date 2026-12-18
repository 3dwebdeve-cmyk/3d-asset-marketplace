"""Security emails: new-device sign-ins, console sign-ins, two-factor changes.

Console emails go to administrators and SEO Editors. An SEO Editor's copy speaks of the SEO
console and the site owner, never of administrators.

A browser is identified by a random httpOnly cookie; only its SHA-256 is stored. An
account's first recorded device is saved silently, so existing users are not emailed
on their first sign-in after this feature ships.
"""

from __future__ import annotations

import hashlib
import secrets

from django.http import HttpRequest, HttpResponse
from django.utils import timezone

from accounts.auth_cookies import refresh_cookie_samesite, refresh_cookie_secure
from accounts.models import KnownDevice, User
from config.mail import frontend_base_url, safe_email_text, send_text_mail
from mail_log.services import MailLogService

DEVICE_COOKIE_NAME = "device_id"
DEVICE_COOKIE_PATH = "/api/v1/auth/"
DEVICE_COOKIE_MAX_AGE = 400 * 24 * 3600  # Browsers cap cookies at 400 days.


def _device_hash(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def _user_agent(request: HttpRequest) -> str:
    return safe_email_text(request.META.get("HTTP_USER_AGENT", ""))[:255]


def _device_cookie_value(request: HttpRequest) -> str:
    """The browser's device id, minted once per request when it has none yet."""
    raw = getattr(request, "_device_cookie_value", None)
    if raw is None:
        raw = str(request.COOKIES.get(DEVICE_COOKIE_NAME, "") or "")
        if len(raw) < 32:
            raw = secrets.token_urlsafe(32)
        request._device_cookie_value = raw
    return raw


def device_hash_for_request(request: HttpRequest) -> str:
    return _device_hash(_device_cookie_value(request))


def register_sign_in(request: HttpRequest, response: HttpResponse, user: User) -> None:
    """Record the browser and email the owner when it is new to an account with history."""
    raw = _device_cookie_value(request)
    device_hash = _device_hash(raw)
    user_agent = _user_agent(request)

    device = KnownDevice.objects.filter(user=user, device_hash=device_hash).first()
    if device is None:
        has_history = KnownDevice.objects.filter(user=user).exists()
        KnownDevice.objects.create(user=user, device_hash=device_hash, user_agent=user_agent)
        if has_history:
            from accounts.tasks import send_new_device_sign_in_task
            from config.celery_utils import enqueue_after_commit

            enqueue_after_commit(send_new_device_sign_in_task, str(user.pk), user_agent)
    else:
        device.save(update_fields=["last_seen_at"])

    response.set_cookie(
        DEVICE_COOKIE_NAME,
        raw,
        max_age=DEVICE_COOKIE_MAX_AGE,
        path=DEVICE_COOKIE_PATH,
        httponly=True,
        secure=refresh_cookie_secure(),
        samesite=refresh_cookie_samesite(),
    )


def notify_admin_sign_in(request: HttpRequest, user: User, *, method: str) -> None:
    from accounts.tasks import send_admin_sign_in_alert_task
    from config.celery_utils import enqueue_after_commit

    enqueue_after_commit(send_admin_sign_in_alert_task, str(user.pk), _user_agent(request), method)


def notify_admin_session_reused(user: User, *, user_agent: str, ip_address: str) -> None:
    from accounts.tasks import send_admin_session_reused_alert_task
    from config.celery_utils import enqueue_after_commit

    enqueue_after_commit(
        send_admin_session_reused_alert_task, str(user.pk), user_agent, ip_address
    )


def notify_admin_session_browser_changed(
    user: User, *, signed_in_browser: str, new_browser: str, ip_address: str
) -> None:
    from accounts.tasks import send_admin_session_browser_changed_alert_task
    from config.celery_utils import enqueue_after_commit

    enqueue_after_commit(
        send_admin_session_browser_changed_alert_task,
        str(user.pk),
        signed_in_browser,
        new_browser,
        ip_address,
    )


def notify_admin_session_ip_changed(
    user: User, *, previous_ip_address: str, ip_address: str, user_agent: str
) -> None:
    from accounts.tasks import send_admin_session_ip_changed_alert_task
    from config.celery_utils import enqueue_after_commit

    enqueue_after_commit(
        send_admin_session_ip_changed_alert_task,
        str(user.pk),
        previous_ip_address,
        ip_address,
        user_agent,
    )


def notify_mfa_enabled(user: User) -> None:
    from accounts.tasks import send_mfa_enabled_task
    from config.celery_utils import enqueue_after_commit

    enqueue_after_commit(send_mfa_enabled_task, str(user.pk))


def _deliver(user: User, *, event_type: str, subject: str, body: str) -> None:
    if not user.is_active or not (user.email or "").strip():
        MailLogService.record_skipped(
            event_type=event_type,
            reason="inactive_or_no_email",
            related_object_type="user",
            related_object_id=str(user.pk),
        )
        return
    log_id = MailLogService.record_queued(
        event_type=event_type,
        recipients=[user.email],
        related_object_type="user",
        related_object_id=str(user.pk),
        subject=subject,
    )
    try:
        send_text_mail(subject=subject, body=body, recipients=[user.email])
    except Exception as exc:
        MailLogService.mark_failed(log_id, str(exc))
        raise
    MailLogService.mark_sent(log_id)


def _is_seo_editor(user: User) -> bool:
    from accounts.services import AuthenticationService

    role = getattr(user, "role", None)
    return getattr(role, "role_name", None) == AuthenticationService.SEO_EDITOR_ROLE


def _account_kind(user: User) -> str:
    """How the email names the account: "administrator" or "SEO console"."""
    return "SEO console" if _is_seo_editor(user) else "administrator"


def _who_to_tell(user: User) -> str:
    return "the site owner" if _is_seo_editor(user) else "the other administrators"


def deliver_mfa_enrollment_code(user: User, code: str) -> None:
    kind = _account_kind(user)
    _deliver(
        user,
        event_type="mfa_enrollment_code",
        subject=f"Your {kind} two-factor setup code",
        body=(
            f"Someone entered your password on the {kind} sign-in page of "
            "AssetHive3D and asked to set up two-factor sign-in.\n\n"
            f"Setup code: {code}\n\n"
            "The code works once and expires in 15 minutes.\n"
            "If this was not you, do not use the code. Change your password now:\n"
            f"{frontend_base_url()}/forgot-password\n"
        ),
    )


def _when() -> str:
    return timezone.now().strftime("%Y-%m-%d %H:%M UTC")


def deliver_new_device_sign_in(user: User, user_agent: str) -> None:
    reset_link = f"{frontend_base_url()}/forgot-password"
    _deliver(
        user,
        event_type="new_device_sign_in",
        subject="New sign-in to your AssetHive3D account",
        body=(
            "Your account was just signed in to from a browser we have not seen before.\n\n"
            f"When: {_when()}\n"
            f"Browser: {safe_email_text(user_agent) or 'unknown'}\n\n"
            "If this was you, no action is needed.\n"
            "If it was not, reset your password now:\n"
            f"{reset_link}\n"
        ),
    )


def deliver_admin_sign_in_alert(user: User, user_agent: str, method: str) -> None:
    from accounts.mfa import remaining_recovery_codes

    kind = _account_kind(user)
    if _is_seo_editor(user):
        opening = "A sign-in to the AssetHive3D SEO console just completed.\n"
    else:
        opening = "An administrator sign-in to the AssetHive3D console just completed.\n"
    lines = [
        opening,
        f"Account: {user.email}",
        f"When: {_when()}",
        f"Browser: {safe_email_text(user_agent) or 'unknown'}",
    ]
    if method == "recovery_code":
        lines.append(
            f"Second factor: a recovery code ({remaining_recovery_codes(user)} left). "
            "Create new codes from the console if you are running low."
        )
    lines.append(
        f"\nIf this was not you, contact {_who_to_tell(user)} immediately so they can "
        "reset your password and two-factor sign-in."
    )
    _deliver(
        user,
        event_type="admin_sign_in",
        subject=f"{kind[0].upper()}{kind[1:]} sign-in to AssetHive3D",
        body="\n".join(lines) + "\n",
    )


def deliver_admin_session_reused_alert(user: User, user_agent: str, ip_address: str) -> None:
    kind = _account_kind(user)
    _deliver(
        user,
        event_type="admin_session_reused",
        subject=f"Your {kind} session was ended for safety",
        body=(
            f"Your AssetHive3D {kind} session was just ended, because the same "
            "sign-in was used from two browsers.\n\n"
            f"When: {_when()}\n"
            f"Browser that used the old sign-in: {safe_email_text(user_agent) or 'unknown'}\n"
            f"Network address: {safe_email_text(ip_address) or 'unknown'}\n\n"
            "Every browser using that session is now signed out. Sign in again with your "
            "password and authenticator code to continue.\n\n"
            "This can happen when a browser copies another browser's cookies (for example "
            "Microsoft Edge importing data from Chrome). If that does not explain it, "
            f"someone may have copied your sign-in: change your password and tell "
            f"{_who_to_tell(user)}.\n"
        ),
    )


def deliver_admin_session_browser_changed_alert(
    user: User, signed_in_browser: str, new_browser: str, ip_address: str
) -> None:
    kind = _account_kind(user)
    _deliver(
        user,
        event_type="admin_session_browser_changed",
        subject=f"Your {kind} session was ended: a different browser used it",
        body=(
            f"Your AssetHive3D {kind} session was just ended, because a "
            "different browser tried to use it.\n\n"
            f"When: {_when()}\n"
            f"Signed in with: {safe_email_text(signed_in_browser) or 'unknown'}\n"
            f"Tried to use it: {safe_email_text(new_browser) or 'unknown'}\n"
            f"Network address: {safe_email_text(ip_address) or 'unknown'}\n\n"
            "Every browser using that session is now signed out. Sign in again with your "
            "password and authenticator code to continue.\n\n"
            "This can happen when one browser copies another browser's cookies (for example "
            "Microsoft Edge importing data from Chrome). If that does not explain it, "
            f"someone may have copied your sign-in: change your password and tell "
            f"{_who_to_tell(user)}.\n"
        ),
    )


def deliver_admin_session_ip_changed_alert(
    user: User, previous_ip_address: str, ip_address: str, user_agent: str
) -> None:
    kind = _account_kind(user)
    if _is_seo_editor(user):
        advice = (
            "If you changed network (another Wi-Fi, a VPN, a phone hotspot), no action is "
            "needed. If not, change your password now and tell the site owner.\n"
        )
    else:
        advice = (
            "If you changed network (another Wi-Fi, a VPN, a phone hotspot), no action is "
            "needed. If not, open Console > Security, sign out the browsers you do not "
            "recognise, and change your password.\n"
        )
    _deliver(
        user,
        event_type="admin_session_ip_changed",
        subject=f"Your {kind} session is now used from a different network",
        body=(
            f"Your AssetHive3D {kind} session is now being used from a "
            "different network address.\n\n"
            f"When: {_when()}\n"
            f"Before: {safe_email_text(previous_ip_address) or 'unknown'}\n"
            f"Now: {safe_email_text(ip_address) or 'unknown'}\n"
            f"Browser: {safe_email_text(user_agent) or 'unknown'}\n\n"
            f"{advice}"
        ),
    )


def deliver_mfa_enabled(user: User) -> None:
    kind = _account_kind(user)
    _deliver(
        user,
        event_type="admin_mfa_enabled",
        subject=f"Two-factor sign-in was set up on your {kind} account",
        body=(
            "Two-factor sign-in was just set up on your AssetHive3D "
            f"{kind} account.\n\n"
            f"When: {_when()}\n\n"
            f"If you did not do this, someone has your password. Contact {_who_to_tell(user)} "
            "immediately so they can reset your account.\n"
        ),
    )
