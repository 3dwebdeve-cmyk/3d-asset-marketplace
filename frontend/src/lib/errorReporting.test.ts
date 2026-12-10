import { describe, expect, it, vi } from 'vitest'

import { createErrorReporter, type ErrorReport } from './errorReporting'

function reporter() {
  const sent: ErrorReport[] = []
  const report = createErrorReporter((body) => sent.push(body))
  return { report, sent }
}

describe('createErrorReporter', () => {
  it('sends the error with the page path and no private details', () => {
    const { report, sent } = reporter()
    window.history.pushState({}, '', '/cart?token=abc')

    report(new TypeError('cannot read price of ada@example.com'))

    expect(sent).toHaveLength(1)
    expect(sent[0].message).toBe('TypeError: cannot read price of [filtered-email]')
    expect(sent[0].url).toBe('/cart')
  })

  it('sends each message once and at most five per page', () => {
    const { report, sent } = reporter()
    report(new Error('same'))
    report(new Error('same'))
    for (let i = 0; i < 10; i += 1) report(new Error(`error ${i}`))
    expect(sent).toHaveLength(5)
  })

  it('skips browser extension and unreadable cross-site errors', () => {
    const { report, sent } = reporter()
    const fromExtension = new Error('boom')
    fromExtension.stack = 'Error: boom\n    at chrome-extension://abc/content.js:1:1'
    report(fromExtension)
    report('Script error.')
    report(new Error('ResizeObserver loop completed with undelivered notifications.'))
    expect(sent).toHaveLength(0)
  })

  it('reports non-Error values such as rejected promises', () => {
    const send = vi.fn()
    createErrorReporter(send)('request timed out')
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ message: 'request timed out', stack: '' }))
  })

  it('returns one reference per error and the same one when it comes back', () => {
    const { report, sent } = reporter()
    const first = report(new Error('same'))
    expect(first).toMatch(/^E-[2-9A-HJ-NP-Z]{6}$/)
    expect(report(new Error('same'))).toBe(first)
    expect(sent).toHaveLength(1)
    expect(sent[0].reference).toBe(first)
    expect(report('Script error.')).toBeUndefined()
  })
})