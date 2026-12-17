"""Contact form email delivery.

Policy: email delivery failures never block a successful API response.
Emails are enqueued on Celery. Failures are logged. Sender name/email are
included so staff can reply.
"""

from __future__ import annotations

import logging
import base64
import re
import secrets
from io import BytesIO
from pathlib import PurePosixPath
from zipfile import ZipFile, ZIP_DEFLATED
from dataclasses import dataclass, field
from django.template.loader import render_to_string

from django.conf import settings
from rest_framework.exceptions import APIException


class ContactUnavailable(APIException):
    status_code = 503
    default_detail = "Contact delivery is not configured. Please try again later."

from accounts.models import User
from accounts.services import AuthenticationService
from config.celery_utils import enqueue_after_commit
from config.mail import render_text_email, safe_email_text, send_text_mail
from mail_log.services import MailLogService

logger = logging.getLogger("contact.notifications")


# The lines the Contact page adds above what the visitor typed (frontend contactSchema.ts).
_CONTACT_MESSAGE = re.compile(
    r"\ATopic: *(?P<topic>[^\r\n]+)\r?\n(?:Order number: *(?P<order>[^\r\n]*)\r?\n)?\r?\n(?P<text>.*)\Z",
    re.DOTALL,
)


def contact_message_rows(message: str) -> list[dict[str, str]]:
    """The topic, order number and text of a Contact page message; empty for anything else."""
    match = _CONTACT_MESSAGE.match(message.strip())
    if not match:
        return []
    rows = [{"label": "Topic", "value": match["topic"].strip()}]
    if match["order"] and match["order"].strip():
        rows.append({"label": "Order number", "value": match["order"].strip()})
    rows.append({"label": "Message", "value": match["text"].strip()})
    return rows


def project_detail_rows(message: str) -> list[dict[str, str]]:
    """Keep multiline values and URLs intact while separating known brief fields."""
    labels = (
        "Services", "Project", "Specifications", "Links", "Budget", "Delivery",
        "Company", "Purposes", "Output formats", "Delivery date",
        "NDA requested", "30% payment acknowledged", "Attached reference files",
        "Changes wanted", "Change details", "Needed by",
    )
    canonical = {label.lower(): label for label in labels}
    pattern = r"^(" + "|".join(re.escape(label) for label in labels) + r"): *"
    matches = list(re.finditer(pattern, message, flags=re.MULTILINE | re.IGNORECASE))
    if not matches:
        return [{"label": "Message", "value": message.strip()}]
    rows = []
    if message[:matches[0].start()].strip():
        rows.append({"label": "Message", "value": message[:matches[0].start()].strip()})
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(message)
        rows.append({"label": canonical[match.group(1).lower()], "value": message[match.end():end].strip() or "Not specified"})
    return rows


_REFERENCE_LINE = re.compile(r"^Reference:\s*([A-Za-z0-9-]{3,40})\s*$", re.MULTILINE)


def enquiry_subject(subject: str, name: str, message: str) -> str:
    """A subject unique to each enquiry, so Gmail does not stack them into one conversation.

    Uses the reference code the project forms show the visitor (first ``Reference:`` line),
    or a short random one for forms without it. Inputs must already be header-safe.
    """
    match = _REFERENCE_LINE.search(message)
    reference = match.group(1) if match else secrets.token_hex(3).upper()
    return f"Contact form: {subject[:120]} | {name[:60]} | #{reference}"


def reference_zip(attachments: list[dict[str, str]]) -> list[tuple[str, bytes, str]]:
    """Package references in memory, retaining every file with safe unique names."""
    if not attachments:
        return []
    buffer = BytesIO()
    used_names: set[str] = set()
    with ZipFile(buffer, "w", compression=ZIP_DEFLATED) as archive:
        for index, item in enumerate(attachments, start=1):
            name = PurePosixPath(item["name"].replace("\\", "/")).name
            if name in {"", ".", ".."}:
                name = f"reference-{index}"
            path = PurePosixPath(name)
            unique_name = name
            suffix = 2
            while unique_name.casefold() in used_names:
                unique_name = f"{path.stem} ({suffix}){path.suffix}"
                suffix += 1
            used_names.add(unique_name.casefold())
            archive.writestr(unique_name, base64.b64decode(item["content"], validate=True))
    return [("project-reference-files.zip", buffer.getvalue(), "application/zip")]


@dataclass(frozen=True)
class ContactSubmissionData:
    name: str
    email: str
    subject: str
    message: str
    attachments: list[dict[str, str]] = field(default_factory=list)
    # A "Customise this model / plugin" enquiry: the item's type, name, page link and picture.
    customise_item: dict[str, str] | None = None


