# Sales pipeline

How sale campaigns work: an administrator puts live models on sale for a time, and buyers see
the sale on the store. This file is the contract for the code in `backend/products/sales*.py`
and the Sales pages. Prices themselves are in [PRICING_PIPELINE.md](PRICING_PIPELINE.md);
packages in [PACKAGES_PIPELINE.md](PACKAGES_PIPELINE.md).

```
Admin, /console/sales, New sale
  tick live paid models (Pricing filters), name, % off, start and end (IST)
  Preview (sale price per package) -> Create (confirm)
    -> each package gets its sale price with the sale's start and end
Scheduled  --start time-->  Running  --end time / End now-->  Ended
    \--Cancel--> Cancelled
Buyers: banner + /sales page + sale name on cards and the product page, only while Running
```

## Rules

- **Who can join:** `published` paid USD models (free and waiting models cannot). At most 200 models
  per action.
- **One open sale per model:** a model is in at most one sale that is scheduled or running. It
  can join another sale once it is removed or its sale is over.
- **Percent:** a whole number from 1 to 90. Over 50 needs `confirm_percent` equal to the percent
  (the page asks for it typed again).
- **Sale price** of each priced package = `round(price × (100 − percent) / 100)` in **whole
  dollars, half up** (`products.sales.sale_price`; the page uses the same rule in
  `lib/saleTime.ts`). A package whose sale price would not be below its price, or would be under
  1 dollar, keeps its normal price (no sale on that package). A model where no package gets a
  discount cannot join.
- **Times:** picked in IST on the page and sent with `+05:30`; stored in UTC. A time without a
  zone is refused. A start in the past means now. The end is after the start, in the future,
  and at most one year after the start.
- **While running:** the name, the end and the models can change; the **percent and the start
  are locked**. While scheduled, everything can change.
- **End now** (running) and **Cancel** (scheduled) take the sale prices off every model at once.
  An ended or cancelled sale cannot change; it stays as history with its models.

## Storage

- `Sale`: name, percent, `starts_at`, `ends_at`, `ended_early_at`, `cancelled_at`, `created_by`.
  The status is worked out from these (`Sale.status()`): cancelled, ended
  (`ended_early_at or ends_at` passed), scheduled (before `starts_at`), else running.
- `SaleItem`: a model in a sale; `removed_at` keeps a removed model as history.
- Each **package** (`ProductFile`) holds its sale: `discount_price`, `discount_starts_at`,
  `discount_ends_at`. `PricedMixin.active_discount_price` returns the sale price only between
  start and end, so cart, checkout, orders and the API switch a sale on and off at those times
  with no job. The product's own price fields are the summary of its cheapest package
  (`sync_summary_price`, which copies the start too).
- `Product.sale` points at the model's sale for the labels. It is only a pointer: always read it
  with `Sale.status()`; the maintenance loop clears pointers to sales that are over.
- Maintenance loop `end_expired_discounts`: clears ended sale fields on packages (history
  `sale_ended`) and releases `Product.sale` pointers to ended or cancelled sales.

## With the rest of the store

- **Live price edit** (Pricing page, Live models): while the model's sale is open, a changed
  package gets the sale's percent off its new price (or no sale if that rounds to no discount);
  the confirm shows the new sale price. Otherwise a stored sale is cleared, as before.
- **Publish** from Waiting for price and the free-upload paths clear a package's sale, start
  included (those models are not in sales).
- **All variations bundle:** not offered while any package of the model is on sale (existing rule).
- **Price history:** every change a sale makes to a package is a `ProductPriceChange` with source
  `sale` and `batch_id` `sale-<sale id>`, with the admin who did it. The admin log gets
  `sale_create`, `sale_update`, `sale_add_models`, `sale_remove_models`, `sale_end`, `sale_cancel`.
- **Public cache:** product API responses carry `max-age=30, s-maxage=60`, so a start or end can
  take about a minute to show on a cached page. Checkout always charges the live server price.

## Admin API: `/api/v1/admin/products/sales/`

Administrators only. Every change asks for a fresh authenticator code (step-up); reads and the
preview do not.

| Call | Body / result |
|---|---|
| `GET sales/` | Paginated sales: `id`, `name`, `percent`, `starts_at`, `ends_at`, `ended_early_at`, `cancelled_at`, `status`, `models` |
| `POST sales/preview/` | `product_ids`, `percent` → `rows` (each package `price` → `sale_price`, or `error`), `summary`, `preview_token`. Changes nothing |
| `POST sales/` | `name`, `percent`, `starts_at`, `ends_at`, `product_ids`, `preview_token`, `confirm_percent` → 201 `sale`, `added`, `skipped` (with reasons). **409** when the preview is stale |
| `GET sales/<id>/` | The sale and its models with each package's price and sale price |
| `PATCH sales/<id>/` | Any of `name`, `ends_at`; `percent` (+ `confirm_percent`), `starts_at` only while scheduled. New times or percent are written on every model |
| `POST sales/<id>/models/add/` | `product_ids` → `added`, `skipped` |
| `POST sales/<id>/models/remove/` | `product_ids` → `removed` (back to normal prices at once) |
| `POST sales/<id>/end/` | Running only |
| `POST sales/<id>/cancel/` | Scheduled only |

The Pricing list (`GET pricing/`) also returns each model's open `sale` (`id`, `name`,
`percent`, `status`); the Sales page uses that list to pick models.

## Public API

- Product list and detail: `sale` = `{id, name, percent, ends_at}` while the model's sale runs,
  else `null` (a scheduled sale is not shown).
- `GET /api/v1/sales/`: the running sales that have models on the store, soonest end first:
  `id`, `name`, `percent`, `ends_at`, `models`.
- `GET /api/v1/sales/<id>/models/`: that sale's models as product cards (paginated); 404 when the
  sale is not running.

## Screens

- **Admin, `/console/sales`** (menu "Sales"; `pages/Admin/AdminSalesPage.tsx`,
  `SaleCreatePanel.tsx`, `SaleDetailPanel.tsx`, `SaleModelPicker.tsx`): the list of sales; New
  sale (fields, model picker with the Pricing filters where a model in a sale cannot be ticked,
  Preview, confirm, Create); a sale's details (`?sale=<id>`) with edit, Add models, Remove,
  End now or Cancel, each after a confirm. Ended sales are read-only.
- **Pricing page, Live models:** a model in a sale shows "On sale: <name> −N%" (or "Sale
  scheduled").
- **Banner** (`components/sales/SaleBanner.tsx`), for every visitor while a sale runs, under the
  navigation: one sale "Christmas Sale: 20% off until 31 Dec", several "2 sales on now: up to
  30% off", and "See models on sale" → `/sales`. Closing it stores the running sales' ids in
  `localStorage`; a new sale brings it back. Not shown on `/sales` or in the console.
- **`/sales`** (`pages/Sales/SalesPage.tsx`): one section per running sale with its percent, its
  end and its models as product cards, "Show more" for long sales, and "No sales right now".
- **Product card and product page:** the sale price, the old price crossed out and "-N%" as
  before, plus the sale's name.

## Tests

`products/test_sales_api.py` (rules, API, live edit, loop, public API, query count),
`accounts/test_admin_step_up.py` (every change route asks for the code),
`AdminSalesPage.test.tsx`, `SaleBanner.test.tsx`, `SalesPage.test.tsx`, `saleTime.test.ts`,
`ProductCard.test.tsx`, and step 7 of `e2e/tests/pricing-pipeline.spec.ts`.
