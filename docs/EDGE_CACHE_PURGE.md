# Edge cache purge

The Cloudflare Worker keeps public catalog data for a few minutes so the site is fast and the
backend is not asked for every page view: the API answers it passes on (up to 60 s, the backend's
own limit) and the model, plugin and category data its server-rendered pages are built from
(5 minutes). Without a purge, a saved change reaches visitors and search engines only when that copy
runs out. With it, the change shows within seconds.

## How it works

- The Worker stores every one of those copies with the cache tag `catalog`
  (`frontend/worker/edgeCache.ts`). The data behind server-rendered pages is stored in the Worker's
  cache under the shop's own address (`/__catalog-data/...`, never served to anyone), because a
  purge on the shop's domain cannot reach what fetch caches for another host.
- Saving or deleting a model, its images or files, a sale, a category, a plugin or its images,
  files or category queues one background job, `products.edge_cache_purge`
  (`backend/config/edge_cache.py`, hooks in `backend/products/signals.py`).
- The job waits 5 seconds, so a burst of saves (an import, an admin editing several fields)
  becomes one purge. It then asks Cloudflare to drop everything tagged `catalog` in every data
  center.
- Saves that touch only staff notes (`qa_notes`, `pending_update`) purge nothing.
- A failed purge (for example HTTP 429) is retried with backoff and given up after five tries. It
  never slows or fails a save, and the copy still runs out by itself.

It does not touch images, fonts, the app's code or the sitemap. Changes made by timers (a sale
starting or ending) are not saves, so they still show when the copy runs out (60 s to 5 minutes).

## Switching it on (production only)

1. Deploy the frontend (Worker) first, so what it stores carries the tag.
2. Cloudflare dashboard, My Profile, API Tokens, Create Token, Custom token: permission
   **Zone, Cache Purge, Purge**, zone resources **Include, Specific zone, assethive3d.com**. Nothing else.
3. Copy the Zone ID from the zone's Overview page (right-hand column).
4. In Render, set `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_CACHE_PURGE_TOKEN` on the web service **and**
   the background-job worker, then redeploy. The token is a secret: never put it in git or a chat.

It stays off while either is blank, so local, test and staging runs never call Cloudflare.

## Check it

1. Edit a published model's description in the admin and save.
2. Within about 10 seconds, `curl -s https://assethive3d.com/products/<slug>` shows the new text.
3. The worker log shows `edge_cache_purged tag=catalog`. `background_job_failed` or
   `background_job_gave_up` with the purge task means Cloudflare refused it: check the token's
   permission and the zone ID.

If the page still shows old text after a minute, check that the Worker with the tag is the deployed
one. A tag purge does not reach copies stored before that deploy; they run out within 5 minutes.
