# Launch readiness

First checked on 2026-12-01 against `main` (62bdb8b) and the live site `assethive3d.com`;
updated the same day after the fixes, the licence and FAQ pages, the live price edit and the
sales campaigns were merged into `develop`. Tick a box (`[x]`) when an item is finished.

"On `develop`" means merged but not live: it goes live when `develop` is merged into `main` and
deployed.

## 1. Must fix before real customers

- [ ] **Take real payments.** The site still runs in Stripe test mode. The company switches to its
  own Stripe account, then follows `docs/STRIPE_LIVE_CHECKLIST.md` (settings only, no code).
  *Owner: company.*
- [ ] **Charge sales tax / VAT.** Checkout sends no tax to Stripe. Decide Stripe Tax or a merchant
  of record (Paddle, Lemon Squeezy), and whether prices include tax; then it is built in
  `backend/payments/checkout_service.py`. *Owner: company decides, then code.*
- [ ] **Authenticate the email domain.** `assethive3d.com` has no SPF record, no Brevo DKIM record
  and no Brevo ownership record, but its DMARC rule is `p=quarantine`. Mail sent from
  `@assethive3d.com` (verification, password reset, receipts) fails the check and lands in spam.
  Follow section 1 of `docs/EMAIL_DOMAIN_SETUP.md`, then confirm SPF, DKIM and DMARC all say PASS
  in Gmail → Show original. *Owner: you (Cloudflare DNS + Brevo).*
- [ ] **Give the domain an inbox.** There is no MX record, so `support@assethive3d.com` cannot
  receive mail. Stripe shows buyers a support email. Cloudflare Email Routing can forward
  `support@` to the team inbox. *Owner: you.*
- [ ] **Finish the legal pages.** Terms, Privacy, Cookies and Refunds all still show "Draft for
  sandbox / pre-launch review. Have counsel finalize wording before public launch."
  The Terms do not say who the seller is (business name and address), which law applies, or
  limit liability. A lawyer reviews them; then the draft notes are removed from
  `frontend/src/pages/Legal/LegalDocumentPage.tsx` and `RefundPolicyPage.tsx`.
  *Owner: lawyer, then code.*
