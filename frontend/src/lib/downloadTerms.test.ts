import { describe, expect, it } from 'vitest'

import { downloadDeadlineLabel, downloadTermsText, downloadWindowEnded } from './downloadTerms'

describe('downloadTerms', () => {
  it('states the rule shown before paying', () => {
    expect(downloadTermsText()).toBe(
      'After payment you can download your purchase as often as you need for 10 hours. After that, buy it again to download it again.',
    )
  })

  it('names the deadline, or the hours when it is not known', () => {
    expect(downloadDeadlineLabel(null)).toBe('for 10 hours after payment')
    expect(downloadDeadlineLabel('2099-01-08T10:00:00Z')).toMatch(/^until /)
  })

  it('knows when the download hours have ended', () => {
    const now = new Date('2026-12-04T12:00:00Z')
    expect(downloadWindowEnded('2026-12-04T11:59:59Z', now)).toBe(true)
    expect(downloadWindowEnded('2026-12-04T12:00:01Z', now)).toBe(false)
    expect(downloadWindowEnded(null, now)).toBe(false)
  })
})
