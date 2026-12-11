# Pricing pipeline

How a model gets from upload to the shop, and how prices and sales work. This file is the
contract for the code; change it together with the code.

## Flow

```
Model Uploader -> R2 + import (sends hours_spent)
  Free tick (zip under free-models/)        Paid (zip under models/, private bucket)
    QA, Free section                          QA, Paid section
      Approve -> published (free download)      Approve quality -> awaiting_price
      Reject  -> rejected                       Reject -> rejected
                                              Pricing page, "Waiting for price"
                                                tick models, type the multiplier,
                                                Calculate, then Publish -> published
  Live models -> Pricing page, "Live models": Edit prices (one model, whole dollars) -> stays published
  Re-upload of a live model -> stays published, pending_update -> QA (its section) -> Approve keeps
  the price, Reject takes it off the store
```

## Part 1 (foundation): rules

### Free or paid ("upload kind")

A model is **free** when any of its sellable files (`ProductFile.is_preview=False`) has a
`storage_path` under `free-models/` (`config.media.is_free_model_path`). Otherwise it is **paid**.
The admin API sends this as `upload_kind: "free" | "paid"`. A paid model cannot be made free on
the website: its zip is in the private bucket. Re-upload it with the Free tick instead. An admin
`PATCH` that sets price 0 on a paid upload is refused (400), and the product form does not offer
Free for a paid upload.

A **live free model uploaded again as paid** (its zip moves to the private bucket) leaves the
store: it goes to `pending_review` (row warning `free_to_paid_off_sale`) and then through QA and
the Pricing page like a new paid model. It cannot stay a free download. For the same reason, QA
approving a live update of a paid upload whose price is 0 sends it to `awaiting_price`.

### Statuses

`Product.Status.AWAITING_PRICE = "awaiting_price"` ("Waiting for price"): a paid model that passed
the QA quality check.

| From | To | How |
|---|---|---|
| `pending_review` (free) | `published` | QA approve (`POST /admin/products/<id>/approve/`) |
| `pending_review` (paid) | `awaiting_price` | QA approve. Runs every publish check except the price |
| `published` + `pending_update` | `published` | QA approve (flag cleared, price kept) |
| `pending_review`, `awaiting_price`, live update | `rejected` | QA reject (reason required) |
| `awaiting_price` | `published` | Pricing page publish only (Part 2) |
| `awaiting_price` | `pending_review` | Re-upload by the Model Uploader only (not an admin edit) |
| `published` (free, price 0) | `pending_review` | Re-upload as paid (see above) |
| `awaiting_price` | `draft`, `archived` | Admin edit / archive |

A direct admin edit (`PATCH`) can never set `awaiting_price` or `published`. The approve endpoint
no longer takes `pricing` or `price`; a request that sends them is refused (400). QA never sets
a paid model's price.

Admin list filters: `?status=awaiting_price` lists the waiting models.
`?status=pending_review&kind=free|paid` splits the QA queue (live updates included, by kind).

### The price a buyer pays

There is one rule, in the model:

- `Product.active_discount_price(now=None)`: the sale price while the sale runs, else `None`.
- `Product.effective_price(now=None)`: the running sale price, else `price`.

A sale runs while `discount_price` is set, `discount_starts_at` is null or has passed, and
`discount_ends_at` is null or in the future (sale campaigns schedule a start:
[SALES_PIPELINE.md](SALES_PIPELINE.md)). Every
place that shows or charges a model's price uses these two methods: checkout (order lines), cart,
wishlist, the public product API (list and detail), and through the API the shop pages and the
Worker's structured data. **Never read `product.discount_price` directly for a buyer.** (Plugins
are unchanged.)

Public API: `discount_price` is the running sale price or `null`; `discount_ends_at` is sent only
while a sale runs (`null` otherwise). Admin API: the stored `discount_price` and
`discount_ends_at`, plus `discount_active` (bool).

