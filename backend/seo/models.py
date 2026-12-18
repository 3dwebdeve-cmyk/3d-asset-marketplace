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
