"""Celery tasks for contact form email delivery."""

from __future__ import annotations

import logging

from celery import shared_task

logger = logging.getLogger("contact.tasks")


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=600,
    retry_jitter=True,
    max_retries=5,
    queue="email",
    name="contact.send_submission",
)
def send_contact_submission_task(
    self,
    name: str,
    email: str,
    subject: str,
    message: str,
    attachments: list[dict[str, str]] | None = None,
    customise_item: dict[str, str] | None = None,
) -> None:
    """Deliver a contact-form email to configured admins. Retries on SMTP failure."""
    from contact.services import ContactService, ContactSubmissionData

    ContactService.deliver(
        ContactSubmissionData(
            name=name,
            email=email,
            subject=subject,
            message=message,
            attachments=attachments or [],
            customise_item=customise_item,
        )
    )


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=600,
    retry_jitter=True,
    max_retries=5,
    queue="email",
    name="contact.send_acknowledgement",
)
def send_contact_acknowledgement_task(self, email: str) -> None:
    """Retired: visitors no longer get a "we received your enquiry" email.

    Kept registered only so jobs queued before the change finish without sending anything.
    """
    logger.info("contact_acknowledgement_skipped reason=retired")


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=600,
    retry_jitter=True,
    max_retries=5,
    queue="email",
    name="contact.send_customer_confirmation",
)
def send_customer_confirmation_task(self, name: str, email: str) -> None:
    """Confirm an enquiry only after its team email was delivered."""
    from config.mail import render_text_email, safe_email_text, send_text_mail

    send_text_mail(
        subject="We received your enquiry | AssetHive3D",
        body=render_text_email(
            "contact/emails/customer_confirmation.txt",
            {"name": safe_email_text(name)},
        ),
        recipients=[email],
    )