Admin `PATCH` accepts `discount_ends_at` (ISO 8601 with time zone, or `null`). It must be in the
future and needs a sale price. Clearing `discount_price` also clears `discount_ends_at`. A time
without a zone is refused (400). A new sale price on a model whose stored sale end has passed
must come with a new `discount_ends_at` (or `null`), so a sale never starts already ended.
A sale price is lower than the normal price and at least the checkout minimum (0.50 USD). The same
rules apply when an admin creates a model. The upload import never takes a sale price from the
sheet (row warning `sheet_sale_ignored`): sales are set on the Sales page (SALES_PIPELINE.md).

An **ended sale is never revived** by an edit: resending its price, removing its end
(`discount_ends_at: null`) or sending its old end clears it instead. Starting it again needs a
sale price in the request together with a new price or a new future end. An unchanged
`discount_ends_at` counts as not sent (forms resend it). The product form loads an ended sale as
"no sale", sends the status only when the admin changed it, and sends the sale end only when it
changed. Migration `products/0014` clears stored sales that are not below the price or are below
0.50. The Django admin cannot change status or prices (read-only there).

The maintenance loop runs `end_expired_discounts`, which clears ended sales (history source
`sale_ended`). It is only housekeeping: an ended sale is already ignored by the rule above.

### Price history

`ProductPriceChange` (table `product_price_changes`): who (`changed_by`, null for the import and
the maintenance loop), when, `source`, `batch_id`, and old and new `price`, `discount_price`,
`discount_ends_at`. Write it with `products.price_history`:

```python
before = PriceState.of(product)
# ... change and save the product ...
record_price_change(product, before, source=ProductPriceChange.Source.ADMIN_EDIT, actor=request.user)
```

Inside the same transaction as the change. Nothing is written when nothing changed. Sources:
`admin_edit`, `qa_approval`, `pricing_page`, `import`, `sale_ended`, `live_edit`, `sale`.

`GET /api/v1/admin/products/<id>/price-history/`: the latest 100 rows, newest first, admins only.

## Pricing page API

Code: `products/pricing.py` (rules and calculation), `pricing_serializers.py`, `pricing_views.py`.
All routes are under `/api/v1/admin/products/pricing/`, for administrators with the authenticator
mark only. List and calculate use the `admin_pricing_read` limit (120/min); publish and hours use
`admin_product_write` (60/min). Prices are USD only. At most 200 models per action.

### The formula

```
base price     = round(hours_spent x rate)                   (whole dollars, half up; one rate,
                                                              the multiplier, for the selection)
package price  = base price                                  (every package the model sells)
```

- Changed 2026-12-10: the admin types **one number only**, the multiplier (a decimal such as 1.5 or
  20). There are no percent boxes and no All variations discount box any more. Every package a
  ticked model sells costs its base price:
  - a model with **two or more variations**: each variation = the base price. Its **Whole File has
    no price** (it is only delivered by All variations, which is no longer offered: see below);
  - **Whole File beside one variation** (say 3ds Max + Whole File): both = the base price;
  - a **single-zip model** (only the Whole File zip): its zip = the base price.
- Each model's `hours_spent` comes from the uploader (`docs/batch-ingest-contract.md`) and can be
  edited on the page.
- A model is priced only for the packages it **has**.
- Rate: above 0, at most 100,000, two decimals.
- Publishing sets each model's `bundle_discount_percent` to **0**, so All variations is not offered
  for a model priced here (see "All variations").

### `GET pricing/?tab=waiting|live`

- **waiting**: `awaiting_price` models. **live**: published paid models. Free uploads never appear.
- Filters: `category_id` (a main category includes its subcategories), `subcategory_id`, `search`
  (name or model ID), `import_batch_id`, `ordering` (`name`, `price`, `polygon_count`,
  `hours_spent`, `created_at`, each also with a leading `-`), `page`, `page_size`.
