# IndexNow

IndexNow tells Bing, Yandex and other participating engines the moment a model page appears,
changes or goes. It speeds up discovery only. **Google does not use it** (Google reads
`/sitemap.xml`), and nothing here guarantees crawling, indexing or ranking.

## How it works

- Saving a model queues one background job (`products.indexnow_submit`) when the model goes
  live, changes while live (name, description, thumbnail, category, slug), or stops being live.
  Price, counter and QA-only saves queue nothing, and drafts that were never live queue nothing.
- Each job carries the model page and its category page. After a slug change the old address is
  sent too, because it now redirects.
- The same address is not sent twice within an hour.
- The job runs in the existing background-job processor, so a refusal (for example HTTP 429) is
  retried with backoff and given up after five tries; it never slows or fails a save.
- `products/indexnow.py` sends only addresses on the site's own host.

## Switching it on (production only)

1. The key is public by design. It is already served at
   `https://assethive3d.com/d4fda80894d93280e107cfbd7a29d770.txt` (the file is in
   `frontend/public`). Deploy the frontend first and open that address: it must show only the key.
2. In Render, set `INDEXNOW_KEY=d4fda80894d93280e107cfbd7a29d770` on the web service **and** the
   background-job worker, then redeploy.

It stays off when the key is blank, when `FRONTEND_BASE_URL` is not `https`, or when it is
localhost, so local, test and staging runs never ping anyone.

## Check it

Publish or edit one model, then look for `indexnow_sent count=2` in the worker log. In Bing
Webmaster Tools, IndexNow shows the submitted addresses. To change the key, replace the file in
`frontend/public` and the env var together.
