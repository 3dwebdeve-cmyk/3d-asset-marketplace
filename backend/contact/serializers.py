from pathlib import Path

from rest_framework import serializers

from accounts.email_checks import email_problem
from contact.attachment_checks import ALLOWED_EXTENSIONS, attachment_problem
from contact.customise import CUSTOMISE_TYPES, CustomiseItemUnavailable, customise_item


class ContactSubmissionSerializer(serializers.Serializer):
    name = serializers.CharField(min_length=2, max_length=120)
    email = serializers.EmailField(max_length=254)
    subject = serializers.CharField(min_length=3, max_length=200)
    message = serializers.CharField(min_length=10, max_length=5000)
    attachments = serializers.ListField(
        child=serializers.FileField(), required=False, max_length=10,
    )
    # A "Customise this model / plugin" enquiry: which one item it is about.
    customise_type = serializers.ChoiceField(choices=CUSTOMISE_TYPES, required=False)
    customise_slug = serializers.SlugField(max_length=255, required=False)

    def validate(self, attrs):
        item_type = attrs.pop("customise_type", None)
        slug = attrs.pop("customise_slug", None)
        if item_type is None and slug is None:
            return attrs
        if not (item_type and slug):
            raise serializers.ValidationError("Choose the model or plugin to customise.")
        try:
            item = customise_item(item_type, slug)
        except CustomiseItemUnavailable:
            raise serializers.ValidationError(
                f"This {item_type} is no longer available to customise."
            ) from None
        attrs["customise_item"] = item
        # The subject names the real item, whatever the visitor's page sent.
        attrs["subject"] = f"Customise {item_type}: {item['name']}"[:200]
        return attrs

    def validate_email(self, value: str) -> str:
        problem = email_problem(value)
        if problem:
            raise serializers.ValidationError(problem)
        return value

    def validate_attachments(self, files):
        if sum(file.size for file in files) > 10 * 1024 * 1024:
            raise serializers.ValidationError('Reference files must total no more than 10 MB.')
        if any(Path(file.name).suffix.lower() not in ALLOWED_EXTENSIONS for file in files):
            raise serializers.ValidationError('Choose images, PDF, CAD, 3D or ZIP files.')
        for file in files:
            problem = attachment_problem(file)
            if problem:
                raise serializers.ValidationError(problem)
        return files

    # Honeypot: bots fill this; humans leave it empty. Must be blank if provided.
    website = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=200,
        write_only=True,
    )

    def validate_website(self, value: str) -> str:
        if value and value.strip():
            # Mark as honeypot hit without rejecting at serializer level —
            # the view/service silently discards to avoid tipping off bots.
            self.context["honeypot_triggered"] = True
        return value