- Each row: the stored `price`, `discount_price`, `discount_ends_at`, `discount_active`,
  `buyer_pays`, `hours_spent`, `polygon_count`, `category`, `packages` (each with its price and
  sale; with variations Whole File is never listed, a single-zip model lists its one zip) and
  `single_zip` (true when Whole File is its only zip). `?kind=variations|single_zip` still filters
  the list, but the page no longer uses it: both tabs list every kind of model. `GET pricing/batches/?tab=` lists the upload batch IDs.

### `POST pricing/calculate/`

Body: `product_ids`, `rate`. Changes nothing. (`percents` and `bundle_discount_percent`, sent by
the page before 2026-12-10, are ignored.)
Returns `rows` (`id`, `name`, `sku`, `hours_spent`, `error`, and `packages` with `kind`, `label`,
`old_price`, `price`), `summary` (`models`, `priced`, `errors`) and `preview_token`.

A row has an `error` and no prices when:
- the model is not waiting for a price, is a free upload, or is not USD;
- it has no hours ("Enter the hours spent first.") or no packages;
- a package would cost less than 0.50 USD after rounding.

### `POST pricing/publish/`

Body: the same as `calculate`, plus `preview_token` (from the calculation the admin saw) and
`confirm_count` (the number of selected models). The server calculates again and refuses with
**409** if the result differs from the token (hours, prices or the multiplier changed, or the model went
back to QA). Otherwise each model is handled **on its own**, in one transaction:

1. its package prices are saved (a stored sale on the package is cleared) with one
   `ProductPriceChange` row per changed package, source `pricing_page`, one shared `batch_id`;
2. the publish checks run (every package priced, files in storage, category, preview if present);
3. the model goes `published`, with `bundle_discount_percent` 0 (no All variations offer).

A model that fails any step keeps its old prices and stays waiting, and its `reason` is returned.
Returns `batch_id`, `models`, `published`, `failed` and `results` (`id`, `name`, `sku`, `published`,
`reason`). The audit log gets one `pricing_publish` entry (rate, published and failed IDs).

### `POST pricing/hours/`

Body: `items: [{id, hours_spent}]` (each model once, `null` clears). Hours above 0. Audit entry
`pricing_hours`.

### `POST pricing/live/`

Prices typed by hand for **one live model** (Live models tab). Body: `product_id`,
`prices: {kind: "52"}` and `expected: {kind: "45.00"}` (the price the admin saw, `null` for none),
with the same kinds in both. Asks for the authenticator code (step-up), like publish.

- Only a `published`, paid, USD model, and only the packages it sells (its variations, or a
  single zip's one zip; never Whole File next to variations).
- Whole dollars, from 1 to 100000. Hours are not used and not changed.
- **409** if a stored price no longer equals `expected`: nothing is saved, the page reloads.
- Unchanged packages are skipped; a request that changes nothing is refused (400).
- In one transaction with the model locked: each changed package gets its new price. While the
  model is in an open sale campaign the package gets the sale's percent off the new price (no sale
  when that rounds to no discount; [SALES_PIPELINE.md](SALES_PIPELINE.md)); otherwise a stored sale
  on it is cleared, as on publish. One `ProductPriceChange` row with source `live_edit` and one
  shared `batch_id` (`live-...`), then the model's summary price is updated. The model stays
  `published`, `pending_update` is untouched (a model with an update in QA can be edited).

Returns `id`, `batch_id` and `changed` (`kind`, `label`, `old_price`, `price`, `sale_price`).
Audit entry `pricing_live_edit`.

### Made free: `POST pricing/make-free/` and `POST pricing/make-paid/`

An administrator can make a live paid model free; it stays free until made paid again
(`products/free_switch.py`). Both ask for the authenticator code (step-up).