- [x] *Draft written 2026-12-01 (`/license`, linked from every product and plugin page; on
  `develop` through PR #681); still needs the lawyer review below.*
  **Add a licence page.** Every product shows "✓ Standard License", but nothing explains what
  Standard, Extended or Editorial allows. Terms section 3 says "Product pages describe license
  terms"; they do not. Write the licence terms, add a page, and link it from the product page.
  *Owner: you write the terms, then code.*
- [ ] **Fill the shop.** Live today: 3 products, 0 plugins. *Owner: you (uploader).*

## 2. Should do around launch

- [ ] **Lawyer reviews the License page** (`/license`): the terms are defaults to confirm, and
  the page still shows the draft note.
- [ ] **Deploy `develop` and check it live.** Everything is merged into `develop`: PRs #680 and
  #681, the review fixes (`1e0a5da`), the live price edit (#695) and the sales campaigns (#699).
  Merge `develop` into `main` (started 2026-12-01), deploy, make sure migrations `products/0021`
  and `0022` ran, then check on the live site:
  - L1 and L3 (alert emails, contact-form files), `/license` and `/faq`;
  - Pricing → Live models: edit one price, confirm, see it on the product page;
  - Sales: create a short sale on one model, see the banner, `/sales` and the product page, then
    End now and see the normal price again (`docs/SALES_PIPELINE.md`).

- [ ] **Run the launch test plan** (`docs/LAUNCH_TEST_PLAN.md`) on a phone and a computer and fill
  in its Record table. It is empty.
- [ ] **One real purchase and refund** in live mode (`docs/STRIPE_LIVE_CHECKLIST.md`, "One real
  purchase").
- [ ] **Rehearse a database restore** (`docs/RENDER_BACKUP_RESTORE.md`). Its Record table is empty.
- [ ] **Turn on the outage watcher.** Create the Cloudflare KV namespace `assethive-uptime`, fill
  the `kv_namespaces` line in `frontend/wrangler.jsonc`, and set the Worker values
  `BREVO_API_KEY` (secret), `ALERT_EMAIL` and `ALERT_FROM_EMAIL`. Until then it does nothing.
- [ ] **Finish the r2.dev clean-up.** Turn off r2.dev on the `3dam-public` bucket, remove the
  r2.dev host from the CSP in `frontend/worker/index.ts`, `frontend/public/_headers` and
  `frontend/nginx.conf`, and delete `R2_PUBLIC_BASE_URL_PREVIOUS` on Render.
- [ ] **Turn on visitor analytics.** Set `VITE_CF_ANALYTICS_TOKEN` in `frontend/.env.production`.
- [x] ~~Scan uploads for malware~~: kept off on purpose (decided 2026-12-01, see L2).
- [x] **Fix loophole L1** (alert-email flood): fixed, on `develop` (PR #680 and `1e0a5da`).
- [ ] **Submit the sitemap** in Google Search Console: `https://assethive3d.com/sitemap.xml`
  (it works and `robots.txt` links it).

## 3. Fine to add after launch

- [x] FAQ / help page (downloads, formats, licences, refunds): `/faq`, on `develop` (PR #681).
- [x] Sales with a name, a percent off and dates: admin page `/console/sales`, a banner and a
  `/sales` page for buyers (on `develop`, PR #699; `docs/SALES_PIPELINE.md`).
- [x] Admins can change a live model's prices by hand on the Pricing page (on `develop`, PR #695).
- [ ] Promo codes (Stripe `allow_promotion_codes`).
- [ ] Marketing emails (planned separately).
- [ ] Partial refunds: decide whether they should end download access (today they do not).

## 4. Security check against OWASP Top 10 (2021)

Read the code on `main` and made read-only requests to the live site. No attack traffic.

| # | Area | Result | What was checked |
|---|------|--------|------------------|
| A01 | Access control | Pass | Every API endpoint needs sign-in unless it says otherwise; orders, downloads, cart, reviews and invoices are limited to their owner; admin endpoints need the Administrator role; Django's own admin cannot be reached from the public site; the backend refuses traffic that does not come through Cloudflare. |
| A02 | Cryptography and transport | Pass | HTTPS with HSTS (preload); refresh token in a Secure, httpOnly cookie; access token kept in memory, not browser storage; uploader keys stored only as hashes; private downloads by short-lived signed links. |
| A03 | Injection | Pass | Database access through the ORM or parameterised SQL; React escapes all text; the Worker escapes HTML and structured data; email templates keep auto-escaping on. |
| A04 | Insecure design | Pass once deployed | L1 (a public endpoint could trigger unlimited alert emails) is fixed on `develop`. |
| A05 | Security configuration | Pass | Strict CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer and Permissions policies; CORS only for the site itself (a foreign origin gets no CORS headers); `DEBUG` and other unsafe settings refuse to start in production. |
| A06 | Vulnerable components | Minor | The `npm audit` advisory (`cross-spawn` 7.0.6 via `@react-three/drei` → `cross-env`) is fixed: the lockfile now has 7.1.2 (`787fc19`). The CI audit fails on any new moderate+ advisory, so a new one blocks every PR until the lockfile is updated. `pip-audit` on the local venv: old `certifi` and `pyasn1`; they are not pinned in `requirements.txt`, so Render installs current versions when it rebuilds. |
| A07 | Sign-in | Pass | Login limit (5/min) and account lockout; breached-password check; 15-minute reset links; the reset form does not reveal whether an account exists; Google sign-in checks audience, issuer and verified email, and cannot take over an account someone else pre-registered; admin MFA and step-up are forced in production; admin sessions end after 8 hours; refresh tokens rotate and reuse is detected. |
| A08 | Data integrity | Pass, one gap | Stripe webhooks are signature-checked; an order is fulfilled only when Stripe's amount, currency, customer and order all match; payment simulation cannot run in production; Gitleaks scans every PR. Gap: uploads are not virus-scanned (L2). |
| A09 | Logging and monitoring | Pass | Own error tracker and status page; security log; outage watcher waits for the KV setup. |
| A10 | Server-side request forgery | Pass | The only server-side fetch builds its address from the site's own media domain. |

Card details never reach our servers: Stripe Checkout is a Stripe-hosted page, so the site is
likely eligible for the lightest PCI level (SAQ A). Hosted checkout alone does not prove it:
- [ ] **Confirm PCI SAQ A eligibility** and any extra requirements (such as external scans)
  with Stripe before taking live payments.

## 5. Loopholes found

- [x] **L1 — Medium — Alert-email flood.** *Fixed 2026-12-01 on branch
  `fix/alert-flood-and-contact-files`, now on `develop`: at most one alert email an hour,
  at most 20 new browser groups an hour (the rest are counted in one overflow group), and links
  from a report's text are replaced with `[link]` in the email.* The public browser-error report
  (`/api/v1/monitoring/client-errors/`, `ClientErrorView`) accepts 10 reports a minute per visitor. Each report with a new message
  makes a new error group, and every new group is emailed to the team on the next minute.
  One person can keep an alert email going out every minute (about 1,440 a day), from more
  addresses even more. These emails use the same Brevo account as verification, reset and
  receipt emails, so a flood can use up the Brevo daily limit and stop customer emails. The
  email also repeats the reporter's text, so it can carry a misleading link to the team.
- [x] **L2 — Accepted — Uploads are not virus-scanned.** `PACKAGE_SCAN_HOST` is empty and
  `CATALOG_IMPORT_SCAN_REQUIRED` is off on Render, so `scan_upload` skips. *Switched off on
  purpose (decided 2026-12-01): only the team uploads. Keep it off.*
- [x] **L3 — Low — Contact-form attachments went to the team unchecked.** Anyone can send up to
  10 MB of images, PDFs, 3D files or ZIPs to the team inbox through the form. *Fixed 2026-12-01
  without a scanner, now on `develop`
  (`backend/contact/attachment_checks.py`): each file must really be the type its name says and
  not a program; PDFs with scripts or hidden files are refused; ZIPs with programs, scripts,
  other archives, password locks, unsafe folder names or a huge unpacked size are refused. The
  visitor sees why. Files are still not virus-scanned, so the team should still open them with
  care.* Known limits without a scanner: scripts inside a PDF's compressed object streams are
  not seen. Two alert runs or two error reports at the exact same moment could each slip one
  past the limits (only one monitor loop runs, so at most one or two extra).
- [ ] **L4 — Low — Admin console open to any IP.** `ADMIN_CONSOLE_IP_LOCK_OFF` was set on Render
  (seen 2026-11-19). Password plus authenticator code still protect it. Turning the IP lock back
  on, or putting `/console` behind Cloudflare Access, adds a second wall.
- [ ] **L5 — Low — Public counters can be inflated.** Visitor funnel events and category clicks
  accept 60 posts a minute per visitor without sign-in, so the numbers can be pushed up on
  purpose. No money or data is at risk; treat the figures as rough.
- [ ] **L6 — Low (accepted 2026-11-24) — Uploader PC key can read the private bucket.** If that PC
  is lost or infected, paid files can be copied. Kept on purpose; revisit if the team grows.
- [ ] **L7 — Low — Partial refunds keep full access.** A partly refunded order keeps all its
  downloads (see section 3).
- [ ] **L8 — Info — Scanner noise.** `/.env` and `/static/admin/` answer 200 with the normal app
  page (nothing leaks; unknown paths like `/nothing-here` correctly answer 404), and `HEAD`
  requests come back without the security headers that `GET` has. Automated scanners report
  both as problems, so expect them in any outside security report.
- [ ] **L9 — Info — Dependencies.** ~~Fix the `cross-spawn` advisory~~ (done: 7.1.2 in the
  lockfile). Still to do: refresh the local venv (old `certifi` and `pyasn1`).
