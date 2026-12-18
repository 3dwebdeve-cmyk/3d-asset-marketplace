import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as reviewsApi from '../../api/reviewsApi'
import { useAuthStore } from '../../store/authStore'
import { createTestQueryClient, resetAuthStore, resetToastStore, testUser } from '../../test/test-utils'
import type { ReviewEligibility } from '../../types/review'
import { ModelRating } from './ModelRating'

vi.mock('../../api/reviewsApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/reviewsApi')>('../../api/reviewsApi')
  return { ...actual, getReviewEligibility: vi.fn(), setRating: vi.fn() }
})

const productId = 'b3d66e20-e133-4506-a6c5-a47d2ee5cd00'

function eligibility(overrides: Partial<ReviewEligibility> = {}): ReviewEligibility {
  return { can_review: true, can_rate: true, my_rating: null, has_reviewed: false, review: null, ...overrides }
}

function renderRating(averageRating = '0.00', reviewCount = 0) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter>
        <ModelRating productId={productId} catalogSlug="oak-chair" averageRating={averageRating} reviewCount={reviewCount} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function signIn() {
  useAuthStore.setState({ accessToken: 'token', user: testUser, isAuthenticated: true })
}

beforeEach(() => {
  resetAuthStore()
  resetToastStore()
  vi.mocked(reviewsApi.getReviewEligibility).mockReset()
  vi.mocked(reviewsApi.setRating).mockReset()
})

describe('ModelRating', () => {
  it('asks a signed-out visitor to sign in, and shows the summary', () => {
    renderRating('4.50', 8)
    expect(screen.getByRole('heading', { name: 'Rate this model' })).toBeInTheDocument()
    expect(screen.getByText('4.5 out of 5 · 8 ratings')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in to rate' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(reviewsApi.getReviewEligibility).not.toHaveBeenCalled()
  })

  it('says when nobody has rated yet', () => {
    renderRating()
    expect(screen.getByText('No ratings yet')).toBeInTheDocument()
  })

  it('lets a user who may rate pick stars, and shows the saved rating', async () => {
    signIn()
    vi.mocked(reviewsApi.getReviewEligibility).mockResolvedValue(eligibility())
    vi.mocked(reviewsApi.setRating).mockResolvedValue({ my_rating: 4, average_rating: '4.00', review_count: 1 })
    renderRating()

    expect(await screen.findByText('Choose 1 to 5 stars.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: '4 stars' }))

    await waitFor(() => expect(reviewsApi.setRating).toHaveBeenCalledWith('product', productId, 4))
    expect(await screen.findByText('Your rating: 4 out of 5. Choose again to change it.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '4 stars' })).toHaveAttribute('aria-checked', 'true')
  })

  it('shows a rating given before and does not resend the same stars', async () => {
    signIn()
    vi.mocked(reviewsApi.getReviewEligibility).mockResolvedValue(eligibility({ my_rating: 3 }))
    renderRating('3.00', 1)

    expect(await screen.findByText('Your rating: 3 out of 5. Choose again to change it.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: '3 stars' }))
    expect(reviewsApi.setRating).not.toHaveBeenCalled()
  })

  it('keeps the stars disabled for a paid model the user has not bought', async () => {
    signIn()
    vi.mocked(reviewsApi.getReviewEligibility).mockResolvedValue(eligibility({ can_rate: false }))
    renderRating()

    expect(await screen.findByText('Buy this model to rate it.')).toBeInTheDocument()
    for (const star of screen.getAllByRole('radio')) expect(star).toBeDisabled()
  })
})