class ContactService:
    SUCCESS_DETAIL = "Your enquiry has been received for delivery."

    @staticmethod
    def _safe_email_text(value: str) -> str:
        return safe_email_text(value)

    @classmethod
    def _configured_recipients(cls) -> list[str]:
        for setting_name in ("CONTACT_ADMIN_RECIPIENTS", "PROJECT_MESSAGE_ADMIN_RECIPIENTS"):
            raw = getattr(settings, setting_name, "") or ""
            recipients = [part.strip() for part in str(raw).split(",") if part.strip()]
            if recipients:
                return recipients
        return cls._active_administrator_emails()

    @staticmethod
    def _team_mail_account():
        """The enquiry's own mail account (CONTACT_SMTP_*), or (None, None) for the main service.

        Gmail only sends as the signed-in address, so that address is the sender; the visitor
        stays in Reply-To, so pressing Reply still answers them.
        """
        user = getattr(settings, "CONTACT_SMTP_USER", "")
        password = getattr(settings, "CONTACT_SMTP_PASSWORD", "")
        if not (user and password):
            return None, None
        from django.core.mail import get_connection

        connection = get_connection(
            "django.core.mail.backends.smtp.EmailBackend",
            host=settings.CONTACT_SMTP_HOST,
            port=settings.CONTACT_SMTP_PORT,
            username=user,
            password=password,
            use_tls=settings.CONTACT_SMTP_PORT != 465,
            use_ssl=settings.CONTACT_SMTP_PORT == 465,
            timeout=30,
        )
        return connection, f"AssetHive3D enquiries <{user}>"

    @classmethod
    def _active_administrator_emails(cls) -> list[str]:
        emails: list[str] = []
        seen: set[str] = set()
        admins = User.objects.filter(
            is_active=True,
            role__role_name=AuthenticationService.ADMINISTRATOR_ROLE,
        ).exclude(email="").order_by("email")
        for admin in admins.iterator():
            normalized = admin.email.strip().lower()
            if not normalized or normalized in seen:
                continue
            seen.add(normalized)
            emails.append(admin.email.strip())
        return emails

    @classmethod
    def submit(cls, data: ContactSubmissionData, *, honeypot_triggered: bool = False) -> str:
        if honeypot_triggered:
            logger.info("contact_form_honeypot_discarded")
            return cls.SUCCESS_DETAIL

        recipients = cls._configured_recipients()
        if not recipients:
            logger.warning("contact_form_email_skipped reason=no_admin_recipients")
            raise ContactUnavailable()

        from contact.tasks import send_contact_submission_task

        enqueue_after_commit(
            send_contact_submission_task,
            data.name,
            data.email,
            data.subject,
            data.message,
            data.attachments,
            data.customise_item,
        )
        return cls.SUCCESS_DETAIL

    @classmethod
    def deliver(cls, data: ContactSubmissionData) -> None:
        """Send contact email now. Raises on SMTP failure for Celery retries."""
        recipients = cls._configured_recipients()
        if not recipients:
            logger.warning("contact_form_email_skipped reason=no_admin_recipients")
            MailLogService.record_skipped(
                event_type="contact_submission",
                reason="no_admin_recipients",
                related_object_type="contact",
            )
            return

        safe_name = cls._safe_email_text(data.name)
        safe_subject = cls._safe_email_text(data.subject)
        safe_email = cls._safe_email_text(data.email)
        body = render_text_email(
            "contact/emails/submission.txt",
            {
                "sender_name": safe_name,
                "sender_email": safe_email,
                "subject": safe_subject,
                "message": data.message.strip(),
                "attachments": data.attachments,
                "item": data.customise_item,
            },
        )
        subject = enquiry_subject(safe_subject, safe_name, data.message)
        contact_rows = [] if data.customise_item else contact_message_rows(data.message)
        log_id = MailLogService.record_queued(
            event_type="contact_submission",
            recipients=recipients,
            related_object_type="contact",
            subject=subject,
        )
        message = dict(
            subject=subject,
            body=body,
            recipients=recipients,
            html_body=render_to_string("contact/emails/submission.html", {
                "sender_name": safe_name, "sender_email": safe_email,
                "subject": safe_subject, "message": data.message.strip(),
                "detail_rows": contact_rows or project_detail_rows(data.message),
                "is_contact_message": bool(contact_rows),
                "attachments": data.attachments,
                "item": data.customise_item,
            }),
            reply_to=[safe_email],
            attachments=reference_zip(data.attachments),
        )
        # The enquiry's own account first (when set), then the main email service: the enquiry
        # arrives while either one works. Only when both fail does the job retry later.
        routes = []
        connection, from_email = cls._team_mail_account()
        if connection is not None:
            routes.append(("own_account", connection, from_email))
            sender = settings.CONTACT_SMTP_USER.lower()
            if any(sender == r.lower() for r in recipients):
                logger.warning(
                    "contact_smtp_sends_to_itself: CONTACT_SMTP_USER is also a recipient; Gmail "
                    "may file it under Sent only. Use a different sending account."
                )
        routes.append(("main_service", None, None))
        errors: list[str] = []
        for via, route_connection, route_from in routes:
            try:
                send_text_mail(**message, from_email=route_from, connection=route_connection)
            except Exception as exc:
                errors.append(f"{via}: {exc}")
                logger.warning(
                    "contact_form_email_route_failed via=%s error=%s", via, type(exc).__name__
                )
                continue
            MailLogService.mark_sent(log_id)
            logger.info("contact_form_email_sent recipient_count=%s via=%s", len(recipients), via)
            from contact.tasks import send_customer_confirmation_task

            try:
                enqueue_after_commit(send_customer_confirmation_task, data.name, data.email)
            except Exception:
                logger.exception("contact_customer_confirmation_enqueue_failed")
            return
        MailLogService.mark_failed(log_id, " | ".join(errors))
        raise RuntimeError("Enquiry email failed on every route: " + " | ".join(errors))
