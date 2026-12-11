import type { CustomerOrderItem } from '../types/order'
import { downloadDeadlineLabel } from './downloadTerms'

/**
 * "Download as often as you need until 14 Dec 2026, 3:05 PM" for a purchase inside its download
 * hours, else null.
 */
export function downloadsLeftLabel(item: CustomerOrderItem): string | null {
  if (!item.can_download) return null
  return `Download as often as you need ${downloadDeadlineLabel(item.downloads_expire_at, item.download_access_hours)}`
}

/** Why a paid purchase gives no more downloads, or null while it still does. */
export function downloadsEndedLabel(item: CustomerOrderItem): string | null {
  if (item.downloads_expired) return `The ${item.download_access_hours} hours to download ended`
  return null
}
