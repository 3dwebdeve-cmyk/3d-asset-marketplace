from django.db import models
from django.utils import timezone


class ErrorGroup(models.Model):
    """One kind of error, however many times it happened (like an issue in Sentry)."""

    class Source(models.TextChoices):
        BACKEND = "backend", "Backend"
        BROWSER = "browser", "Visitor's browser"

    fingerprint = models.CharField(max_length=64, unique=True)
    source = models.CharField(max_length=16, choices=Source.choices)
    title = models.CharField(max_length=255)
    location = models.CharField(max_length=255, blank=True)
    # The latest technical details, cleaned of emails, tokens and passwords.
    sample = models.TextField(blank=True)
    count = models.PositiveIntegerField(default=1)
    first_seen = models.DateTimeField(default=timezone.now)
    last_seen = models.DateTimeField(default=timezone.now, db_index=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    alerted_at = models.DateTimeField(null=True, blank=True)
    # Waiting to be included in the next alert email.
    pending_alert = models.BooleanField(default=True, db_index=True)

    class Meta:
        ordering = ["-last_seen"]

    def __str__(self) -> str:
        return f"{self.title} ({self.count})"


class ErrorReference(models.Model):
    """A short code (E-7K3Q9) shown to the visitor who hit an error, so support can find it.

    One error group has many codes, one per visitor who saw it; a code can point at more than one
    group when a single request logged several errors. Kept 30 days (prune_expired_records).
    """

    reference = models.CharField(max_length=16, db_index=True)
    group = models.ForeignKey(ErrorGroup, on_delete=models.CASCADE, related_name="references")
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    def __str__(self) -> str:
        return self.reference


class Incident(models.Model):
    """A period when a health check failed (or the backend was not running at all)."""

    kind = models.CharField(max_length=32)  # a key of monitoring.checks.LABELS
    started_at = models.DateTimeField(db_index=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    detail = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-started_at"]

    def __str__(self) -> str:
        return f"{self.kind} from {self.started_at:%Y-%m-%d %H:%M}"
