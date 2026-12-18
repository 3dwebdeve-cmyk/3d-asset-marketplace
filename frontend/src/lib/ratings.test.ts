import { describe, expect, it } from 'vitest'

import { cardRating, ratingNumbers, ratingSummaryText } from './ratings'

describe('ratings as text', () => {
  it('shows the average and count only when people have rated', () => {
    expect(ratingNumbers({ average_rating: '4.50', review_count: 8 })).toEqual({ average: 4.5, count: 8 })
    expect(ratingNumbers({ average_rating: '0.00', review_count: 0 })).toBeNull()
    // A stale average with no visible ratings left is not shown.
    expect(ratingNumbers({ average_rating: '3.00', review_count: 0 })).toBeNull()
    expect(ratingNumbers({ average_rating: 'oops', review_count: 2 })).toBeNull()
  })

  it('words the summary on the model page', () => {
    expect(ratingSummaryText({ average_rating: '4.50', review_count: 8 })).toBe('4.5 out of 5 · 8 ratings')
    expect(ratingSummaryText({ average_rating: '5.00', review_count: 1 })).toBe('5.0 out of 5 · 1 rating')
    expect(ratingSummaryText({ average_rating: '0.00', review_count: 0 })).toBe('No ratings yet')
  })

  it('words the card line and its spoken form', () => {
    expect(cardRating({ average_rating: '4.25', review_count: 1200 })).toEqual({
      text: '4.3 (1,200)',
      label: 'Rated 4.3 out of 5 from 1,200 ratings',
    })
    expect(cardRating({ average_rating: '0.00', review_count: 0 })).toBeNull()
  })
})
