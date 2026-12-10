import { isAxiosError } from 'axios'

import type { ApiErrorResponse } from '../types/auth'
import { explainError } from './explainError'

export function isHttpNotFound(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 404
}

/** The server's rate limit refused the request; asking again after a short wait works. */
export function isHttpTooManyRequests(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 429
}

/** What a page that could not load says when the cause was the rate limit. */
export const TOO_MANY_REQUESTS_MESSAGE =
  'Too many requests in the last minute. Wait about a minute, then press Retry. Nothing is lost.'

/** True only for an authentication rejection. Network and server errors are not auth failures. */
export function isHttpUnauthorized(error: unknown): boolean {
  if (!isAxiosError(error)) {
    return false
  }
  const status = error.response?.status
  return status === 401 || status === 403
}

export const SESSION_REPLACED_MESSAGE =
  'You were signed out because your account was signed in on another device.'

/** True when the server ended this device's session because a newer device signed in. */
export function isSessionReplaced(error: unknown): boolean {
  return (
    isAxiosError(error) &&
    error.response?.status === 401 &&
    (error.response.data as { code?: unknown } | undefined)?.code === 'session_replaced'
  )
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (!isAxiosError<ApiErrorResponse>(error)) {
    return fallback
  }

  // No answer at all: say why (offline, server unreachable, too slow), not the caller's guess.
  if (!error.response) {
    return explainError(error).message
  }

  const status = error.response.status
  const data = error.response.data as unknown

  // A failed server answer brings the code the error was filed under: give it to the visitor.
  const { reference } = explainError(error)
  if (status >= 500 && reference) {
    const detail = data && typeof data === 'object' ? (data as ApiErrorResponse).detail : undefined
    const message = typeof detail === 'string' && detail.trim() ? detail.trim() : fallback
    return `${message} Reference: ${reference}.`
  }

  if (!data) {
    if (status === 429) {
      return 'Too many attempts. Please wait and try again.'
    }
    return fallback
  }

  // Django DEBUG HTML (or other non-JSON bodies) must not be treated as field maps.
  if (typeof data === 'string') {
    // Technical text for developers ("restart the backend") never reaches a visitor.
    return fallback
  }

  if (typeof data !== 'object' || data === null) {
    return fallback
  }

  const payload = data as ApiErrorResponse

  if (typeof payload.detail === 'string' && payload.detail.trim()) {
    return payload.detail
  }

  const messages = Object.entries(payload).flatMap(([key, value]) => {
    if (key === 'code') {
      return []
    }
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === 'string')
    }
    if (typeof value === 'string') {
      return [value]
    }
    return []
  })

  if (messages.length > 0) {
    return messages.join(' ')
  }

  if (status === 429) {
    return 'Too many attempts. Please wait and try again.'
  }

  return fallback
}

/** Machine-readable `code` from an API error body, e.g. `mfa_expired`. */
export function getApiErrorCode(error: unknown): string | undefined {
  if (!isAxiosError(error)) {
    return undefined
  }
  const data = error.response?.data as unknown
  if (data && typeof data === 'object' && 'code' in data) {
    const code = (data as { code: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}
