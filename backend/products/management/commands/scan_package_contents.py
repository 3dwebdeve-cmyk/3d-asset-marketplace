"""Read what each package zip holds, for packages uploaded before the import did it."""

from django.core.management.base import BaseCommand

from products.models import ProductFile
from products.zip_contents import scan_package


class Command(BaseCommand):
    help = (
        "Read the list of files inside each package zip (only the zip's last few kilobytes are "
        "fetched, never the whole download) and store what it holds, for the packages popup. "
        "By default only packages not read yet; --all reads every package again. "
        "--sku limits it to one model."
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument("--all", action="store_true", help="Read every package again.")
        parser.add_argument("--sku", help="Only this Model ID, e.g. LIG-000024.")

    def handle(self, *args, **options) -> None:
        rows = ProductFile.objects.filter(is_preview=False).exclude(package_kind="").select_related("product")
        if not options["all"]:
            rows = rows.filter(contents={})
        if options["sku"]:
            rows = rows.filter(product__sku=options["sku"].strip().upper())

        read = failed = 0
        for row in rows.order_by("product__sku", "package_kind").iterator():
            label = f"{row.product.sku or row.product.slug} {row.package_kind}"
            if scan_package(row):
                read += 1
                self.stdout.write(f"read {label}: {row.contents}")
            else:
                failed += 1
                self.stdout.write(self.style.WARNING(f"could not read {label} ({row.storage_path})"))
        self.stdout.write(self.style.SUCCESS(f"{read} package(s) read, {failed} could not be read."))
