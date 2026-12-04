import { describe, expect, it } from 'vitest'

import { downloadDeadlineLabel, downloadTermsText, downloadWindowEnded } from './downloadTerms'

describe('downloadTerms', () => {
  it('states the rule shown before paying', () => {
    expect(downloadTermsText()).toBe(
      'Each purchase includes 5 downloads, available for 7 days from your first download.',
    )
  })

  it('has no deadline before the first download', () => {
    expect(downloadDeadlineLabel(null)).toBe('7 days from your first download')
    expect(downloadDeadlineLabel('2099-01-08T10:00:00Z')).toMatch(/^until /)
  })

  it('knows when the window has ended', () => {
    const now = new Date('2026-12-04T12:00:00Z')
    expect(downloadWindowEnded('2026-12-04T11:59:59Z', now)).toBe(true)
    expect(downloadWindowEnded('2026-12-04T12:00:01Z', now)).toBe(false)
    expect(downloadWindowEnded(null, now)).toBe(false)
  })
})
