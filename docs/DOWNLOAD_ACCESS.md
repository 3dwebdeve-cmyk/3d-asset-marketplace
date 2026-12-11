# Download access

How long a buyer can download what they paid for.

## The rule

- A paid purchase line (one model package or one plugin) can be downloaded **as often as needed
  for `DOWNLOAD_ACCESS_HOURS` hours (default 10), counted from its payment**.
- After that the line is expired: no download link, and the cart and product page offer the item
  for sale again. The licence never expires; only downloading ends.
- A purchase inside its hours cannot be added to the cart again ("You bought this recently and
  can still download it").
- Free models and free plugins never go through an order and have no time limit.
- Downloads are still counted (`OrderItem.downloads_used`, `DownloadHistory`) for statistics and
  the download spike alert (`DOWNLOAD_ALERT_LINKS_PER_HOUR`). There is no count limit.

## Where it lives

| Part | Place |
| --- | --- |
| Setting | `DOWNLOAD_ACCESS_HOURS` in `backend/config/settings.py` (at least 1) |
| Start of the hours | `OrderService.update_payment_status` sets `OrderItem.download_window_started_at` when the order becomes paid. A line without it counts from its order's creation. |
| Rule | `backend/orders/entitlements.py`: `active_order_lines`, `download_window_ends_at`, `download_window_expired` |
| Refusal | `DownloadService._claim_download` raises `downloads_expired` (HTTP 403) |
| API | Order item: `can_download`, `downloads_expire_at`, `downloads_expired`, `download_access_hours`. Library: `can_download` on each item and file, `downloads_expire_at` on each file. |
| Text before payment | `frontend/src/lib/downloadTerms.ts` (`DOWNLOAD_ACCESS_HOURS`, keep in step with the backend), shown by the checkout waiver, the FAQ and the downloads page |
| Receipt email | `orders/templates/orders/emails/payment_receipt.txt` states the hours and their end (UTC) |

## Deploy notes

- Migration `orders.0012_download_access_hours` restarts the hours of every paid line that exists
  at the deploy, so no existing purchase expires the moment this goes live.
- On Render, `DOWNLOADS_PER_PURCHASE` and `DOWNLOAD_WINDOW_DAYS` are no longer read and can be
  deleted. Set `DOWNLOAD_ACCESS_HOURS` only for a value other than 10.
