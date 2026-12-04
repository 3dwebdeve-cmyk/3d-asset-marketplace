import { formatDateTime } from './format'

/** Keep in step with the backend's DOWNLOADS_PER_PURCHASE. */
export const DOWNLOADS_PER_PURCHASE = 5
/** Keep in step with the backend's DOWNLOAD_WINDOW_DAYS: days from a purchase's first download. */
export const DOWNLOAD_WINDOW_DAYS = 7

/** The rule shown before paying, and in the FAQ. */
export function downloadTermsText(
  downloads: number = DOWNLOADS_PER_PURCHASE,
  days: number = DOWNLOAD_WINDOW_DAYS,
): string {
  return `Each purchase includes ${downloads} downloads, available for ${days} days from your first download.`
}

/** "until 14 Dec 2026, 3:05 PM" for a running window; for a purchase not downloaded yet, when its days start. */
export function downloadDeadlineLabel(
  expiresAt: string | null | undefined,
  days: number = DOWNLOAD_WINDOW_DAYS,
): string {
  if (expiresAt) return `until ${formatDateTime(expiresAt)}`
  return `${days} days from your first download`
}

/** The download window ended (the deadline is in the past). */
export function downloadWindowEnded(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return false
  const end = new Date(expiresAt)
  return !Number.isNaN(end.getTime()) && end.getTime() <= now.getTime()
}
