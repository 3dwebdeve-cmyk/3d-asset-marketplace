"""Saved search and sharing tags for public pages (SEO console phase 2).

One ``SeoOverride`` row per page address holds what the SEO team typed. An empty field means
"use the page's built-in text": the Worker and the app fall back to it. Every save also writes a
``SeoOverrideVersion`` with the full set of values, so any earlier state can be restored.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower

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


# --- Blog (SEO console phase 5) -------------------------------------------------------------
#
# The blog's posts, categories, tags and author profiles. A post is a draft or published; a
# published post with a publish time still ahead is "scheduled" and shows up by itself at that
# time (the public API only lists posts whose time has come). Every save writes a
# ``BlogPostVersion`` with the post's full content, so any earlier state can be restored.


class BlogAuthor(models.Model):
    """Who a post says wrote it: a person, or the whole team (``is_team``)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100)
    photo_url = models.CharField(max_length=1000, blank=True, default="")
    bio = models.CharField(max_length=500, blank=True, default="")
    # The team writes as an organization in the structured data, not as a person.
    is_team = models.BooleanField(default=False)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class BlogCategory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.CharField(max_length=100, unique=True)
    name = models.CharField(max_length=100)
    # Shown under the category's heading; also its meta description when that is empty.
    description = models.CharField(max_length=500, blank=True, default="")
    seo_title = models.CharField(max_length=200, blank=True, default="")
    meta_description = models.CharField(max_length=500, blank=True, default="")
    # The order of the category links on the blog.
    position = models.PositiveIntegerField(default=0)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["position", "name"]

    def __str__(self) -> str:
        return self.name


class BlogTag(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=60)
    slug = models.CharField(max_length=80, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            # "3D Printing" and "3d printing" are one tag.
            models.UniqueConstraint(Lower("name"), name="seo_blogtag_name_ci_unique"),
        ]

    def __str__(self) -> str:
        return self.name


# The fields a version stores, in the order the console shows them.
BLOG_POST_FIELDS: tuple[str, ...] = (
    "title",
    "slug",
    "excerpt",
    "body",
    "cover_url",
    "cover_alt",
    "cover_caption",
    "cover_caption_path",
    "next_links",
    "author_id",
    "category_ids",
    "primary_category_id",
    "tag_names",
    "seo_title",
    "meta_description",
    "status",
    "publish_at",
)


class BlogPost(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.CharField(max_length=120, unique=True)
    # The post's heading (h1) and the headline in its structured data.
    title = models.CharField(max_length=200)
    # The summary on the blog's lists; also the meta description when that is empty.
    excerpt = models.CharField(max_length=500, blank=True, default="")
    # The text, in the console's simple format (frontend/src/lib/blogBody.ts).
    body = models.TextField(blank=True, default="")
    cover_url = models.CharField(max_length=1000, blank=True, default="")
    cover_alt = models.CharField(max_length=300, blank=True, default="")
    # A line under the cover, such as the model the render belongs to, and the page it links to.
    cover_caption = models.CharField(max_length=200, blank=True, default="")
    cover_caption_path = models.CharField(max_length=500, blank=True, default="")
    # The buttons at the end of the post: [{"label": ..., "path": ...}].
    next_links = models.JSONField(default=list, blank=True)
    author = models.ForeignKey(
        BlogAuthor, null=True, blank=True, on_delete=models.PROTECT, related_name="posts"
    )
    categories = models.ManyToManyField(BlogCategory, blank=True, related_name="posts")
    primary_category = models.ForeignKey(
        BlogCategory, null=True, blank=True, on_delete=models.PROTECT, related_name="primary_posts"
    )
    tags = models.ManyToManyField(BlogTag, blank=True, related_name="posts")
    # The Google title without the brand; empty = the title.
    seo_title = models.CharField(max_length=200, blank=True, default="")
    meta_description = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT, db_index=True)
    # When it goes (or went) live. Set for every published post.
    publish_at = models.DateTimeField(null=True, blank=True, db_index=True)
    # The last change to what readers see (the structured data's dateModified).
    content_updated_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-publish_at", "-created_at"]

    def __str__(self) -> str:
        return self.title


class BlogPostVersion(models.Model):
    """One save of a post. Kept by the post's id, so a deleted post can be brought back."""

    class Action(models.TextChoices):
        SAVE = "save", "Saved"
        RESTORE = "restore", "Restored"
        DELETE = "delete", "Deleted"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    post_id = models.UUIDField(db_index=True)
    title = models.CharField(max_length=200, blank=True, default="")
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
        return f"{self.title} @ {self.created_at:%Y-%m-%d %H:%M}"
