import type { CustomerOrderItem } from '../types/order'
import { downloadDeadlineLabel } from './downloadTerms'

/**
 * "4 downloads left · until 14 Dec 2026, 3:05 PM" for a purchase that still has some (before
 * the first download: "· 7 days from your first download"), else null.
 */
export function downloadsLeftLabel(item: CustomerOrderItem): string | null {
  if (!item.can_download) return null
  const left = item.downloads_left
  const count = `${left} ${left === 1 ? 'download' : 'downloads'} left`
  if (!item.download_window_days) return count
  return `${count} · ${downloadDeadlineLabel(item.downloads_expire_at, item.download_window_days)}`
}

/** Why a paid purchase gives no more downloads, or null while it still does. */
export function downloadsEndedLabel(item: CustomerOrderItem): string | null {
  if (item.downloads_expired) return `The ${item.download_window_days} days to download ended`
  if (item.downloads_used_up) return `All ${item.downloads_limit} downloads used`
  return null
}
