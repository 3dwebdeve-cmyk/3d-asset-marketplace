import { formatDateTime } from './format'

/** Keep in step with the backend's DOWNLOAD_ACCESS_HOURS: hours from payment. */
export const DOWNLOAD_ACCESS_HOURS = 10

/** The rule shown before paying, and in the FAQ. */
export function downloadTermsText(hours: number = DOWNLOAD_ACCESS_HOURS): string {
  return `After payment you can download your purchase as often as you need for ${hours} hours. After that, buy it again to download it again.`
}

/** "until 14 Dec 2026, 3:05 PM" while a purchase's download hours run. */
export function downloadDeadlineLabel(
  expiresAt: string | null | undefined,
  hours: number = DOWNLOAD_ACCESS_HOURS,
): string {
  if (expiresAt) return `until ${formatDateTime(expiresAt)}`
  return `for ${hours} hours after payment`
}

/** The download hours ended (the deadline is in the past). */
export function downloadWindowEnded(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return false
  const end = new Date(expiresAt)
  return !Number.isNaN(end.getTime()) && end.getTime() <= now.getTime()
}
