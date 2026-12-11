import { AxiosError, type AxiosResponse } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { newErrorReference, REFERENCE_PATTERN } from './errorReference'
import { ERROR_MESSAGES, explainError } from './explainError'

function answered(status: number, data: unknown = {}): AxiosError {
  return new AxiosError('Request failed', String(status), undefined, undefined, {
    status, statusText: 'Error', data, headers: {}, config: {} as never,
  } as AxiosResponse)
}

function unanswered(code: string): AxiosError {
  return new AxiosError('Network Error', code)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('newErrorReference', () => {
  it('makes readable codes in the shared format', () => {
    const codes = new Set(Array.from({ length: 50 }, () => newErrorReference()))
    for (const code of codes) expect(code).toMatch(REFERENCE_PATTERN)
    expect(codes.size).toBeGreaterThan(45)
    expect([...codes].join('')).not.toMatch(/[01IO]/)
  })
})

describe('explainError', () => {
  it('says the device is offline when it is', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(explainError(unanswered('ERR_NETWORK'))).toEqual({ kind: 'offline', message: ERROR_MESSAGES.offline })
    // A page file that could not be fetched offline is not a new version of the site.
    expect(explainError(new TypeError('Failed to fetch dynamically imported module: /a.js')).kind).toBe('offline')
  })

  it('tells an unreachable server from a slow one', () => {
    expect(explainError(unanswered('ERR_NETWORK')).kind).toBe('unreachable')
    expect(explainError(unanswered('ECONNABORTED')).kind).toBe('timeout')
  })

  it('carries the reference a failed server answer brings', () => {
    const explanation = explainError(answered(500, { detail: 'Our server hit a problem.', reference: 'E-7K3QA9' }))
    expect(explanation).toEqual({ kind: 'server', message: ERROR_MESSAGES.server, reference: 'E-7K3QA9' })
  })

  it('ignores a reference that is not one of ours', () => {
    expect(explainError(answered(502, { reference: '<b>x</b>' })).reference).toBeUndefined()
    expect(explainError(answered(503, '<html>Bad gateway</html>')).kind).toBe('server')
  })

  it('maps the common statuses to what the visitor can do', () => {
    expect(explainError(answered(404)).kind).toBe('not_found')
    expect(explainError(answered(401)).kind).toBe('signed_out')
    expect(explainError(answered(429)).kind).toBe('rate_limited')
    expect(explainError(answered(403, { detail: 'Administrators only.' }))).toEqual({
      kind: 'forbidden', message: 'Administrators only.',
    })
    expect(explainError(answered(400, { detail: 'This sale has ended.' }))).toEqual({
      kind: 'refused', message: 'This sale has ended.',
    })
  })

  it('asks for a reload after a deploy and calls anything else our own bug', () => {
    expect(explainError(new TypeError('Failed to fetch dynamically imported module: /a.js')).kind).toBe('updated')
    expect(explainError(new TypeError('x is undefined'), 'E-AAAAAA')).toEqual({
      kind: 'bug', message: ERROR_MESSAGES.bug, reference: 'E-AAAAAA',
    })
  })
})
