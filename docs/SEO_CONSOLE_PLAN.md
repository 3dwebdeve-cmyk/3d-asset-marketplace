# SEO Console plan

Status: planned 2026-12-17, final scope agreed 2026-12-17, **approved 2026-12-18**.
Phase 1 (Foundation) built 2026-12-18 on `feature/seo-editor-role`, pushed as `2d55e223`.
Phase 2 (page tags, indexing, canonical, JSON-LD) built 2026-12-18 on `feature/seo-page-tags`
(branched from `feature/seo-editor-role`), pushed as `dcb4dc13`.
Phase 3 (redirect manager) built 2026-12-18 on `feature/seo-redirects` (branched from
`feature/seo-page-tags`), pushed as `ffcb6bf1` plus the secret-scan fix `07989f25` (PR 916).
Phase 4 (images) built 2026-12-18 on `feature/seo-images` (branched from
`feature/seo-redirects`), pushed as `f5985a84`.
Phase 5 (blog in the database) built 2026-12-18 on `feature/seo-blog` (branched from
`feature/seo-images`), not committed yet.
Feature list for the SEO team (shareable doc): https://claude.ai/artifact/LysucHTqp5aXK1MUm8yxvJ

## Goal

Give the SEO team their own login and their own area of the site. There they edit search and
sharing tags, indexing and canonical settings, redirects, the blog and image descriptions. They
never see the admin console (orders, payments, users, pricing, and so on).

**Rule:** anything sent to the SEO team lists only what they can do. It never says they are
restricted or blocked from admin.

## Decisions (2026-12-17)

| Question | Decision |
| --- | --- |
| Blog posts: go live straight away or wait for admin review? | Straight away (or at a scheduled time) |
| Limit the SEO console to the office IP? | Yes, office IP only (`SEO_CONSOLE_ALLOWED_IPS`) |
| Tags only, or visible text (model descriptions, category intros) too? | Tags only |
| JSON-LD | Built automatically from the saved text, updated on every save |
| Redirects | Simple From -> To rules (301), plus a prompt when a blog address changes |
| Indexing | Per-page index/noindex switch and an editable canonical URL |
| Blog extras | Scheduled publishing, author selection, full-page preview before publishing |

Choices made in this plan (change them before "approved" if needed):

- Redirect targets and canonical URLs must be on assethive3d.com. No other domains.
- Some addresses can never be redirected: `/`, `/console*`, `/api*`, `/checkout*`, `/cart`,
  `/account*`, `/login`, `/sitemap*`, `/robots.txt`, files such as `/assets/...`.
- Authors are profiles (name, photo, short bio), not logins. There is no author page in the first
  version.
- Product JSON-LD keeps the product's real name, price and pictures. Google requires structured data
  to match what the page shows, so only the description and page-level fields use the saved SEO
  text.

## What the SEO team can edit

### Page tags

- **Every public page** (Home, 3D Models, Plugins, Sales, Custom Projects, About, FAQ, Contact,
  guides, legal pages), plus **every model, plugin, category, blog post, blog category and tag
  page**: SEO title, meta description, keywords. Character counters (title ~60, description ~155)
  and "Reset to default".
- **Social sharing** for each page: share title, share description, share image (1200 x 630),
  share image alt text. These fill the `og:` and `twitter:` tags.
- An empty field falls back to today's built-in text (from the product's name and summary, or the
  page's defaults in code).

### Indexing and canonical

- **Index / noindex switch** per page. Noindex puts `<meta name="robots" content="noindex, follow">`
  on the page and takes it out of the sitemap.
  - Guard: switching the home page, 3D Models or Plugins to noindex needs a typed confirmation.
  - The page list has a "Noindex pages" filter, so none is forgotten.
- **Canonical URL** per page: empty = the page's own address (today's behaviour). A page whose
  canonical points elsewhere leaves the sitemap.
  - Must be a full `https://assethive3d.com/...` address of a real page; a canonical pointing at a
    noindex page or at a redirect is refused.

### JSON-LD (structured data), automatic

Built from the same saved text on every save. No separate schema editing.

