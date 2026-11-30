from django.db import models


class FunnelDailyCount(models.Model):
    """How many times one shopping step happened on one day, site-wide.

    Counts only: no user, IP, session or cookie is stored, so the funnel needs no consent
    banner (the Cookie Policy says the site sets no tracking cookies).
    """

    class Event(models.TextChoices):
        PRODUCT_VIEW = "product_view", "Product page viewed"
        ADD_TO_CART = "add_to_cart", "Added to cart"
        CHECKOUT_START = "checkout_start", "Checkout started"
        PURCHASE = "purchase", "Order paid"

    day = models.DateField()
    event = models.CharField(max_length=32, choices=Event.choices)
    count = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "funnel_daily_counts"
        ordering = ["-day", "event"]
        constraints = [
            models.UniqueConstraint(fields=["day", "event"], name="uniq_funnel_day_event"),
        ]

    def __str__(self) -> str:
        return f"{self.day} {self.event}={self.count}"
