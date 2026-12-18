"""SEO console phase 5: the blog in the database (posts, categories, tags, authors, scheduling)."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import ActivityLog, Role, User
from mail_log.models import BackgroundJob
from seo import blog
from seo.models import BlogAuthor, BlogCategory, BlogPost, BlogPostVersion, BlogTag, Redirect, SeoOverride
from seo.pages import all_pages, find_page
from seo.tasks import blog_post_live_task

PASSWORD = "Seo-Strong-Pass-2026!"
COVER = "https://media.assethive3d.com/seo/images/cover.webp"
MIGRATED = (
    "what-is-assethive3d",
    "how-to-buy-and-download-3d-models",
    "what-to-check-before-buying-a-3d-model",
    "custom-3d-modeling-service",
)


def _user(email: str, role: str = "SEO Editor") -> User:
    return User.objects.create_user(
        email=email, full_name="Bea Blogger", password=PASSWORD, role=Role.objects.get(role_name=role), email_verified=True
    )


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class BlogTestCase(APITestCase):
    def setUp(self) -> None:
        self.user = _user("bea@example.com")
        self.client.force_authenticate(self.user)
        self.author = BlogAuthor.objects.get(name="AssetHive3D Team")
        self.news = BlogCategory.objects.get(slug="news")
        self.tutorials = BlogCategory.objects.get(slug="tutorials")

    def _complete(self, **values) -> dict:
        return {
            "title": "Lighting a product render",
            "excerpt": "How we light a product render: three lights, one backdrop and a camera at eye level.",
            "body": "Intro words here.\n\n## The key light\n\nA large soft light.\n\n- one\n- two",
            "cover_url": COVER,
            "cover_alt": "A lit product render",
            "author_id": str(self.author.id),
            "category_ids": [str(self.tutorials.id)],
            **values,
        }

    def _create(self, **values):
        return self.client.post(reverse("seo:blog-posts"), self._complete(**values), format="json")

    def _save(self, post_id, **values):
        return self.client.put(reverse("seo:blog-post", args=[post_id]), values, format="json")


class MigratedBlogTests(BlogTestCase):
    def test_the_four_posts_moved_with_their_addresses(self) -> None:
        index = self.client.get(reverse("blog-index")).json()
        self.assertEqual({post["slug"] for post in index["posts"]}, set(MIGRATED))
        self.assertEqual([item["slug"] for item in index["categories"]][:2], ["news", "tutorials"])
        post = self.client.get(reverse("blog-post", args=["what-is-assethive3d"])).json()
        self.assertEqual(post["seo_title"], "What Is AssetHive3D? 3D Model Marketplace Explained")
        self.assertIn("## Ready-made 3D models", post["body"])
        self.assertEqual(post["author"]["name"], "AssetHive3D Team")
        self.assertTrue(post["author"]["is_team"])
        self.assertEqual(post["published_at"], "2026-12-16T18:30:00Z")
        self.assertEqual(post["primary_category"], {"slug": "news", "name": "AssetHive3D News"})
        self.assertEqual(post["cover_caption_path"], "/products/modern-chandelier-light")
        self.assertEqual(len(post["related"]), 3)
        for slug in MIGRATED:
            self.assertIsNotNone(find_page(f"/blog/{slug}"))
        self.assertIsNotNone(find_page("/blog/category/industry-and-trends"))

    def test_public_answers_are_cacheable_and_unknown_posts_404(self) -> None:
        response = self.client.get(reverse("blog-index"))
        self.assertIn("s-maxage=300", response["Cache-Control"])
        self.assertEqual(self.client.get(reverse("blog-post", args=["nope"])).status_code, 404)

    def test_customers_cannot_use_the_blog_console(self) -> None:
        self.client.force_authenticate(_user("cust-blog@example.com", "Customer"))
        self.assertEqual(self.client.get(reverse("seo:blog-posts")).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self._create().status_code, status.HTTP_403_FORBIDDEN)

    def test_reading_time(self) -> None:
        self.assertEqual(blog.word_count("## Two words\n\n- **bold** [link](/x)\n\n![alt](https://a.b/c.webp)"), 4)
        self.assertEqual(blog.reading_minutes(1), 1)
        self.assertEqual(blog.reading_minutes(500), 3)


class PostSaveTests(BlogTestCase):
    def test_a_draft_stays_private(self) -> None:
        response = self.client.post(reverse("seo:blog-posts"), {"title": "Just an idea"}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["state"], "draft")
        self.assertEqual(response.data["slug"], "just-an-idea")
        self.assertEqual(self.client.get(reverse("blog-post", args=["just-an-idea"])).status_code, 404)
        self.assertIsNone(find_page("/blog/just-an-idea"))
        preview = self.client.get(reverse("seo:blog-post-preview", args=[response.data["id"]]))
        self.assertEqual(preview.status_code, 200)
        self.assertEqual(preview.data["state"], "draft")

    def test_publishing_needs_the_whole_post(self) -> None:
        response = self.client.post(reverse("seo:blog-posts"), {"title": "Half done", "status": "published"}, format="json")
        self.assertEqual(response.status_code, 400)
        for field in ("excerpt", "body", "cover_url", "cover_alt", "author_id", "category_ids"):
            self.assertIn(field, response.data["errors"])

    def test_publish_now(self) -> None:
        with patch("config.edge_cache.request_purge") as purge, self.captureOnCommitCallbacks(execute=True):
            response = self._create(status="published", tag_names=["Lighting", "lighting", " Renders "])
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["state"], "live")
        purge.assert_called()
        post = self.client.get(reverse("blog-post", args=["lighting-a-product-render"])).json()
        self.assertEqual([tag["name"] for tag in post["tags"]], ["Lighting", "Renders"])
        self.assertIsNotNone(find_page("/blog/lighting-a-product-render"))
        self.assertIsNotNone(find_page("/blog/tag/lighting"))
        self.assertIn("/blog/tag/renders", {page.path for page in all_pages()})
        self.assertEqual(BlogPostVersion.objects.filter(post_id=response.data["id"]).count(), 1)
        self.assertTrue(ActivityLog.objects.filter(action="seo_blog_post_created").exists())

    def test_schedule_queues_a_job_and_shows_at_the_time(self) -> None:
        when = timezone.now() + timedelta(minutes=5)
        response = self._create(status="published", publish_at=when.isoformat())
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["state"], "scheduled")
        job = BackgroundJob.objects.get(task_name=blog.BLOG_POST_LIVE_TASK)
        self.assertEqual(job.args, [response.data["id"]])
        self.assertEqual(job.available_at, when)
        self.assertEqual(self.client.get(reverse("blog-post", args=["lighting-a-product-render"])).status_code, 404)
        with patch("config.edge_cache.request_purge") as purge:
            blog_post_live_task.run(response.data["id"])
        purge.assert_not_called()
        BlogPost.objects.filter(pk=response.data["id"]).update(publish_at=timezone.now() - timedelta(seconds=1))
        with patch("config.edge_cache.request_purge") as purge:
            blog_post_live_task.run(response.data["id"])
        purge.assert_called_once()
        self.assertEqual(self.client.get(reverse("blog-post", args=["lighting-a-product-render"])).status_code, 200)

    def test_job_processor_finds_the_go_live_task(self) -> None:
        # process_background_jobs looks tasks up by name after this same discovery; a name it
        # cannot find would leave scheduled posts unannounced.
        from celery import current_app

        current_app.autodiscover_tasks(force=True)
        self.assertIn(blog.BLOG_POST_LIVE_TASK, current_app.tasks)

    def test_unsafe_text_is_refused(self) -> None:
        cases = {
            "[click](javascript:alert(1))": "cannot be used",
            "![](https://media.assethive3d.com/a.webp)": "alt text",
            "![A chair](http://example.com/a.webp)": "https://",
        }
        for body, message in cases.items():
            response = self._create(body=body)
            self.assertEqual(response.status_code, 400, body)
            self.assertIn(message, response.data["errors"]["body"])
        self.assertEqual(self._create(body="See [our FAQ](/faq) and [Blender](https://www.blender.org).").status_code, 201)

    def test_reserved_and_duplicate_addresses(self) -> None:
        self.assertIn("slug", self._create(slug="category").data["errors"])
        self.assertIn("slug", self._create(slug="what-is-assethive3d").data["errors"])
        self.assertIn("slug", self._create(slug="Bad Slug").data["errors"])

    def test_primary_category_must_be_ticked(self) -> None:
        response = self._create(primary_category_id=str(self.news.id))
        self.assertIn("primary_category_id", response.data["errors"])
        response = self._create(category_ids=[str(self.news.id), str(self.tutorials.id)])
        self.assertEqual(response.data["values"]["primary_category_id"], str(self.news.id))

    def test_unchanged_save_writes_nothing(self) -> None:
        post_id = self._create().data["id"]
        response = self._save(post_id, title="Lighting a product render")
        self.assertFalse(response.data["changed"])
        self.assertEqual(BlogPostVersion.objects.filter(post_id=post_id).count(), 1)


class AddressChangeTests(BlogTestCase):
    def _live(self) -> str:
        return self._create(status="published", slug="old-name").data["id"]

    def test_new_address_redirects_the_old_one_and_moves_page_tags(self) -> None:
        post_id = self._live()
        SeoOverride.objects.create(path="/blog/old-name", title="Saved title")
        response = self._save(post_id, slug="new-name")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["redirected_from"], "/blog/old-name")
        rule = Redirect.objects.get(from_path="/blog/old-name")
        self.assertEqual(rule.to_path, "/blog/new-name")
        self.assertTrue(SeoOverride.objects.filter(path="/blog/new-name", title="Saved title").exists())

    def test_without_the_redirect(self) -> None:
        post_id = self._live()
        self._save(post_id, slug="new-name", redirect_old=False)
        self.assertFalse(Redirect.objects.filter(from_path="/blog/old-name").exists())

    def test_changing_back_frees_the_address(self) -> None:
        post_id = self._live()
        self._save(post_id, slug="new-name")
        response = self._save(post_id, slug="old-name")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertFalse(Redirect.objects.filter(from_path="/blog/old-name").exists())
        self.assertEqual(Redirect.objects.get(from_path="/blog/new-name").to_path, "/blog/old-name")

    def test_a_draft_moves_without_a_redirect(self) -> None:
        post_id = self._create(slug="draft-name").data["id"]
        self._save(post_id, slug="draft-renamed")
        self.assertFalse(Redirect.objects.exists())

    def test_delete_with_a_redirect_and_bring_it_back(self) -> None:
        post_id = self._live()
        url = reverse("seo:blog-post", args=[post_id])
        self.assertEqual(self.client.delete(f"{url}?redirect_to=/blog").status_code, 200)
        self.assertEqual(Redirect.objects.get(from_path="/blog/old-name").to_path, "/blog")
        deleted = self.client.get(reverse("seo:blog-deleted-posts")).data["results"]
        self.assertEqual(deleted[0]["post_id"], post_id)
        response = self.client.post(reverse("seo:blog-post-restore"), {"version_id": deleted[0]["id"]}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["id"], post_id)
        self.assertEqual(response.data["state"], "draft")

    def test_restore_keeps_a_live_post_live(self) -> None:
        post_id = self._live()
        self._save(post_id, title="A newer title")
        first = self.client.get(reverse("seo:blog-post-history", args=[post_id])).data["results"][-1]
        response = self.client.post(reverse("seo:blog-post-restore"), {"version_id": first["id"]}, format="json")
        self.assertEqual(response.data["values"]["title"], "Lighting a product render")
        self.assertEqual(response.data["state"], "live")


class CategoryTagAuthorTests(BlogTestCase):
    def test_category_address_change_and_delete(self) -> None:
        response = self.client.put(reverse("seo:blog-category", args=[self.tutorials.id]), {"slug": "how-to"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Redirect.objects.get(from_path="/blog/category/tutorials").to_path, "/blog/category/how-to")
        refused = self.client.delete(reverse("seo:blog-category", args=[self.tutorials.id]))
        self.assertEqual(refused.data["code"], "in_use")
        created = self.client.post(reverse("seo:blog-categories"), {"name": "Case Studies"}, format="json")
        self.assertEqual(created.data["slug"], "case-studies")
        self.assertIn("name", self.client.post(reverse("seo:blog-categories"), {"name": "case studies"}, format="json").data["errors"])
        url = reverse("seo:blog-category", args=[created.data["id"]])
        self.assertEqual(self.client.delete(f"{url}?redirect_to=/blog").status_code, 204)
        self.assertEqual(Redirect.objects.get(from_path="/blog/category/case-studies").to_path, "/blog")

    def test_tags_rename_merge_and_delete(self) -> None:
        self._create(status="published", tag_names=["Blender", "Rendering"])
        blender = BlogTag.objects.get(name="Blender")
        rendering = BlogTag.objects.get(name="Rendering")
        response = self.client.put(reverse("seo:blog-tag", args=[blender.id]), {"name": "Blender 4"}, format="json")
        self.assertEqual(response.data["redirected_from"], "/blog/tag/blender")
        self.assertEqual(Redirect.objects.get(from_path="/blog/tag/blender").to_path, "/blog/tag/blender-4")
        self.assertIn("name", self.client.put(reverse("seo:blog-tag", args=[blender.id]), {"name": "rendering"}, format="json").data["errors"])
        self.client.post(reverse("seo:blog-tag-merge", args=[blender.id]), {"target_id": str(rendering.id)}, format="json")
        self.assertFalse(BlogTag.objects.filter(pk=blender.id).exists())
        self.assertEqual(Redirect.objects.get(from_path="/blog/tag/blender-4").to_path, "/blog/tag/rendering")
        tags = self.client.get(reverse("seo:blog-tags")).data["results"]
        self.assertEqual([(tag["name"], tag["post_count"]) for tag in tags], [("Rendering", 1)])
        self.assertEqual(self.client.delete(reverse("seo:blog-tag", args=[rendering.id])).status_code, 204)
        self.assertIsNone(find_page("/blog/tag/rendering"))

    def test_authors(self) -> None:
        refused = self.client.delete(reverse("seo:blog-author", args=[self.author.id]))
        self.assertEqual(refused.data["code"], "in_use")
        response = self.client.post(
            reverse("seo:blog-authors"), {"name": "Ana Artist", "bio": "Renders", "photo_url": "http://x.com/a.png"}, format="json"
        )
        self.assertIn("photo_url", response.data["errors"])
        response = self.client.post(reverse("seo:blog-authors"), {"name": "Ana Artist", "photo_url": COVER}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self.client.delete(reverse("seo:blog-author", args=[response.data["id"]])).status_code, 204)
