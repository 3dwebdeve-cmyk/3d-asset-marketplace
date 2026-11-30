"""Checks that an email address someone types can actually receive our reply.

Used where a visitor gives an address we will write back to: registration, and the contact and
custom project enquiry forms. Two checks:

- Throwaway inbox services (mailinator, 10minutemail, ...) are refused.
- The domain must be able to receive mail: it publishes MX records, or (as the mail standard
  allows) an address record when it has none. A typo such as ``gmial.con`` or a made-up domain
  fails.

This cannot prove the person owns the inbox; only clicking a link we send can, which is what
registration already asks for. A DNS lookup that times out or errors refuses no one: a slow
resolver must never block a real customer. Answers are cached, so each domain is looked up at
most about once a day.
"""

from __future__ import annotations

import logging

from django.conf import settings
from django.core.cache import cache

from accounts.disposable_email_domains import DISPOSABLE_EMAIL_DOMAINS

logger = logging.getLogger("accounts.email_checks")

DISPOSABLE_EMAIL_MESSAGE = (
    "Please use a permanent email address. Temporary inbox services are not accepted."
)
UNDELIVERABLE_EMAIL_MESSAGE = "This email address can't receive mail. Please check it for typos."

# Large providers that certainly accept mail: no lookup needed.
KNOWN_MAIL_DOMAINS = frozenset(
    {
        "gmail.com",
        "googlemail.com",
        "yahoo.com",
        "yahoo.co.in",
        "yahoo.in",
        "ymail.com",
        "rocketmail.com",
        "hotmail.com",
        "outlook.com",
        "outlook.in",
        "live.com",
        "msn.com",
        "icloud.com",
        "me.com",
        "mac.com",
        "aol.com",
        "proton.me",
        "protonmail.com",
        "zoho.com",
        "zohomail.in",
        "rediffmail.com",
        "gmx.com",
        "mail.com",
        "yandex.com",
    }
)

_CACHE_PREFIX = "email-domain-accepts-mail:"
_ACCEPTS_TTL_SECONDS = 24 * 60 * 60
# Shorter, so a domain that has just set up mail is not refused for long.
_REFUSES_TTL_SECONDS = 60 * 60
_LOOKUP_SECONDS = 3.0


def email_domain(email: str) -> str:
    return email.rsplit("@", 1)[-1].strip().lower().rstrip(".")


def is_disposable_domain(domain: str) -> bool:
    labels = domain.split(".")
    # The domain itself or any parent of it: x.mailinator.com counts as mailinator.com.
    return any(".".join(labels[i:]) in DISPOSABLE_EMAIL_DOMAINS for i in range(len(labels) - 1))


def domain_accepts_mail(domain: str) -> bool | None:
    """True or False from DNS, or None when DNS could not answer (treated as accepted)."""
    if domain in KNOWN_MAIL_DOMAINS:
        return True
    key = f"{_CACHE_PREFIX}{domain}"
    cached = cache.get(key)
    if cached is not None:
        return bool(cached)
    result = _lookup(domain)
    if result is not None:
        cache.set(key, result, _ACCEPTS_TTL_SECONDS if result else _REFUSES_TTL_SECONDS)
    return result


def _lookup(domain: str) -> bool | None:
    import dns.exception
    import dns.resolver

    try:
        resolver = dns.resolver.Resolver()
        resolver.lifetime = _LOOKUP_SECONDS
        answer = resolver.resolve(domain, "MX")
    except dns.resolver.NXDOMAIN:
        return False
    except dns.resolver.NoAnswer:
        return _has_address_record(resolver, domain)
    except (dns.exception.DNSException, OSError, ValueError) as exc:
        logger.warning("email_domain_lookup_failed reason=%s", type(exc).__name__)
        return None
    # A "null MX" (a single record pointing at ".") means the domain accepts no mail.
    return any(str(record.exchange).strip(".") for record in answer)


def _has_address_record(resolver, domain: str) -> bool | None:
    import dns.exception
    import dns.resolver

    for record_type in ("A", "AAAA"):
        try:
            resolver.resolve(domain, record_type)
            return True
        except (dns.resolver.NoAnswer, dns.resolver.NXDOMAIN):
            continue
        except (dns.exception.DNSException, OSError, ValueError) as exc:
            logger.warning("email_domain_lookup_failed reason=%s", type(exc).__name__)
            return None
    return False


def email_problem(email: str) -> str | None:
    """The message to show when ``email`` should be refused, or None when it is fine.

    ``email`` must already be a valid address (DRF's EmailField checks that first).
    """
    domain = email_domain(email)
    if not domain:
        return None
    if is_disposable_domain(domain):
        return DISPOSABLE_EMAIL_MESSAGE
    if not getattr(settings, "EMAIL_DOMAIN_CHECK_ENABLED", True):
        return None
    if domain_accepts_mail(domain) is False:
        return UNDELIVERABLE_EMAIL_MESSAGE
    return None
