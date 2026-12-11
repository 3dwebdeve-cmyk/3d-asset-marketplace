/**
 * After a deploy, a tab opened before it still asks for the old page files (their names carry a
 * hash, and the deploy replaced them), so opening another page fails with "Failed to fetch
 * dynamically imported module". Reloading fetches the new version, so we do that once, quietly.
 * If the same failure comes back within a minute of that reload, the file is really missing:
 * we stop reloading and let the error show and be reported.
 */

/** The message each browser uses when a page file cannot be loaded. */
const STALE_CHUNK_MESSAGES = [
  /Failed to fetch dynamically imported module/i, // Chrome, Edge
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Unable to preload CSS/i, // Vite, for a page's stylesheet
]

const LAST_RELOAD_KEY = 'stale-chunk-reload-at'
const RETRY_WINDOW_MS = 60_000

export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return STALE_CHUNK_MESSAGES.some((pattern) => pattern.test(message))
}

export interface ReloadDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  reload: () => void
  now: () => number
  /** False while the browser is offline: the file did not fail because of a deploy then. */
  online?: () => boolean
}

/** Builds the handler; the browser pieces are swapped out in tests. */
export function createStaleChunkHandler(deps: () => ReloadDeps) {
  let reloading = false
  /** True when the error is a stale page file and a reload is under way, so it need not be reported. */
  return (error: unknown): boolean => {
    if (!isStaleChunkError(error)) return false
    if (reloading) return true
    const { storage, reload, now, online } = deps()
    // Offline, a reload only swaps the page for the browser's own offline screen. The error is
    // shown instead, and the page tries again by itself when the connection is back (ErrorState).
    if (online && !online()) return false
    try {
      const last = Number(storage.getItem(LAST_RELOAD_KEY) ?? 0)
      if (now() - last < RETRY_WINDOW_MS) return false
      storage.setItem(LAST_RELOAD_KEY, String(now()))
    } catch {
      // No session storage (some private modes): without the guard a reload could loop, so don't.
      return false
    }
    reloading = true
    reload()
    return true
  }
}

export const reloadForStaleChunk = createStaleChunkHandler(() => ({
  storage: window.sessionStorage,
  reload: () => window.location.reload(),
  now: () => Date.now(),
  online: () => navigator.onLine !== false,
}))