| Page | Schema | Fields from the saved text |
| --- | --- | --- |
| Home | Organization, WebSite | name, description, logo, share image |
| Other site pages | WebPage (+ FAQPage on /faq, AboutPage on /about) | name, description, url = canonical |
| Model / plugin | Product / SoftwareApplication, BreadcrumbList | description, url = canonical (name, price, images stay the product's own) |
| Category, blog category, tag | CollectionPage, BreadcrumbList | name, description, url = canonical |
| Blog post | BlogPosting, BreadcrumbList | headline, description, image = cover, author = Person (name, photo), datePublished, dateModified, articleSection = primary category, keywords = tags |

A noindex page keeps its schema (harmless) but is not in the sitemap.

### Redirects (301 Redirect Manager)

- A list of rules: **From** (an address on the site, such as `/old-page`) -> **To** (an address on
  the site). Add, edit, switch off, delete. Search and filter.
- Each rule shows who made it, when, and the last time a visitor used it.
- Checks on save:
  - From must not be an address that can never be redirected (see "Choices made" above).
  - No loops (A -> B -> A).
  - No chains: if B already redirects to C, the new A -> B rule is saved as A -> C, and old rules
    pointing at A are updated too.
  - A warning if From is a live page ("this page will stop showing").
- **Automatic prompt:** when a blog post, blog category or tag's web address changes, or one is
  deleted, the console asks "Send the old address to the new one?" (Yes by default for an address
  change). Model and plugin address changes keep their existing automatic 301
  (`ProductSlugRedirect`).
- Static page addresses (`/about`, `/faq`, ...) are set in code and do not change from the console.
- The Worker answers 301 before building the page. Rules are cached at the edge and cleared on save.

### Blog

- Write, edit, publish, unpublish, delete.
- **Publish now** (live straight away), **Schedule** (a future date and time, shown in the office's
  time zone; the post goes live at that time) or **Save draft**.
- **Author**: chosen from a list of author profiles (name, photo, short bio), managed in the
  console. Shown on the post and in the BlogPosting schema.
- **Full-page preview**: opens the draft or scheduled post exactly as visitors will see it, at a
  private link that only signed-in SEO and admin users can open (always noindex).
- **Categories**: tick one or more, choose a primary category, "Add category" from the post. Each
  category has a name, web address, description, SEO title and meta description.
- **Tags**: comma or Enter to add, x to remove, "Most used" list, case-insensitive (no duplicates
  from different capital letters). A Tags screen to rename, merge or delete.
- Cover image, excerpt, web address (filled from the title, editable), SEO title, meta description,
  sharing fields, index/noindex, canonical.

### Images

- **Image library**: upload; alt text, title, caption, description; copy URL. Image handling stays
  as it is for the rest of the site.
- **Model gallery pictures**: alt text for each picture (new field).

### For everything

- **Google preview and share preview** while typing.
- **History** of every save (who and when) with one-click restore, for page tags, redirects and
  blog posts.
- Saves clear the site's cache (existing `products.edge_cache_purge` job) and tell search engines
  through IndexNow (existing `products/indexnow.py`).

They do **not** edit visible text: model descriptions, category intro paragraphs, prices, or
anything else.

## Build plan (after "approved")

Branch `feature/seo-editor-role` off `develop`, in its own worktree
(`../3d-asset-marketplace-seo-console`). One PR per phase, each with its own console screens and
tests, so each phase can be checked live before the next. The owner opens the PRs.

1. **Foundation**
   - `SEO Editor` role; `IsSeoEditor` permission (Administrators pass too).
   - API under `/api/v1/seo/`; SEO users cannot reach `/api/v1/admin/*` (IsAdministrator refuses
     them on the server).
   - Office-IP lock for `/api/v1/seo/*` and the SEO sign-in (`SEO_CONSOLE_ALLOWED_IPS`), separate
     from the admin lock; required in production.
   - `/console/seo` shell with its own layout; SEO Editors land there and are sent back there from
     admin addresses.
   - "SEO Editor" in the role picker on the admin Users page; activity log entries.
2. **Page tags, indexing, canonical and JSON-LD**
   - `SeoOverride` table (one row per path): title, description, keywords, OG fields, robots,
     canonical. History table + restore.
   - Public read-only endpoint; the Worker merges overrides into every page's head and JSON-LD;
     `useDocumentSeo` uses the same values.
   - Sitemap (`backend/config/sitemap.py`) leaves out noindex pages and pages whose canonical points
     elsewhere.
   - Console: page list with search and "Noindex pages" filter, edit form, previews, history.
3. **Redirect manager**
   - `Redirect` table (from, to, active, created by, last used), loop and chain checks, blocked
     addresses.
   - The Worker checks rules before building a page; rules cached at the edge, cleared on save.
   - Console: list, add, edit, switch off, delete, history.
4. **Images**
   - Image library (upload, alt, title, caption, description) and alt text per model picture; the
     Worker and the app use the alt text.
5. **Blog in the database**
   - Post, BlogCategory (many + primary), Tag, Author, image-library links; rich-text editor.
   - Draft / publish now / schedule. A background job runs at the scheduled time to clear the cache
     and ping IndexNow.
   - Private full-page preview link.
   - Address-change and delete prompts create redirects (phase 3).
   - Move the 4 posts, the categories and the authors from `frontend/src/lib/blog.ts`; old addresses
     keep working.
   - Blog sitemap, RSS and BlogPosting JSON-LD read from the database.

## Settings after the code works

Nothing new is needed in Cloudflare for the cache. Cache clearing
(`CLOUDFLARE_ZONE_ID` + `CLOUDFLARE_CACHE_PURGE_TOKEN`, see `EDGE_CACHE_PURGE.md`) has been on
since 2026-12-15. The new code makes SEO, redirect and blog saves use it.

In order, after phase 1 is merged and deployed:

1. **Find the office's public IP.** From an office computer, search "what is my IP". It must be a
   fixed (static) IP; ask the internet provider if unsure. If it changes, the team is locked out.
2. **Render, web service:** add `SEO_CONSOLE_ALLOWED_IPS` = the office IP (several are separated by
   commas, for example `203.0.113.10,203.0.113.11`). Redeploy. In production the SEO console stays
   closed while this is blank.
3. **Render:** leave `ADMIN_CONSOLE_IP_LOCK_OFF` as it is. It controls the admin lock only, not the
   SEO lock.
4. **Cloudflare Access (only if it is used for `/console`):** Zero Trust > Access > Applications >
   the admin application. Add the paths `api/v1/seo/*` and `api/v1/auth/seo/*` (the SEO sign-in),
   and add the SEO team's emails to its policy, or they cannot reach the console. Skip this step if
   Access is not set up.
5. **Create the accounts:** admin console > Users > new user > role "SEO Editor", one per person.
   Each signs in at `/console/seo/login` and sets up the authenticator app at first sign-in (a
   setup code is emailed first).

## Phase 1 as built (2026-12-18)

Backend:
- Role "SEO Editor" (migration `accounts/0018_seed_seo_editor_role`). `AuthenticationService`
  gains `is_seo_editor`, `is_console_staff` (Administrator or SEO Editor) and
  `authenticate_seo_editor`.
- SEO Editors get the console session rules administrators have: two-factor sign-in, the session
  and idle limits, never-remembered cookie, session tied to its browser, reused-cookie detection,
  signed out everywhere on sign-out. The customer and Google sign-ins refuse them (same answer as
  a wrong password), and they cannot delete their own account.
- Sign-in: `/api/v1/auth/seo/login/`, `mfa/setup/`, `mfa/confirm/`, `mfa/verify/` (the admin
  views, made console-aware). Only SEO Editors pass; the admin sign-in still refuses them.
- `IsSeoEditor` permission (Administrators pass too). New `seo` app; `/api/v1/seo/me/` is the
  console's session probe. Every `/api/v1/admin/*` view still answers 403 to an SEO Editor.
- Office-IP lock: `SEO_CONSOLE_ALLOWED_IPS` guards `/api/v1/auth/seo/*` and `/api/v1/seo/*`
  (`config/admin_lock.py`). Blank = open locally, 403 on staging and production. Separate from
  the admin lock and from `ADMIN_CONSOLE_IP_LOCK_OFF`. `0.0.0.0/0` or an invalid value stops
  start-up. `/api/v1/seo/*` answers are never cached.
- Activity log: `seo_sign_in` on every completed SEO sign-in (method and IP); role changes are
  logged as before (`user_create`, `user_update`).
- Security emails to an SEO Editor say "SEO console" and "the site owner", never
  "administrator". `reset_admin_mfa` works for SEO Editors.
- Not added: a deploy-check warning for a blank `SEO_CONSOLE_ALLOWED_IPS`. It made
  `check_deploy_config --fail-on-warnings` fail, and a blank value only keeps the console closed.

Frontend:
- `/console/seo/login` (SEO wording; a 403 says the console works from the office network) and
  `/console/seo` (own sidebar and header; Pages, Redirects, Images and Blog shown as "Soon").
- SEO Editors are sent to `/console/seo` from every admin address, the admin sign-in, the site
  sign-in and register pages; the site menu shows "SEO console". Administrators get an
  "SEO console" item in the admin sidebar and an "Admin console" link back.
- Admin Users page: "SEO Editor" in the role picker and the role filter.
- Worker: `/console/seo` and `/console/seo/login` added to the known pages (no-store, like
  `/console`).

## Phase 2 as built (2026-12-18)

Backend (`seo` app):
- Tables `SeoOverride` (one row per page address: title, description, keywords, share title,
  share description, share image, share image alt, noindex, canonical path, who saved it, when)
  and `SeoOverrideVersion` (every save, by address, so history survives a reset). Migration
  `seo/0001_seo_overrides`.
- Page list (`seo/pages.py`): the site pages, guides and blog pages written in code, plus
  published models, plugins and active categories (the same items the sitemap lists). Account,
  cart, checkout and console pages are never in it, so no tag can be saved for them. The blog's
  addresses are copied there until phase 5; `frontend/src/lib/blog.test.ts` fails if they differ.
- Console API (behind the office-IP lock): `GET /api/v1/seo/pages/` (search, kind, filter
  edited / noindex / canonical, pages of 25), `GET|PUT /api/v1/seo/page/?path=`,
  `GET /api/v1/seo/page/history/?path=`, `POST /api/v1/seo/page/restore/`.
- Checks on save: text limits; keywords de-duplicated ignoring case (20 at most); share image is
  an `https://` address or a path on the site; canonical is a public page on the site (a full
  address on `FRONTEND_BASE_URL`'s host or a path, stored as the path), not a noindex page, not a
  page whose own canonical points elsewhere, and not an old product address; a page other pages
  name as canonical cannot become noindex or point elsewhere; noindex and a canonical elsewhere
  together are refused. Switching Home, 3D Models or Plugins to noindex needs the typed word
  "noindex". Clearing every field removes the row (the page uses its built-in text again).
- Each save or restore writes a version and an activity-log entry (`seo_page_saved` /
  `seo_page_restored`, with the address and the changed field names). After the commit it clears
  the Worker's edge copy (`config.edge_cache.request_purge`, the existing job), clears the cached
  sitemap and sends the page address to IndexNow (when `INDEXNOW_KEY` is set).
- Public list `GET /api/v1/page-seo/` (outside the office lock): every page's saved fields only.
  `public, no-cache, s-maxage=300` with an ETag: the Worker keeps it with the catalog data (tag
  `catalog`, cleared on every save); browsers ask each time and get a 304 when nothing changed.
- `sitemap.xml` leaves out pages set to noindex or with a canonical pointing elsewhere.

Worker and app:
- `src/lib/seoOverrides.ts` lays the saved values over a page's built-in ones, for the Worker and
  for `useDocumentSeo` alike: title, description, keywords, share tags, `noindex, follow` (also
  as `X-Robots-Tag`), canonical (and `og:url`). In the structured data, page entities (WebPage,
  AboutPage, CollectionPage, Product, BlogPosting, ...) take the saved description and the
  canonical address; page-type entities take the saved title (without " | AssetHive3D") as their
  name; a product or post keeps its own name, price and pictures; Organization and WebSite on the
  home page take the saved description.
- Saved tags apply to the page's clean address only: `?page=2` or a filtered or searched view
  keeps its own title and canonical.
- The Worker reads the list after the page's own data and puts the served page's own values into
  the HTML (`<script id="seo-override">`), so the app shows the same head with no request. The
  app reads the full list once, the first time the visitor moves to another page. If the list
  cannot be read, pages keep their built-in tags.
- The blog sitemap (`/blog-sitemap.xml`, built by the Worker) leaves out hidden blog pages too.
- Console: `/console/seo/pages` (search, kind, Edited / Noindex / Canonical filters, status
  badges, last saved by whom) and `/console/seo/pages/edit?path=` (character counters, built-in
  text as placeholders, "Reset to default" per field and for all, keyword chips, Google preview,
  share preview, noindex switch with the typed confirmation, canonical field, history with
  two-click restore). "Pages" in the SEO sidebar is switched on.

Not done in phase 2:
- Pages that have no structured data today (Contact, the legal pages, ...) do not get a new
  WebPage entity; saved tags change the schema a page already has.
- The share image is a typed address until phase 4 adds the image library.
- Tags are looked up by the exact address; an odd-cased address such as `/Plugins/x` keeps its
  built-in tags.

## Phase 3 as built (2026-12-18)

Backend (`seo` app):
- Tables `Redirect` (from address, to address, on/off, who made it, who changed it last, when,
  last used) and `RedirectVersion` (every change, kept after a rule is deleted so a delete can be
  undone). Migration `seo/0002_redirects`.
- Rules and checks in `seo/redirects.py`:
  - Never redirected: `/`, the console, `/admin`, `/api`, checkout, cart, account, sign-in,
    register, dashboard, profile, password reset, email verification, `/assets`, `/cdn-cgi`,
    sitemaps, `robots.txt`, the blog feed, and any file (an address whose last part has a dot).
  - The target is a public page of the site (a full address on `FRONTEND_BASE_URL`'s host or a
    path, stored as the path), not a noindex page, and not the same address.
  - One rule per address.
  - No loops (A -> B -> A is refused).
  - No chains: a rule to an address that already redirects is saved straight to the final
    address, and active rules that pointed at the new rule's address move on to that final
    address (each with a history entry "Moved on to skip a chain").
  - A page that works today needs a second click ("This page works today...", code `live_page`).
  - An address another page names as its canonical URL cannot be redirected; a canonical cannot
    point at a redirected address.
- Each change writes a version and an activity-log entry (`seo_redirect_created` / `_updated` /
  `_deleted` / `_restored`, with from, to, on/off, and the rules moved on). After the commit it
  clears the Worker's edge copy, clears the cached sitemap and tells IndexNow about the old
  address.
- Console API (behind the office-IP lock): `GET|POST /api/v1/seo/redirects/` (search, filter
  on / off / never used, pages of 25), `GET|PUT|DELETE /api/v1/seo/redirects/<id>/`,
  `GET /api/v1/seo/redirects/history/`, `POST /api/v1/seo/redirects/restore/`.
- The public list `GET /api/v1/page-seo/` now also carries `redirects` (active rules only,
  from -> to), so the Worker reads tags and rules in one request.
- `POST /api/v1/page-seo/redirect-hit/`: the Worker reports a followed rule. Counted only when
  the request carries the edge secret (`EDGE_SHARED_SECRET`); "last used" is written at most every
  5 minutes per rule.
- `sitemap.xml` and the blog sitemap leave out redirected addresses. The console page list shows
  a "Redirected" badge.

Worker and app:
- The Worker checks the rules before it builds a page (also for addresses that would be 404) and
  answers `301` to the full new address, keeping the query string, with
  `Cache-Control: public, max-age=300`. Account, cart and console pages never read the rules.
  A rule that leaves the site is ignored.
- Console: `/console/seo/redirects` with the add/edit form, the list (search, filters, on/off,
  last used, made by), switch on/off, two-click delete, and the history with two-click restore
  (a deleted rule comes back). "Redirects" in the SEO sidebar is switched on.

Not done in phase 3:
- The automatic "send the old address to the new one?" prompt for blog posts waits for phase 5
  (the blog moves to the database then).
- "Last used" stays empty until `EDGE_SHARED_SECRET` is set on both the Worker and the backend.
- Model and plugin address changes keep their existing automatic 301 (`ProductSlugRedirect`),
  and `/free-3d-models` keeps its built-in redirect.

## Phase 4 as built (2026-12-18)

Backend:
- `ProductImage.alt_text` and `PluginImage.alt_text` (150 characters, blank by default;
  migrations `products/0028` and `plugins/0010`). The public model and plugin APIs return them.
- Tables `SeoImage` (the library: address, storage path, file name, width, height, size, alt
  text, title, caption, description, who uploaded it, who changed it last, when) and
  `ImageTextVersion` (every save of a picture's text, with the page address for gallery
  pictures). Migration `seo/0003_images`.
- `seo/images.py`:
  - Uploads use the model-picture checks (JPG, PNG or WebP, 5 MB, 20 megapixels, content must
    match the type; no SVG) and are stored as WebP in the public bucket under `seo/images/`
    (added to `config.media.PUBLIC_MEDIA_PREFIXES`).
  - Text limits: alt text 150, title 200, caption 500, description 1000. Alt text and title are
    one line (extra spaces and line breaks are folded).
  - A library picture used as a page's share image cannot be deleted; the pages are named.
    Deleting removes the file after the commit and cannot be undone.
  - Gallery alt text: only published models and plugins with pictures; pictures in the page's
    order (main picture first); only changed pictures are written. A save clears the Worker's
    edge copy and tells IndexNow about the page.
  - Activity log: `seo_image_uploaded`, `seo_image_saved`, `seo_image_restored`,
    `seo_image_deleted`, `seo_picture_alt_saved`, `seo_picture_alt_restored`.
- Console API (behind the office-IP lock): `GET|POST /api/v1/seo/images/`,
  `GET|PUT|DELETE /api/v1/seo/images/<id>/`, `GET /api/v1/seo/images/history/?image_id=|path=`,
  `POST /api/v1/seo/images/restore/`, `GET /api/v1/seo/galleries/?kind=model|plugin` (search,
  "missing alt text" filter), `GET|PUT /api/v1/seo/gallery/?kind=&slug=`.

Site and Worker:
- `productGalleryImages` (shared by the app and the Worker) uses a picture's saved alt text, else
  the built-in "Oak Chair 3D model, image 2". The share image's alt text (`og:image:alt`,
  `twitter:image:alt`) is the main picture's saved alt text, else the model or plugin name, as
  before.
- Console: `/console/seo/images` with three tabs: Image library (upload with text, grid, editor
  with copy address, pages using it, two-click delete, history with restore), 3D model pictures
  and Plugin pictures (list with "to write" counts). `/console/seo/images/gallery?kind=&slug=`
  edits one page's pictures (built-in text as placeholder, counter, "image of" warning, "Use the
  built-in text", history with restore). The page editor's share image has "Choose from the image
  library"; the picture's alt text comes along when the page has none. "Images" in the SEO
  sidebar is switched on.

Not done in phase 4:
- Structured data lists picture addresses only (no per-picture captions).
- Category, blog and site pictures keep their built-in alt text (the blog moves in phase 5).
- A deleted library picture cannot be brought back; its text history stays.

## Phase 5 as built (2026-12-18)

Backend:
- Tables `BlogAuthor` (name, photo, short bio, "the whole team"), `BlogCategory` (web address,
  name, description, SEO title, meta description, order), `BlogTag` (name unique whatever the
  capital letters, web address), `BlogPost` (title, web address, short summary, text, cover
  picture with alt text and an optional caption linking to a page, up to 4 buttons at the end,
  author, up to 5 categories with one main category, up to 15 tags, SEO title, meta description,
  draft or published, go-live time, who and when) and `BlogPostVersion` (every save, restore and
  delete). Migration `seo/0004_blog`.
- Migration `seo/0005_blog_posts` moves the 4 posts, the 4 categories and the "AssetHive3D Team"
  author from `frontend/src/lib/blog.ts` into the tables (from `0005_blog_posts.json`), at the same
  addresses and dates (midnight India time). Running it again adds nothing.
- `seo/blog.py`:
  - A post is a draft, scheduled (published with a go-live time ahead) or live. Publishing needs
    the short summary, text, cover picture and its alt text, an author and a category; a draft
    needs only a title and web address.
  - The text format is checked on save: links go to a page of the site or a full `https://`
    address, pictures need alt text and an `https://` address. No HTML.
  - Publishing now, or a save of a live post: after the commit, the Worker's edge copy is cleared,
    the sitemap cache is cleared and IndexNow is told. Scheduling queues a `BackgroundJob`
    (`seo.blog_post_live`, `seo/tasks.py`) at the go-live time that does the same.
  - A live post's new web address adds a 301 from the old one (phase 3 rules; "Send the old
    address to the new one" is ticked by default) and moves its saved page tags. Taking back an
    address frees it. Drafts and scheduled posts move without a redirect.
  - Delete keeps the post in the history; it can come back as a draft. Deleting a live post can
    add a 301 to another page (`/blog` by default).
  - Category address changes and deletes, and tag renames, merges and deletes, offer the same
    redirects. A category that is any post's main category, and an author with posts, cannot be
    deleted.
  - Activity log: `seo_blog_post_created`, `seo_blog_post_saved`, `seo_blog_post_restored`,
    `seo_blog_post_deleted`, `seo_blog_category_created`, `seo_blog_category_saved`,
    `seo_blog_category_deleted`, `seo_blog_tag_renamed`, `seo_blog_tag_merged`,
    `seo_blog_tag_deleted`, `seo_blog_author_created`, `seo_blog_author_saved`,
    `seo_blog_author_deleted`.
- Console API (behind the office-IP lock): `GET|POST /api/v1/seo/blog/posts/` (`?state=`, `?q=`),
  `GET|PUT|DELETE /api/v1/seo/blog/posts/<id>/` (`?redirect_to=`), `.../history/`, `.../preview/`,
  `GET /api/v1/seo/blog/posts/deleted/`, `POST /api/v1/seo/blog/posts/restore/`, and the same for
  `categories/`, `tags/` (plus `tags/<id>/merge/`) and `authors/`.
- Public API (cached at the edge like the catalog): `GET /api/v1/blog/` (every live post's
  summary, the categories and the tags in use) and `GET /api/v1/blog/posts/<slug>/` (one live
  post with up to 3 related posts; 404 for drafts and scheduled posts).
- The page list in Pages reads the blog from the tables: every category, the tags of live posts
  and every live post.

Site and Worker:
- The blog pages read the public API. The Worker draws each blog page's first HTML from it (with
  the page's data, so the app does not ask again); if the API cannot answer, the app draws the
  page itself. The blog is no longer built at build time (`textPages`).
- New tag pages at `/blog/tag/<slug>`. A category or tag with fewer than 3 live posts is noindex
  and stays out of the sitemap.
- `/blog-sitemap.xml` and `/blog/feed.xml` are built from the API (cached 5 minutes); if the API
  cannot answer they answer 503 instead of an empty list.
- BlogPosting JSON-LD: the author is a Person (or the Organization for the team author), with the
  main category and the tags as keywords. Dates are shown in India time.
- Console: `/console/seo/blog` with four tabs: Posts (Drafts / Scheduled / Live with counts,
  search, deleted posts with "Bring back as a draft"), Categories, Tags (rename, merge, delete)
  and Authors. `/console/seo/blog/edit?id=` writes a post: text with a toolbar (headings, bold,
  link, lists, picture from the library) and a live preview, cover from the library, buttons at
  the end, author, categories with the main one, tags with "Most used", SEO title and meta
  description with the Google preview, Save draft / Publish now / Schedule (India time) / Update
  / Unpublish, history with restore, delete with a redirect. `/console/seo/blog/preview?id=` shows
  the last saved version as readers will see it, behind the SEO sign-in, noindex. "Blog" in the
  SEO sidebar and on the console home is switched on.

Not done in phase 5:
- The text editor is a plain-text box with a toolbar and a live preview, not a word-processor
  style editor: it keeps posts free of pasted HTML.
- A post's share picture, keywords, noindex and canonical are set in Pages once it is live (the
  cover is the share picture until then).
