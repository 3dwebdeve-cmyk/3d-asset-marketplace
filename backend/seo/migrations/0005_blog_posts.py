"""Move the blog from frontend/src/lib/blog.ts into the database (SEO console phase 5).

The four posts, the four categories and the "AssetHive3D Team" author, exactly as the site showed
them on 2026-12-17. The posts keep their addresses, so nothing else has to change. Running this
again adds nothing: a post, category or author that is already there is left alone.
"""

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from django.db import migrations

# The posts' dates were days in India time (IST); stored as that midnight in UTC.
IST = timezone(timedelta(hours=5, minutes=30))

# The content, kept beside this file so the frontend's tests can check it too
# (frontend/src/lib/blog.test.ts): links, markup and headings.
SEED = json.loads(Path(__file__).with_suffix(".json").read_text(encoding="utf-8"))
AUTHOR = SEED["author"]
CATEGORIES = SEED["categories"]
POSTS = SEED["posts"]


def _day(iso):
    return datetime.fromisoformat(iso).replace(tzinfo=IST)


def forwards(apps, schema_editor):
    BlogAuthor = apps.get_model("seo", "BlogAuthor")
    BlogCategory = apps.get_model("seo", "BlogCategory")
    BlogPost = apps.get_model("seo", "BlogPost")

    author = BlogAuthor.objects.filter(name=AUTHOR).first()
    if author is None:
        author = BlogAuthor.objects.create(
            name=AUTHOR,
            bio="The people who run AssetHive3D: 3D artists, developers and support.",
            is_team=True,
        )
    categories = {}
    for position, item in enumerate(CATEGORIES):
        category = BlogCategory.objects.filter(slug=item["slug"]).first()
        if category is None:
            category = BlogCategory.objects.create(
                slug=item["slug"], name=item["name"], description=item["description"], position=position
            )
        categories[item["slug"]] = category
    for item in POSTS:
        if BlogPost.objects.filter(slug=item["slug"]).exists():
            continue
        category = categories[item["category"]]
        post = BlogPost.objects.create(
            slug=item["slug"],
            title=item["title"],
            seo_title=item["seo_title"],
            excerpt=item["excerpt"],
            body=item["body"],
            cover_url=item["cover_url"],
            cover_alt=item["cover_alt"],
            cover_caption=item["cover_caption"],
            cover_caption_path=item["cover_caption_path"],
            next_links=item["next_links"],
            author=author,
            primary_category=category,
            status="published",
            publish_at=_day(item["published"]),
            content_updated_at=_day(item["updated"]),
        )
        post.categories.add(category)


class Migration(migrations.Migration):
    dependencies = [("seo", "0004_blog")]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
