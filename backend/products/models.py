import re
import uuid
from datetime import datetime
from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models
from django.utils import timezone
from django.utils.text import slugify

from config.validators import validate_storage_path
from products.packages import PackageKind

# Stable join key for batch ingest (Batch Output Report Model_ID), e.g. MDL-000142.
PRODUCT_SKU_REGEX = re.compile(r"^[A-Z0-9][A-Z0-9_-]*$")
PRODUCT_SKU_VALIDATOR = RegexValidator(
    regex=r"^[A-Z0-9][A-Z0-9_-]*$",
    message=(
        "SKU may only contain uppercase letters, digits, hyphens, and underscores, "
        "and must start with a letter or digit."
    ),
)


class PricedMixin:
    """The sale rules shared by a product (its summary price) and each of its packages.

    The class needs ``price``, ``discount_price``, ``discount_starts_at`` and
    ``discount_ends_at``. A package's ``price`` may be None: it has no price yet and is not sold.
    A sale runs from ``discount_starts_at`` (null: already started) until ``discount_ends_at``.
    """

    price: Decimal | None
    discount_price: Decimal | None
    discount_starts_at: datetime | None
    discount_ends_at: datetime | None

    def active_discount_price(self, now=None) -> Decimal | None:
        """The sale price while the sale runs, else None. The only way to read a sale price."""
        if self.discount_price is None:
            return None
        now = now or timezone.now()
        if self.discount_starts_at is not None and now < self.discount_starts_at:
            return None
        if self.discount_ends_at is not None and now >= self.discount_ends_at:
            return None
        return self.discount_price

    def effective_price(self, now=None) -> Decimal | None:
        """What a buyer pays now: the running sale price, else the normal price."""
        discount = self.active_discount_price(now)
        return discount if discount is not None else self.price


