// Star ratings as text, shared by the app and the Worker (worker/homeRails.ts and
// worker/productDetail.ts draw the same words before the app starts).

export interface RatingNumbers {
  average_rating: string | number
  review_count: number
}

/** The average and count when the model has visible ratings, else null. */
export function ratingNumbers({ average_rating, review_count }: RatingNumbers): { average: number; count: number } | null {
  const average = Number(average_rating)
  const count = Number(review_count) || 0
  if (count <= 0 || !Number.isFinite(average) || average <= 0) return null
  return { average, count }
}

function plural(count: number): string {
  return `${count.toLocaleString('en-US')} rating${count === 1 ? '' : 's'}`
}

/** "4.5 out of 5 · 8 ratings", or "No ratings yet". */
export function ratingSummaryText(numbers: RatingNumbers): string {
  const shown = ratingNumbers(numbers)
  return shown ? `${shown.average.toFixed(1)} out of 5 · ${plural(shown.count)}` : 'No ratings yet'
}

/** A model card's rating line ("4.5 (8)") and its spoken form, or null with no ratings. */
export function cardRating(numbers: RatingNumbers): { text: string; label: string } | null {
  const shown = ratingNumbers(numbers)
  if (!shown) return null
  return {
    text: `${shown.average.toFixed(1)} (${shown.count.toLocaleString('en-US')})`,
    label: `Rated ${shown.average.toFixed(1)} out of 5 from ${plural(shown.count)}`,
  }
}

export const RATING_STARS = [1, 2, 3, 4, 5] as const