- `make-free` body: `product_ids` (at most 200) and optional `free_from` (an ISO time with its
  zone; none, or within 5 minutes of now, means now; otherwise a later time up to a year ahead).
  Only `published` paid models with a price; a model already free is refused, a scheduled one gets
  the new time. All or nothing: one refused model refuses the request, naming it.
- It sets `Product.free_from`. From that time `Product.is_free` is true: the store, the cards, the
  SEO price and price sorting treat the model as free (0), the cart refuses it, and
  `GET /api/v1/products/<slug>/free-download/` hands out its sold zip with a short signed link to
  the private bucket (streamed locally without R2), with no sign-in. The download rate limit
  applies; `total_downloads` counts each link. The zip is never copied to `free-models/`.
- Its package prices stay stored. The model leaves its open sale at once and cannot join a sale
  while `free_from` is set.
- `make-paid` body: `product_ids`. Clears `free_from` (a scheduled date is cancelled); the stored
  prices apply again at once. It does not go back into a sale.
- Price history: one model-level row per model, source `made_free` (old price -> 0,
  `takes_effect_at` for a later start) or `made_paid` (0 -> price, or price -> price when only
  scheduled). Audit entries `pricing_make_free` and `pricing_make_paid`.
- People who bought the model keep their purchases as they are.
- Pricing page, Live models tab: **Make free** (Now, or a date and time in IST; type FREE to
  confirm), a "Free since" / "Free from" badge, **Make paid again** / **Cancel free date**, and a
  **Made free only** filter (`?made_free=true`).


## Part 3: screens

### QA queue: Free and Paid sections

`/console/products?status=pending_review&kind=free|paid`. The default is Free.

- **Sections**: two tabs with counts, and a Free or Paid label on each row.
- **Free model**: approving it publishes it as a free download.
- **Paid model**: approving it ("Approve quality → send to Pricing") moves it to Waiting for price.

### Pricing page: `/console/pricing`

Console menu item "Pricing". Code: `pages/Admin/AdminPricingPage.tsx`, `api/pricingApi.ts`,
`types/pricing.ts`.

- **Tabs**: "Waiting for price" and "Live models" (`?tab=live`), each with a count.
- **Filters**: category, subcategory, search by name or model ID, upload batch, sort.
- **List**: tick models on any page, up to 200 in total. Each row shows the model, category,
  polygons, its **hours** (a box in the Waiting tab, saved when it loses focus), each **variation**
  the model has with its price ("Not set" until priced), and the "From" price.
- **Model Pricing box** (Waiting tab, on the left of the list): one line, "Base price = Hours ×
  [multiplier]". Every variation the model has costs the base price.
- **Calculate prices (N)**: sends the ticked models and the boxes to `calculate`. The new price shows
  beside each variation in the list ("Not set → $80.00"). A model that cannot be priced shows why.
  Changing the selection, the multiplier or any hours clears the calculation.
- **Publish selected (N)**: enabled only after a calculation. A summary first (how many are priced and
  how many will stay waiting), then `publish`, then the results with the reason for each model that
  stayed waiting. A 409 clears the calculation and asks for a new one.
- Models with a pending re-upload show an "Update in QA" label.
- **Live tab: Edit prices** (`pages/Admin/LivePriceEditor.tsx`): each live row has an "Edit prices"
  button under its variations. It turns that row's prices into boxes (one per variation, whole
  dollars); one row at a time. **Save** (enabled once a price changed) opens a confirm in the row
  ("GLB Only: $45 → $52 ... live on the store straight away") with **Confirm** and **Back**;
  **Cancel** closes without saving. Confirm sends `pricing/live/`; a 409 closes the editor and reloads
  the list. The Live tab has no Model Pricing box and no publish; its hours stay read-only.


### Shop

- **Product page**: the sale price, the normal price crossed out, the "-N%" badge, and
  "Sale ends …" in the visitor's own time when the sale has an end.
- **Product card**: "-N%" instead of "Sale".

## Single zip (a model with only the Whole File zip)

