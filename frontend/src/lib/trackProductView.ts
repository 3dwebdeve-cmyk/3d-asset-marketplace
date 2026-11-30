import { useEffect } from 'react'

import { recordProductView } from '../api/analyticsApi'

// One count per item per page load window, so re-renders, StrictMode's double effects and
// going back and forth between two products do not inflate the funnel. Kept in memory only:
// nothing is stored on the device.
const DEDUPE_WINDOW_MS = 30 * 60 * 1000
const lastCounted = new Map<string, number>()

export function trackProductView(itemId: string, now: number = Date.now()): void {
  const id = itemId.trim()
  if (!id) return
  const last = lastCounted.get(id)
  if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return
  lastCounted.set(id, now)

  void recordProductView().catch(() => {
    // Never block the page or show a counting failure to the shopper.
  })
}

/** Counts the first step of the shop funnel when a product or plugin page shows an item. */
export function useTrackProductView(itemId: string): void {
  useEffect(() => {
    trackProductView(itemId)
  }, [itemId])
}

/** Tests only. */
export function resetTrackedProductViews(): void {
  lastCounted.clear()
}