- Category and tag pages list all their posts on one page (no page numbers).
- A library picture used as a blog cover or in a post's text can still be deleted (only share
  pictures are protected).
- The preview shows the last saved version, not unsaved changes.

## Blog page numbers (added 2026-12-21)

- The front page shows the newest post large and the next 12 below it. Each later page,
  `/blog?page=2`, `/blog?page=3`, ..., shows 12 more (`BLOG_PAGE_SIZE` in `src/lib/blog.ts`).
  Page links at the bottom: "Newer posts", the page numbers, "Older posts". They are real links,
  drawn by the app (`BlogPageLinks.tsx`) and by the Worker (`worker/blogPages.ts`), so crawlers
  reach every post. The links only show when there are more than 13 posts.
- Each later page can be indexed and has its own canonical address, a title like
  "AssetHive3D Blog - Page 2 | AssetHive3D", its own description, "Page 2" in the breadcrumb
  trail, and a CollectionPage in its JSON-LD with its posts at their real positions (14, 15, ...).
  Tags saved in the SEO console for `/blog` apply to page one only, as for the catalog's pages.
- A page past the last one answers 404. A page number that isn't a whole number above 0 shows
  page one, whose canonical address is `/blog`.
- Later pages are not in the blog sitemap: crawlers find them through the page links.

