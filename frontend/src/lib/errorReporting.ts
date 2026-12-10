/**
 * Sends crashes in a visitor's browser to our own backend (monitoring app), quietly.
 * Each message is sent once per page view and at most a few per page, so a broken page cannot
 * flood the server. Errors from browser extensions and unreadable cross-site errors are skipped.
 */
import { apiClient } from '../api/client'
import { newErrorReference } from './errorReference'
import { scrubEventData } from './sentry'
import { reloadForStaleChunk } from './staleChunkReload'

export interface ErrorReport {
  message: string
  stack: string
  url: string
  /** The code the page shows the visitor for this error (errorReference.ts). */
  reference: string
}

const MAX_REPORTS_PER_PAGE = 5
const IGNORED = [/chrome-extension:\/\//, /moz-extension:\/\//, /safari-(web-)?extension:\/\//, /^Script error\.?$/, /ResizeObserver loop/]

function describe(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack ?? '' }
  return { message: String(error), stack: '' }
}

/**
 * Builds the reporter; `send` is swapped out in tests. It returns the error's reference code,
 * the same one each time the same error comes back in this page view, or undefined when the
 * error was not sent (so a code shown to the visitor can always be found by support).
 */
export function createErrorReporter(send: (report: ErrorReport) => void) {
  const sent = new Map<string, string>()
  return (error: unknown): string | undefined => {
    const { message, stack } = describe(error)
    if (!message) return undefined
    const earlier = sent.get(message)
    if (earlier) return earlier
    if (sent.size >= MAX_REPORTS_PER_PAGE) return undefined
    if (IGNORED.some((pattern) => pattern.test(message) || pattern.test(stack))) return undefined
    const reference = newErrorReference()
    sent.set(message, reference)
    send({
      ...scrubEventData({
        message: message.slice(0, 1000),
        stack: stack.slice(0, 4000),
        url: window.location.pathname,
      }),
      reference,
    })
    return reference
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
 * into the new version instead (staleChunkReload.ts). Returns the reference code to show the
 * visitor, if the report was sent. Does nothing in unit tests, which render crashing components
 * on purpose.
 */
export const sendErrorReport: (error: unknown) => string | undefined =
  import.meta.env.MODE === 'test'
    ? () => undefined
    : (error) => (reloadForStaleChunk(error) ? undefined : reportToBackend(error))

/** Catch errors nothing else handled: script errors and rejected promises. */
export function installGlobalErrorHandlers(): void {
  // Vite fires this for any page file that fails to load, even where the calling code catches it.
  window.addEventListener('vite:preloadError', (event) => {
    reloadForStaleChunk(event.payload)
  })
  window.addEventListener('error', (event) => sendErrorReport(event.error ?? event.message))
  window.addEventListener('unhandledrejection', (event) => sendErrorReport(event.reason))
}
