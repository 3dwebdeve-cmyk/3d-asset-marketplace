"""Saved search and sharing tags for public pages (SEO console phase 2).

One ``SeoOverride`` row per page address holds what the SEO team typed. An empty field means
"use the page's built-in text": the Worker and the app fall back to it. Every save also writes a
``SeoOverrideVersion`` with the full set of values, so any earlier state can be restored.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models

# The fields a save sets, in the order the console shows them. A version stores exactly these.
OVERRIDE_FIELDS: tuple[str, ...] = (
    "title",
    "description",
    "keywords",
    "og_title",
    "og_description",
    "og_image",
    "og_image_alt",
    "noindex",
    "canonical_path",
)


class SeoOverride(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # The page's address without the host and without a trailing slash, such as "/about".
    path = models.CharField(max_length=500, unique=True)
    title = models.CharField(max_length=200, blank=True, default="")
    description = models.CharField(max_length=500, blank=True, default="")
    keywords = models.JSONField(default=list, blank=True)
    og_title = models.CharField(max_length=200, blank=True, default="")
    og_description = models.CharField(max_length=500, blank=True, default="")
    og_image = models.CharField(max_length=1000, blank=True, default="")
    og_image_alt = models.CharField(max_length=300, blank=True, default="")
    noindex = models.BooleanField(default=False, db_index=True)
    # Another page on the site that search engines should treat as the original; empty = itself.
    canonical_path = models.CharField(max_length=500, blank=True, default="")
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["path"]

    def __str__(self) -> str:
        return self.path

    def values(self) -> dict:
        return {field: getattr(self, field) for field in OVERRIDE_FIELDS}


class SeoOverrideVersion(models.Model):
    """One save of a page's tags. Kept by address, so it survives a reset of the page."""

    class Action(models.TextChoices):
        SAVE = "save", "Saved"
        RESTORE = "restore", "Restored"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    path = models.CharField(max_length=500, db_index=True)
    values = models.JSONField(default=dict)
    action = models.CharField(max_length=20, choices=Action.choices, default=Action.SAVE)
    saved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    # The name at the time of the save, still shown if the account is later deleted.
    saved_by_name = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["path", "-created_at"])]

    def __str__(self) -> str:
        return f"{self.path} @ {self.created_at:%Y-%m-%d %H:%M}"


# The fields a redirect save sets. A RedirectVersion stores exactly these.
REDIRECT_FIELDS: tuple[str, ...] = ("from_path", "to_path", "is_active")


class Redirect(models.Model):
    """One 301 rule: a visitor asking for ``from_path`` is sent to ``to_path`` by the Worker."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Addresses on this site without host, query or trailing slash, such as "/old-page".
    from_path = models.CharField(max_length=500, unique=True)
    to_path = models.CharField(max_length=500)
    is_active = models.BooleanField(default=True, db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # When a visitor last followed it (reported by the Worker, at most every few minutes).
    last_used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["from_path"]

    def __str__(self) -> str:
        return f"{self.from_path} -> {self.to_path}"

    def values(self) -> dict:
        return {field: getattr(self, field) for field in REDIRECT_FIELDS}


class RedirectVersion(models.Model):
    """One change to a redirect. Kept after the rule is deleted, so a delete can be undone."""

    class Action(models.TextChoices):
        CREATE = "create", "Added"
        UPDATE = "update", "Changed"
        DELETE = "delete", "Deleted"
        RESTORE = "restore", "Restored"
        # Another rule's save pointed this one straight at the final address (no chains).
        FOLLOW = "follow", "Updated to skip a chain"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    redirect_id = models.UUIDField(db_index=True)
    # The rule after the change; for a delete, the rule as it was before it.
    values = models.JSONField(default=dict)
    action = models.CharField(max_length=20, choices=Action.choices)
    saved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    saved_by_name = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.action} {self.values.get('from_path')} @ {self.created_at:%Y-%m-%d %H:%M}"


# The SEO team's own text for a picture. Library pictures have all four; model and plugin
# gallery pictures have alt text only.
IMAGE_TEXT_FIELDS: tuple[str, ...] = ("alt_text", "title", "caption", "description")


class SeoImage(models.Model):
    """A picture the SEO team uploaded to the image library (public bucket, seo/images/)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    file_url = models.URLField(max_length=1000)
    storage_path = models.CharField(max_length=500, unique=True)
    original_name = models.CharField(max_length=255, blank=True, default="")
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    size_bytes = models.PositiveIntegerField(default=0)
    alt_text = models.CharField(max_length=150, blank=True, default="")
    title = models.CharField(max_length=200, blank=True, default="")
    caption = models.CharField(max_length=500, blank=True, default="")
    description = models.CharField(max_length=1000, blank=True, default="")
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.title or self.original_name or self.storage_path

    def values(self) -> dict:
        return {field: getattr(self, field) for field in IMAGE_TEXT_FIELDS}


class ImageTextVersion(models.Model):
    """One save of a picture's text: a library picture, or one model or plugin gallery picture."""

    class Kind(models.TextChoices):
        LIBRARY = "library", "Image library"
        MODEL = "model", "3D model picture"
        PLUGIN = "plugin", "Plugin picture"

    class Action(models.TextChoices):
        SAVE = "save", "Saved"
        RESTORE = "restore", "Restored"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=20, choices=Kind.choices)
    object_id = models.UUIDField(db_index=True)
    # The model or plugin page the picture is on (blank for the library), for a gallery's history.
    path = models.CharField(max_length=500, blank=True, default="", db_index=True)
    # What the history shows, such as "Oak Chair, picture 2" or the file name.
    label = models.CharField(max_length=300, blank=True, default="")
    values = models.JSONField(default=dict)
    action = models.CharField(max_length=20, choices=Action.choices, default=Action.SAVE)
    saved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    saved_by_name = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.kind} {self.label} @ {self.created_at:%Y-%m-%d %H:%M}"