## Checks after each phase

Phase 1:
1. From the office: sign in as an SEO Editor. You land on `/console/seo`.
2. From outside the office (a phone on mobile data): the SEO sign-in is refused.
3. As an SEO Editor, open `/console/admin` (or any admin address): you are sent back to the SEO
   console, and admin API calls answer 403.

Phase 2:
4. Change the home page's meta description and save. Within about 10 seconds,
   `curl -s https://assethive3d.com/` shows the new text in `<meta name="description">` and in the
   JSON-LD.
5. Switch a test page to noindex: its HTML has `noindex, follow` and it leaves the sitemap. Switch
   it back.
6. Set a canonical on a test page: `<link rel="canonical">` shows it. Clear it.
7. Run the home page and a model page through Google's Rich Results Test: no errors.
8. Restore an earlier version from the history: the old text comes back on the live page.

Phase 3:
9. Add `/test-old` -> `/faq`. Within about 10 seconds `curl -sI https://assethive3d.com/test-old`
   answers `301` with `Location: https://assethive3d.com/faq`. Delete the rule: it answers 404
   again (a browser that followed it may keep it for up to 5 minutes).
10. Add `/test-a` -> `/faq`, then try `/faq` -> `/test-a`: the second is refused as a loop. Delete
    `/test-a`.