class Product(PricedMixin, models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PENDING_REVIEW = "pending_review", "Pending review"
        # A paid model passed QA (quality) and waits on the Pricing page for its price.
        AWAITING_PRICE = "awaiting_price", "Waiting for price"
        PUBLISHED = "published", "Published"
        REJECTED = "rejected", "Rejected"
        ARCHIVED = "archived", "Archived"

    class LicenseType(models.TextChoices):
        STANDARD = "standard", "Standard"
        EXTENDED = "extended", "Extended"
        EDITORIAL = "editorial", "Editorial"

    class ModelType(models.TextChoices):
        """The uploader Excel's Type column. Blank: not given."""

        HIGH_POLY = "high_poly", "High poly"
        MID_POLY = "mid_poly", "Mid poly"
        SCENE = "scene", "Scene"
        REAL_TIME = "real_time", "Real-time asset"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        "categories.Category",
        on_delete=models.PROTECT,
        related_name="products",
    )
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True)
    # External Model_ID from batch ingest; unique when set. Blank products stay null.
    sku = models.CharField(
        max_length=64,
        unique=True,
        null=True,
        blank=True,
        db_index=True,
        validators=[PRODUCT_SKU_VALIDATOR],
        help_text="Stable external Model_ID (e.g. MDL-000142). Used for batch upsert.",
    )
    import_batch_id = models.CharField(max_length=64, blank=True, default="")
    import_source = models.CharField(max_length=64, blank=True, default="")
    glb_checksum = models.CharField(max_length=64, blank=True, default="")
    has_thumbnail = models.BooleanField(default=False)
    has_preview = models.BooleanField(default=False)
    has_package = models.BooleanField(default=False)
    # Model formats inside the imported package (lowercase, no dot), e.g. ["fbx", "max"].
    package_formats = models.JSONField(default=list, blank=True)
    description = models.TextField(blank=True)
    short_description = models.CharField(max_length=500, blank=True)
    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    currency = models.CharField(max_length=3, default="USD")
    discount_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    # When a scheduled sale starts (UTC). Null: the sale price applies already.
    discount_starts_at = models.DateTimeField(null=True, blank=True)
    # When the sale price stops applying (UTC). Null: the sale runs until removed. Every
    # price read goes through active_discount_price(), so an ended sale is never charged,
    # even before the maintenance loop clears these fields.
    discount_ends_at = models.DateTimeField(null=True, blank=True)
    # The sale campaign the model is in (products.sales). Only a pointer: read it with
    # Sale.status(), since an ended sale is cleared later by the maintenance loop.
    sale = models.ForeignKey(
        "Sale", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    # A paid model an administrator made free (products.free_switch): from this time (UTC) it is
    # a free download, with no sign-in, until it is made paid again (cleared). Its prices stay
    # stored, so making it paid again restores them. Its zip stays in the private bucket.
    free_from = models.DateTimeField(null=True, blank=True)
    thumbnail = models.URLField(blank=True)
    preview_model = models.URLField(blank=True)
    # Triangles in the public preview, measured when it was stored. The preview must
    # be a reduced model (see PREVIEW_MAX_POLYGON_SHARE in products.services).
    preview_triangle_count = models.PositiveIntegerField(null=True, blank=True)
    preview_video = models.URLField(blank=True)
    # 360° turntable: the 36 public frame URLs in spin order (each with ?v=<hash>), or [].
    # Set only by the catalog import; the frames live under 360/<sku>/ in the public bucket.
    spin_images = models.JSONField(default=list, blank=True)
    polygon_count = models.PositiveIntegerField(null=True, blank=True)
    # Hours spent on the model: sent by the uploader, editable on the Pricing page. The Pricing
    # page prices from it (hours x rate x package percent).
    hours_spent = models.DecimalField(max_digits=7, decimal_places=2, null=True, blank=True)
    # The All variations discount: percent off the packages' total. Set on the Pricing page when
    # the model's prices are calculated; 0 means no All variations offer.
    bundle_discount_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("25"),
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("90"))],
    )
    vertex_count = models.PositiveIntegerField(null=True, blank=True)
    material_count = models.PositiveIntegerField(null=True, blank=True)
    texture_map_types = models.JSONField(default=list, blank=True)
    texture_resolutions = models.JSONField(default=list, blank=True)
    texture_file_formats = models.JSONField(default=list, blank=True)
    software_used = models.CharField(max_length=255, blank=True)
    animated = models.BooleanField(default=False)
    rigged = models.BooleanField(default=False)
    pbr_ready = models.BooleanField(default=False)
    game_ready = models.BooleanField(default=False)
    # Set from the upload (the Excel's Type and Texture Type columns) and editable in /console.
    model_type = models.CharField(max_length=16, choices=ModelType.choices, blank=True, default="")
    # As the uploader sends it: "PBR", "VRay Shader", or a new word. Blank: not given.
    texture_type = models.CharField(max_length=64, blank=True, default="")
    license_type = models.CharField(
        max_length=32,
        choices=LicenseType.choices,
        default=LicenseType.STANDARD,
    )
    average_rating = models.DecimalField(
        max_digits=3,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    review_count = models.PositiveIntegerField(default=0)
    total_downloads = models.PositiveIntegerField(
        default=0,
        verbose_name="download links issued",
        help_text="Counts signed download links issued, not completed transfers.",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    # QA review metadata (admin-only; never auto-set by import/bridge).
    reject_reason = models.TextField(blank=True, default="")
    qa_notes = models.TextField(blank=True, default="")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_products",
    )
    # A published model was uploaded again: it stays on sale with the new files and waits in
    # the QA queue until a reviewer approves (clears this) or rejects it (takes it off sale).
    # Only meaningful while the status is published.
    pending_update = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "products"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["slug"]),
            models.Index(fields=["sku"]),
            models.Index(fields=["name"]),
            models.Index(fields=["status"]),
            models.Index(fields=["category", "status"]),
            models.Index(fields=["price"]),
            models.Index(fields=["import_batch_id"]),
        ]

    def __str__(self) -> str:
        return self.name

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        # The slug as stored, so save() can tell when the product's address changes.
        if "slug" in field_names:
            instance._stored_slug = instance.slug
        return instance

    def save(self, *args, **kwargs) -> None:
        previous = getattr(self, "_stored_slug", None)
        super().save(*args, **kwargs)
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and "slug" not in update_fields:
            return
        if previous != self.slug:
            ProductSlugRedirect.record_move(self, previous)
        self._stored_slug = self.slug

    @property
    def is_free(self) -> bool:
        """A free model (price 0, or made free) is downloaded without checkout."""
        return (self.price is not None and self.price == 0) or self.is_made_free()

    def is_made_free(self, now=None) -> bool:
        """A paid model an administrator made free, from its ``free_from`` time on."""
        return self.free_from is not None and (now or timezone.now()) >= self.free_from

    @staticmethod
    def normalize_sku(value: str | None) -> str | None:
        """Uppercase + strip; blank becomes None so unique allows many unset SKUs."""
        if value is None:
            return None
        normalized = value.strip().upper()
        return normalized or None

    @staticmethod
    def build_slug(name: str, *, exclude_id: uuid.UUID | None = None) -> str:
        base = slugify(name.strip()) or "product"
        slug = base
        counter = 1
        queryset = Product.objects.filter(slug=slug)
        if exclude_id is not None:
            queryset = queryset.exclude(pk=exclude_id)
        while queryset.exists():
            slug = f"{base}-{counter}"
            counter += 1
            queryset = Product.objects.filter(slug=slug)
            if exclude_id is not None:
                queryset = queryset.exclude(pk=exclude_id)
        return slug


