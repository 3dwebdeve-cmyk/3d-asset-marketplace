"""Background jobs for the SEO console."""

from __future__ import annotations

from celery import shared_task

from seo.blog import BLOG_POST_LIVE_TASK


@shared_task(name=BLOG_POST_LIVE_TASK)
def blog_post_live_task(post_id: str) -> None:
    """At a scheduled post's publish time: clear the Worker's edge copy and tell IndexNow, so the
    post shows within seconds. Does nothing if the post was moved, taken down or deleted since."""
    from seo.blog import announce_if_live

    announce_if_live(post_id)
