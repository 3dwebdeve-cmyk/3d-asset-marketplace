export type ReviewProductType = 'product' | 'plugin'

export interface ReviewAuthor {
  id: string
  full_name: string
  avatar?: string
}

export interface Review {
  id: string
  product_type: ReviewProductType
  product_id: string
  rating: number | null
  review_text: string
  author: ReviewAuthor
  replies?: ReviewReply[]
  like_count?: number
  dislike_count?: number
  viewer_reaction?: ReviewReactionValue | null
  created_at: string
  updated_at: string
}

export type ReviewReactionValue = 'like' | 'dislike'

export interface ReviewReply {
  id: string
  parent_id: string | null
  text: string
  author: ReviewAuthor
  like_count?: number
  dislike_count?: number
  viewer_reaction?: ReviewReactionValue | null
  created_at: string
}

export interface ReviewReactionResult {
  like_count: number
  dislike_count: number
  viewer_reaction: ReviewReactionValue | null
}

export interface ReviewEligibility {
  can_review: boolean
  can_rate?: boolean
  /** The user's own stars (1-5), or null before they rate. */
  my_rating?: number | null
  has_reviewed: boolean
  review: Review | null
}

export interface RatingResult {
  my_rating: number
  /** The item's new average over visible ratings, e.g. "4.50". */
  average_rating: string
  review_count: number
}

export interface ReviewCreatePayload {
  product_type: ReviewProductType
  product_id: string
  rating?: number | null
  review_text?: string
}

export interface PaginatedReviews {
  count: number
  next: string | null
  previous: string | null
  results: Review[]
}

export interface ReviewListParams {
  product_type: ReviewProductType
  product_id: string
  ordering?: 'created_at' | '-created_at' | 'rating' | '-rating'
  page?: number
  page_size?: number
}

export interface AdminReviewCatalog {
  name: string
  slug: string
}

export interface AdminReview {
  id: string
  product_type: ReviewProductType
  product_id: string
  rating: number | null
  review_text: string
  is_hidden: boolean
  author: ReviewAuthor
  author_email: string
  catalog: AdminReviewCatalog | null
  created_at: string
  updated_at: string
}

export interface PaginatedAdminReviews {
  count: number
  next: string | null
  previous: string | null
  results: AdminReview[]
}

export interface AdminReviewListParams {
  product_type?: ReviewProductType
  product_id?: string
  is_hidden?: boolean
  search?: string
  ordering?: string
  page?: number
  page_size?: number
}