class ProductSlugRedirect(models.Model):
    """An old product address that answers 301 to the product's current one.

    Written automatically when a product's slug changes (a rename in /console changes it), and
    by hand in Django admin for addresses from before the current slugs. A slug a live product
    uses is never kept here: the product's own page wins.
    """

    old_slug = models.CharField(max_length=255, unique=True)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="slug_redirects")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "product_slug_redirects"
        ordering = ["old_slug"]

    def __str__(self) -> str:
        return f"{self.old_slug} -> {self.product_id}"

    @classmethod
    def record_move(cls, product: Product, previous_slug: str | None) -> None:
        # The new slug is the product's own address now, so it cannot also redirect elsewhere.
        cls.objects.filter(old_slug=product.slug).delete()
        if previous_slug:
            cls.objects.update_or_create(old_slug=previous_slug, defaults={"product": product})


class ProductPriceChange(models.Model):
    """One change to a model's price, sale price or sale end (who, when, before and after).

    Written by products.price_history.record_price_change; never edited afterwards.
    """

    class Source(models.TextChoices):
        ADMIN_EDIT = "admin_edit", "Admin edit"
        QA_APPROVAL = "qa_approval", "QA approval"
        PRICING_PAGE = "pricing_page", "Pricing page"
        IMPORT = "import", "Upload import"
        SALE_ENDED = "sale_ended", "Sale ended"
        LIVE_EDIT = "live_edit", "Live price edit"
        SALE = "sale", "Sale"
        MADE_FREE = "made_free", "Made free"
        MADE_PAID = "made_paid", "Made paid again"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="price_changes")
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="product_price_changes",
    )
    source = models.CharField(max_length=20, choices=Source.choices)
    # The package whose price changed; blank for a change to the product itself.
    package_kind = models.CharField(
        max_length=32, choices=PackageKind.choices, blank=True, default=""
    )
    # Groups the rows of one action (for example one Pricing page save); blank otherwise.
    batch_id = models.CharField(max_length=64, blank=True, default="")
    currency = models.CharField(max_length=3, default="USD")
    old_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    new_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    old_discount_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    new_discount_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    old_discount_ends_at = models.DateTimeField(null=True, blank=True)
    new_discount_ends_at = models.DateTimeField(null=True, blank=True)
    # When the change applies, if later than created_at (a model made free from a later time).
    takes_effect_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "product_price_changes"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["product", "created_at"]),
            models.Index(fields=["batch_id"]),
        ]

    def __str__(self) -> str:
        return f"{self.product_id} {self.old_price}->{self.new_price} ({self.source})"