A model whose **only** package is the Whole File zip (no variations) is a **single-zip model**
(`products.packages.is_single_zip`). It is sold as that one package, at the price it was given, with
no variations, no All variations and no 25% off.

- **Pricing page**: it is listed and ticked with every other model (no separate section since
  2026-12-08). Its price is the base price, `round(hours x rate)` in whole dollars (half up), like
  every other package. QA is unchanged: every model goes through it and is approved there.
- **Selling**: the product page lists the one zip at its price (no All variations). The cart,
  checkout and an admin order accept the Whole File kind **only** for a single-zip model (they
  refuse it for a model with variations). Publishing needs its price, like any package.
- **Delivery**: after payment the buyer downloads that zip from the private bucket. An owned zip
  cannot be bought again.

## Whole File beside one variation (say 3ds Max + Whole File)

A model with **exactly one variation and the Whole File zip** has no All variations line (it needs
two packages), so its Whole File zip is sold as a package of its own, next to that variation
(`products.packages.sells_whole`). Decided 2026-12-08.

- **Pricing page**: its variation and its Whole File both cost the base price. Example: 26 hours x
  1.5 = 39, so 3ds Max 39 and Whole File 39. (Changed 2026-12-10; before, each had its own percent
  of the base.)
- **Live models**: **Edit prices** shows both boxes. A model published before this rule has no
  Whole File price: its Whole File is not shown or sold until the admin types one there (the rate
  is not stored, so it cannot be worked out again). The publish check does not require that price
  (a priced Whole File is checked like any package), so such a model can still be saved.
- **Selling**: the product page lists both at their prices; ticking one unticks the other, since
  Whole File holds the variation. The cart keeps only one of them: the latest pick replaces the
  other. A Whole File buyer owns every package (the variation cannot be bought again) and
  downloads every file, as with an old Whole File line; a buyer of the variation can still buy
  Whole File at its full price (no upgrade pricing).

## All variations (the bundle)

**Not offered for models priced on the Pricing page since 2026-12-10**: publishing sets the model's
`bundle_discount_percent` to 0, and a discount of 0 turns the offer off. Models published before
keep their discount (25% by default) until they are priced again. The selling code below is
unchanged.

A model is sold per package, and as **All variations**: every package the buyer does not own yet in
one download, at **25% off** their total (the model's `bundle_discount_percent`). Code: `products/packages.py` (`bundle_quote`,
`BUNDLE_KIND = "bundle"`, `BUNDLE_DISCOUNT_PERCENT`), the cart and order line kind `bundle`.

- **Price** = (the sum of the effective prices of the single packages the buyer does not own) x 75%,
  rounded half up to whole dollars. With two or more variations the Whole File zip is never
  priced; its row has no price (a single-zip model and Whole File beside one variation are the
  exceptions, see above).
- **Offered only when** the model has its Whole File zip, **no single package is on sale** (a
  running sale on any package means no bundle), and **at least two packages are left to buy**. A
  model with one package gets no bundle.
- **Cart**: one line, kind `bundle`, quantity 1, title "<model> - All variations". Adding it
  replaces the model's single-package lines; adding a single package removes it. It is priced for
  the buyer on every cart read and at checkout, so a sale that starts later, or a package bought
  meanwhile, changes or removes it (the line shows as unavailable and is not charged).
- **API**: the public product detail has `bundle` ({eligible, reason, kinds, subtotal, price}) for
  a buyer who owns nothing; the buyer's own price is `GET /api/v1/cart/bundle-quote/?product_id=`
  (signed in). `packages` no longer lists Whole File and `bundle_saving` is gone.
- **Order and delivery**: the order line has kind `bundle` at the bundle price. The buyer owns every
  package (so no single package can be bought again) and downloads **the Whole File zip only**
  (`orders/entitlements.py`: `kinds_of_line`, `download_kinds_of_line`). An old Whole File line,
  and a line from before packages, still give every file.
