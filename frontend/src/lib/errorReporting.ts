/**
 * Sends crashes in a visitor's browser to our own backend (monitoring app), quietly.
 * Each message is sent once per page view and at most a few per page, so a broken page cannot
 * flood the server. Errors from browser extensions and unreadable cross-site errors are skipped.
 */
import { apiClient } from '../api/client'
import { scrubEventData } from './sentry'
import { reloadForStaleChunk } from './staleChunkReload'

export interface ErrorReport {
  message: string
  stack: string
  url: string
}

const MAX_REPORTS_PER_PAGE = 5
const IGNORED = [/chrome-extension:\/\//, /moz-extension:\/\//, /safari-(web-)?extension:\/\//, /^Script error\.?$/, /ResizeObserver loop/]

function describe(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack ?? '' }
  return { message: String(error), stack: '' }
}

/** Builds the reporter; `send` is swapped out in tests. */
export function createErrorReporter(send: (report: ErrorReport) => void) {
  const sent = new Set<string>()
  return (error: unknown): void => {
    const { message, stack } = describe(error)
    if (!message || sent.has(message) || sent.size >= MAX_REPORTS_PER_PAGE) return
    if (IGNORED.some((pattern) => pattern.test(message) || pattern.test(stack))) return
    sent.add(message)
    send(scrubEventData({
      message: message.slice(0, 1000),
      stack: stack.slice(0, 4000),
      url: window.location.pathname,
    }))
  }
}

function postReport(report: ErrorReport): void {
  void fetch(`${apiClient.defaults.baseURL ?? ''}/api/v1/monitoring/client-errors/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => undefined)
}

const reportToBackend = createErrorReporter(postReport)

/**
 * Report one error, unless it is an old page file left over from a deploy: then the page reloads
 * into the new version instead (staleChunkReload.ts). Does nothing in unit tests, which render
 * crashing components on purpose.
 */
export const sendErrorReport: (error: unknown) => void =
  import.meta.env.MODE === 'test'
    ? () => undefined
    : (error) => {
        if (!reloadForStaleChunk(error)) reportToBackend(error)
      }

/** Catch errors nothing else handled: script errors and rejected promises. */
export function installGlobalErrorHandlers(): void {
  // Vite fires this for any page file that fails to load, even where the calling code catches it.
  window.addEventListener('vite:preloadError', (event) => {
    reloadForStaleChunk(event.payload)
  })
  window.addEventListener('error', (event) => sendErrorReport(event.error ?? event.message))
  window.addEventListener('unhandledrejection', (event) => sendErrorReport(event.reason))
}