class ProductImage(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name="images",
    )
    image_url = models.URLField()
    display_order = models.PositiveIntegerField(default=0)
    is_primary = models.BooleanField(default=False)
    # Hex colours for the empty sides beside the render; blank until sampled.
    edge_left_color = models.CharField(max_length=7, blank=True, default="")
    edge_right_color = models.CharField(max_length=7, blank=True, default="")
    # Width divided by height of the render; null until sampled.
    aspect_ratio = models.FloatField(null=True, blank=True)
    # Written by the SEO team (SEO console > Images); blank uses the built-in text.
    alt_text = models.CharField(max_length=150, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "product_images"
        ordering = ["display_order", "created_at"]
        indexes = [
            models.Index(fields=["product", "display_order"]),
            models.Index(fields=["product", "is_primary"]),
        ]

    def __str__(self) -> str:
        return f"{self.product.name} image {self.display_order}"


class ProductFile(PricedMixin, models.Model):
    """A file of a product: the public preview, or one package (a zip sold on its own).

    A package row has a ``package_kind`` and its own price; a row with no price is not sold.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name="files",
    )
    file_name = models.CharField(max_length=255)
    file_format = models.CharField(max_length=32)
    file_size = models.PositiveBigIntegerField()
    storage_path = models.CharField(max_length=512, validators=[validate_storage_path])
    version = models.CharField(max_length=64, default="1.0")
    is_preview = models.BooleanField(default=False)
    # Blank for the preview (and for a file with no package kind).
    package_kind = models.CharField(
        max_length=32, choices=PackageKind.choices, blank=True, default=""
    )
    price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    discount_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    discount_starts_at = models.DateTimeField(null=True, blank=True)
    discount_ends_at = models.DateTimeField(null=True, blank=True)
    # What a package zip holds, read from the zip's list of files (products.zip_contents):
    # {"models": {"FBX": 1}, "textures": 14, "texture_formats": ["PNG"], "renders": 6}.
    # Empty until the zip has been read.
    contents = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "product_files"
        ordering = ["-is_preview", "file_format", "created_at"]
        indexes = [
            models.Index(fields=["product", "is_preview"]),
            models.Index(fields=["file_format"]),
        ]
        constraints = [
            # One package of each kind per product.
            models.UniqueConstraint(
                fields=["product", "package_kind"],
                condition=models.Q(is_preview=False) & ~models.Q(package_kind=""),
                name="unique_product_package_kind",
            ),
            models.CheckConstraint(
                condition=models.Q(is_preview=False) | models.Q(package_kind=""),
                name="product_file_preview_has_no_package_kind",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.product.name} ({self.file_format})"


class Sale(models.Model):
    """A sale campaign: a percent off every package of its models between two times
    (products.sales, docs/SALES_PIPELINE.md). The sale prices themselves are written on the
    packages, so every price read (active_discount_price) follows the times on its own."""

    class Status(models.TextChoices):
        SCHEDULED = "scheduled", "Scheduled"
        RUNNING = "running", "Running"
        ENDED = "ended", "Ended"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80)
    # Whole percent off, 1 to 90.
    percent = models.PositiveSmallIntegerField()
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    # Set by End now (a running sale stops at once) and by Cancel (a scheduled one never runs).
    ended_early_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "product_sales"
        ordering = ["-starts_at", "-created_at"]

    def __str__(self) -> str:
        return f"{self.name} ({self.percent}%)"

    @property
    def effective_ends_at(self) -> datetime:
        return self.ended_early_at or self.ends_at

    def status(self, now: datetime | None = None) -> str:
        now = now or timezone.now()
        if self.cancelled_at is not None:
            return self.Status.CANCELLED
        if now >= self.effective_ends_at:
            return self.Status.ENDED
        if now < self.starts_at:
            return self.Status.SCHEDULED
        return self.Status.RUNNING

    def is_open(self, now: datetime | None = None) -> bool:
        """Scheduled or running: its models cannot join another sale."""
        return self.status(now) in (self.Status.SCHEDULED, self.Status.RUNNING)


class SaleItem(models.Model):
    """A model in a sale. ``removed_at`` keeps the row as history when it is taken out."""

    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="sale_items")
    added_at = models.DateTimeField(auto_now_add=True)
    removed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "product_sale_items"
        ordering = ["added_at"]
        constraints = [
            models.UniqueConstraint(fields=["sale", "product"], name="unique_sale_product"),
        ]
