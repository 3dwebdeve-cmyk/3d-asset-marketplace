import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'

import { getReviewEligibility, setRating } from '../../api/reviewsApi'
import { AuthEntryButton } from '../auth/AuthEntryButton'
import { getApiErrorMessage } from '../../lib/apiError'
import { RATING_STARS, ratingSummaryText } from '../../lib/ratings'
import { toast } from '../../lib/toast'
import { useAuthStore } from '../../store/authStore'
import type { PublicProductDetail } from '../../types/product'
import type { RatingResult, ReviewEligibility } from '../../types/review'

interface ModelRatingProps {
  productId: string
  catalogSlug: string
  averageRating: string
  reviewCount: number
}

/**
 * "Rate this model": one star rating per signed-in user, apart from the comment thread. Anyone
 * signed in may rate a free model; a paid model only its buyers (the server decides, through
 * the eligibility answer it shares with ReviewsSection). The Worker draws the signed-out form
 * (worker/productDetail.ts).
 */
export function ModelRating({ productId, catalogSlug, averageRating, reviewCount }: ModelRatingProps) {
  const location = useLocation()
  const queryClient = useQueryClient()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const accessToken = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const isSignedIn = isAuthenticated && Boolean(accessToken)
  const [hovered, setHovered] = useState<number | null>(null)

  const eligibilityKey = ['reviews', 'eligibility', 'product', productId, userId]
  const eligibility = useQuery({
    queryKey: eligibilityKey,
    queryFn: () => getReviewEligibility('product', productId),
    enabled: isSignedIn && Boolean(productId),
  })

  const mutation = useMutation({
    mutationFn: (stars: number) => setRating('product', productId, stars),
    onSuccess: (result: RatingResult) => {
      queryClient.setQueryData<ReviewEligibility>(eligibilityKey, (old) =>
        old ? { ...old, my_rating: result.my_rating } : old)
      queryClient.setQueryData<PublicProductDetail>(['public-product-detail', catalogSlug], (old) =>
        old ? { ...old, average_rating: result.average_rating, review_count: result.review_count } : old)
      void queryClient.invalidateQueries({ queryKey: ['public-products'] })
      toast.success('Rating saved.')
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not save your rating.'))
    },
  })

  const canRate = eligibility.data?.can_rate ?? false
  const myRating = mutation.isPending ? mutation.variables ?? null : eligibility.data?.my_rating ?? null
  const shown = hovered ?? myRating ?? 0
  const note = eligibility.isLoading
    ? 'Checking whether you can rate this model…'
    : !canRate
      ? 'Buy this model to rate it.'
      : myRating
        ? `Your rating: ${myRating} out of 5. Choose again to change it.`
        : 'Choose 1 to 5 stars.'

  return (
    <section className="model-rating" aria-labelledby="model-rating-heading">
      <div className="model-rating__text">
        <h2 id="model-rating-heading" className="model-rating__title">Rate this model</h2>
        <p className="model-rating__summary">
          {ratingSummaryText({ average_rating: averageRating, review_count: reviewCount })}
        </p>
      </div>
      {!isSignedIn ? (
        <AuthEntryButton mode="login" returnTo={location.pathname} className="model-rating__sign-in">
          Sign in to rate
        </AuthEntryButton>
      ) : (
        <div className="model-rating__control">
          <div
            className="model-rating__stars"
            role="radiogroup"
            aria-label="Your rating"
            onMouseLeave={() => setHovered(null)}
          >
            {RATING_STARS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={myRating === value}
                aria-label={`${value} star${value === 1 ? '' : 's'}`}
                className={`model-rating__star${shown >= value ? ' model-rating__star--active' : ''}`}
                disabled={!canRate || mutation.isPending}
                onMouseEnter={() => { if (canRate) setHovered(value) }}
                onFocus={() => setHovered(value)}
                onBlur={() => setHovered(null)}
                onClick={() => {
                  if (value !== myRating) mutation.mutate(value)
                }}
              >
                ★
              </button>
            ))}
          </div>
          <p className="model-rating__note" aria-live="polite">{note}</p>
        </div>
      )}
    </section>
  )
}