Phase 4:
11. Upload a test picture to the image library with alt text. Copy its address and open it: it
    loads (WebP). Choose it as a test page's share image: `og:image` shows it.
12. Write alt text for one picture of a live model. Within about 10 seconds
    `curl -s https://assethive3d.com/products/<slug>` shows it in the gallery `<img alt="...">`
    (and in `og:image:alt` for the main picture). Put it back from History.
13. Clear the test page's share image, then delete the test picture.

Phase 5:
14. Schedule a test post 5 minutes ahead with an author, a category and two tags. Before the time
    it is not on `/blog`; the preview link shows it. After the time it is on `/blog`, in the blog
    sitemap, in the RSS feed, and its JSON-LD has the author and dates.
15. Change its web address and accept the prompt: the old address answers 301 to the new one.
16. Delete the test post and its redirect.

## Message for the SEO team

Hi team,

We're setting up an SEO Console for you on assethive3d.com. Here's what you'll be able to do in it.

**Pages**
- Change the Google title, description and keywords for any page on the site, including the home
  page and every model, plugin, category and blog page.
- Choose how each page looks when someone shares it on Facebook, LinkedIn, X or WhatsApp: the
  title, the description and the picture.
- See a preview of how a page will look in Google before you save.

**Indexing**
- Choose for each page whether Google should index it or not.
- Set the canonical address of any page.
- Structured data (schema) updates by itself from the titles and descriptions you save.

**Redirects**
- Send any old address to a new one with a simple From and To list (301 redirects).
- If you change a blog post's address, the console offers to redirect the old address for you.

**Blog**
- Write, edit and publish blog posts yourselves. Publish straight away, or pick a date and time
  for the post to go live.
- Choose the author of each post.
- Preview the whole post exactly as visitors will see it before you publish.
- Save a post as a draft and finish it later.
- Put each post in one or more categories, and pick its main category.
- Add new categories when you need them.
- Add tags to each post, or pick from the tags used most often.
- Set each post's cover picture, short summary, web address, and Google and sharing details.

**Pictures**
- Upload pictures for your blog posts.
- Give each picture alt text, a title, a caption and a description.
- Add alt text to the pictures on our model pages.

**Safety net**
- Every change is saved in a history, so you can bring back any earlier version with one click.

**Done for you automatically**
- Sitemaps, the blog's RSS feed and the technical page tags stay up to date by themselves.
- Search engines are told about your changes as soon as you save.
- Your changes show on the live site within a few minutes.

**Signing in**
- Each of you gets your own login. You sign in with your email, your password and a code from an
  authenticator app on your phone.
- The console works from the office network.

We'll send your logins as soon as it's ready.
