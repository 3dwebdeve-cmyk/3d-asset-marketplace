import type { CategoryPublic } from '../types/category'
import type { PaginatedPublicPlugins } from '../types/plugin'
import type { PaginatedPublicProducts, PublicProductDetail } from '../types/product'

/**
 * The public catalog data the Worker served with the page, in
 * <script id="initial-data" type="application/json"> (worker/productPage.ts). The page starts
 * from it instead of asking the API again for the same answers. It is the same public JSON the
 * API returns to anyone, never anything about the visitor.
 */
export interface InitialPageData {
  product?: PublicProductDetail
  /** The product's similar models: the first page of its category, as the page asks for it. */
  related?: PaginatedPublicProducts
  /** The home page's rails and trending categories, as ProductsBrowsePage asks for them. The
   * Worker drew the page from these (worker/homeRails.ts), so the app shows the same cards. */
  home?: {
    products?: PaginatedPublicProducts
    plugins?: PaginatedPublicPlugins
    trendingCategories?: CategoryPublic[]
  }
}

let data: InitialPageData | null | undefined
let readAt = 0

function read(): InitialPageData | null {
  if (data !== undefined) return data
  readAt = Date.now()
  const element = typeof document === 'undefined' ? null : document.getElementById('initial-data')
  try {
    const parsed: unknown = element?.textContent ? JSON.parse(element.textContent) : null
    data = parsed && typeof parsed === 'object' ? (parsed as InitialPageData) : null
  } catch {
    data = null
  }
  return data
}

/** When the served data was taken up, for React Query's staleTime. */
export function initialDataTime(): number {
  read()
  return readAt
}

/** The served product, only for the page it was served with. */
export function initialProduct(slug: string): PublicProductDetail | undefined {
  const product = read()?.product
  return product && product.slug === slug ? product : undefined
}

/** The served similar models, only for the product they were served with. */
export function initialRelated(productId: string): PaginatedPublicProducts | undefined {
  const page = read()
  return page?.product?.id === productId ? page.related : undefined
}

/** The served home page data (only the home page is served with it). */
export function initialHome(): NonNullable<InitialPageData['home']> {
  return read()?.home ?? {}
}

/** For tests: forget what was read. */
export function resetInitialData(): void {
  data = undefined
  readAt = 0
}
