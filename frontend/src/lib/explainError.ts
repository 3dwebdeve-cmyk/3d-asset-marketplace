import { isAxiosError } from 'axios'

import { REFERENCE_PATTERN } from './errorReference'
import { isStaleChunkError } from './staleChunkReload'

/**
 * What went wrong, in words a visitor can act on. Every error box (ErrorState) and the app-wide
 * error page use this, so a visitor never sees a bare "Something went wrong" or technical text.
 */
export type ErrorKind =
  | 'offline'       // the device has no connection
  | 'unreachable'   // online, but our server could not be reached
  | 'timeout'       // our server took too long
  | 'server'        // our server failed (5xx)
  | 'rate_limited'  // too many requests (429)
  | 'not_found'     // 404
  | 'signed_out'    // 401
  | 'forbidden'     // 403
  | 'refused'       // another 4xx: the server's own message says why
  | 'updated'       // a new version of the site was deployed
  | 'bug'           // a mistake in our own page code

export interface ErrorExplanation {
  kind: ErrorKind
  message: string
  /** The code to send to support (E-7K3QA9), when the error was filed under one. */
  reference?: string
}

export const ERROR_MESSAGES: Record<ErrorKind, string> = {
  offline: "You're offline. Check your connection; this will try again when you're back online.",
  unreachable: "We couldn't reach our server. Check your connection, or try again in a minute.",
  timeout: 'Our server took too long to answer. Try again in a minute.',
  server: "Our server isn't answering right now. Try again in a minute.",
  rate_limited: 'Too many requests in the last minute. Wait about a minute, then try again. Nothing is lost.',
  not_found: "This doesn't exist or the link is wrong.",
  signed_out: 'Please sign in to see this.',
  forbidden: "Your account can't open this. Sign in with an account that has access.",
  refused: 'The server could not do this.',
  updated: 'The site was updated. Reload to continue.',
  bug: "This page hit a problem on our side. We've been told about it.",
}

function serverReference(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const reference = (data as { reference?: unknown }).reference
  return typeof reference === 'string' && REFERENCE_PATTERN.test(reference) ? reference : undefined
}

function serverDetail(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined
  const detail = (data as { detail?: unknown }).detail
  return typeof detail === 'string' && detail.trim() ? detail.trim() : undefined
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/**
 * Explain an error. ``reference`` is a code the caller already has for it (the app-wide error
 * page gets one when it reports a crash); a server answer brings its own.
 */
export function explainError(error: unknown, reference?: string): ErrorExplanation {
  const explain = (kind: ErrorKind, message = ERROR_MESSAGES[kind], ref = reference) =>
    ref ? { kind, message, reference: ref } : { kind, message }

  // A page file also fails to load when the connection is gone: that is not a new version.
  if (isStaleChunkError(error)) return explain(isOffline() ? 'offline' : 'updated')

  if (!isAxiosError(error)) {
    if (isOffline()) return explain('offline')
    return explain('bug')
  }

  const response = error.response
  if (!response) {
    if (isOffline()) return explain('offline')
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return explain('timeout')
    return explain('unreachable')
  }

  const { status, data } = response
  if (status >= 500) return explain('server', ERROR_MESSAGES.server, serverReference(data) ?? reference)
  if (status === 429) return explain('rate_limited')
  if (status === 404) return explain('not_found')
  if (status === 401) return explain('signed_out')
  if (status === 403) return explain('forbidden', serverDetail(data) ?? ERROR_MESSAGES.forbidden)
  return explain('refused', serverDetail(data) ?? ERROR_MESSAGES.refused)
}
