import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as productsApi from '../../api/productsApi'
import * as cartApi from '../../api/cartApi'
import * as paymentsApi from '../../api/paymentsApi'
import * as wishlistApi from '../../api/wishlistApi'
import * as reviewsApi from '../../api/reviewsApi'
import {
  createTestQueryClient,
  resetAuthStore,
  resetAuthUiStore,
  resetToastStore,
  testUser,
} from '../../test/test-utils'
import { useAuthStore } from '../../store/authStore'
import { useAuthUiStore } from '../../store/authUiStore'
import type { PublicProductDetail } from '../../types/product'
import { ProductDetailsPage } from './ProductDetailsPage'
import { Toaster } from '../../components/ui/Toaster'
import { productDetailHtml } from '../../../worker/productDetail'

vi.mock('../../api/productsApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/productsApi')>(
    '../../api/productsApi',
  )
  return {
    ...actual,
    getPublicProduct: vi.fn(),
    listPublicProducts: vi.fn(),
  }
})

vi.mock('../../api/cartApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/cartApi')>('../../api/cartApi')
  return {
    ...actual,
    getCart: vi.fn(),
    addCartItem: vi.fn(),
  }
})

vi.mock('../../api/paymentsApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/paymentsApi')>(
    '../../api/paymentsApi',
  )
  return {
    ...actual,
    createCheckoutSession: vi.fn(),
  }
})

vi.mock('../../api/wishlistApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/wishlistApi')>(
    '../../api/wishlistApi',
  )
  return {
    ...actual,
    listWishlistItems: vi.fn(),
    addWishlistItem: vi.fn(),
    removeWishlistItem: vi.fn(),
  }
})

vi.mock('../../api/reviewsApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/reviewsApi')>(
    '../../api/reviewsApi',
  )
  return {
    ...actual,
    listReviews: vi.fn(),
    getReviewEligibility: vi.fn(),
    createReview: vi.fn(),
  }
})

vi.mock('../../components/viewer/LazyModelViewer', () => ({
  LazyModelViewer: ({ ariaLabel, modelUrl }: { ariaLabel: string; modelUrl: string }) => (
    <div data-testid="lazy-model-viewer" role="group" aria-label={ariaLabel} data-model-url={modelUrl} />
  ),
}))

const categoryId = '44bba207-8a0c-490d-abdf-5a383ed2111b'
const productId = 'b3d66e20-e133-4506-a6c5-a47d2ee5cd00'
const relatedProductId = 'c4e77f31-f244-5617-b7d6-b58e3ff6de11'

const sampleDetail: PublicProductDetail = {
  id: productId,
  name: 'Cyberpunk Drone 3D',
  slug: 'cyberpunk-drone-3d',
  description: 'A detailed sci-fi drone for cinematic scenes.',
  short_description: 'Futuristic sci-fi drone asset',
  price: '49.99',
  currency: 'USD',
  discount_price: '39.99',
  thumbnail: 'https://cdn.example.com/thumb.jpg',
  preview_model: 'https://cdn.example.com/preview.glb',
  preview_video: '',
  polygon_count: 12000,
  vertex_count: 8000,
  software_used: 'Blender',
  pbr_ready: true,
  license_type: 'standard',
  average_rating: '4.80',
  review_count: 12,
  total_downloads: 120,
  category: { id: categoryId, name: 'Sci-Fi Assets', slug: 'sci-fi-assets' },
  packages: [
    {
      kind: 'whole',
      label: 'Whole File',
      description: 'Everything in one download: every package of this model.',
      file_size: 1048576,
      price: '49.99',
      discount_price: '39.99',
      effective_price: '39.99',
      sale_ends_at: null,
    },
  ],
  bundle: { eligible: false, reason: '', kinds: [], subtotal: '0.00', price: '0.00', discount_percent: '25' },
  images: [
    {
      id: 'img-1',
      image_url: 'https://cdn.example.com/a.jpg',
      display_order: 0,
      is_primary: true,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'img-2',
      image_url: 'https://cdn.example.com/b.jpg',
      display_order: 1,
      is_primary: false,
      created_at: '2026-01-01T00:00:00Z',
    },
  ],
  files: [
    {
      id: 'file-1',
      file_name: 'drone.glb',
      file_format: 'glb',
      file_size: 1024,
      version: '1.0',
      is_preview: true,
    },
  ],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

const relatedList = {
  count: 2,
  next: null,
  previous: null,
  results: [
    {
      id: productId,
      name: 'Cyberpunk Drone 3D',
      slug: 'cyberpunk-drone-3d',
      short_description: 'Futuristic sci-fi drone asset',
      price: '49.99',
      currency: 'USD',
      discount_price: '39.99',
      thumbnail: '',
      software_used: 'Blender',
      category: { id: categoryId, name: 'Sci-Fi Assets', slug: 'sci-fi-assets' },
      license_type: 'standard' as const,
      average_rating: '4.80',
      review_count: 0,
      total_downloads: 120,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: relatedProductId,
      name: 'Neon Hoverbike',
      slug: 'neon-hoverbike',
      short_description: 'Street-ready hoverbike',
      price: '59.00',
      currency: 'USD',
      discount_price: null,
      thumbnail: '',
      software_used: 'Maya',
      category: { id: categoryId, name: 'Sci-Fi Assets', slug: 'sci-fi-assets' },
      license_type: 'extended' as const,
      average_rating: '4.20',
      review_count: 0,
      total_downloads: 40,
      created_at: '2026-01-03T00:00:00Z',
    },
  ],
}

function renderProductDetails(initialPath = '/products/cyberpunk-drone-3d') {
  const queryClient = createTestQueryClient()
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/products/:slug" element={<ProductDetailsPage />} />
          <Route path="/login" element={<div>Login page</div>} />
          <Route path="/products" element={<div>Browse page</div>} />
          <Route path="/3d-models" element={<div>3D Models catalog page</div>} />
        </Routes>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
  HTMLDialogElement.prototype.close ??= function () { this.open = false }
  vi.clearAllMocks()
  resetAuthStore()
  resetAuthUiStore()
  resetToastStore()
  vi.mocked(productsApi.getPublicProduct).mockResolvedValue(sampleDetail)
  vi.mocked(productsApi.listPublicProducts).mockResolvedValue(relatedList)
  vi.mocked(wishlistApi.listWishlistItems).mockResolvedValue({
    count: 0,
    next: null,
    previous: null,
    results: [],
  })
  vi.mocked(cartApi.getCart).mockResolvedValue({
    id: 'cart-id',
    currency: 'USD',
    subtotal: '0.00',
    discount_amount: '0.00',
    total: '0.00',
    item_count: 0,
    total_quantity: 0,
    items: [],
  })
  vi.mocked(reviewsApi.listReviews).mockResolvedValue({
    count: 0,
    next: null,
    previous: null,
    results: [],
  })
  vi.mocked(reviewsApi.getReviewEligibility).mockResolvedValue({
    can_review: false,
    has_reviewed: false,
    review: null,
  })
})

describe('ProductDetailsPage', () => {
  it('scrolls to the top when the product page is opened', async () => {
    const scrollTo = vi.fn()
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      writable: true,
      value: scrollTo,
    })

    renderProductDetails()

    expect(scrollTo).toHaveBeenCalled()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'auto' })
  })

  it('shows a paid model its price on the page, not only inside the packages dialog', async () => {
    vi.mocked(productsApi.getPublicProduct).mockResolvedValue({
      ...sampleDetail,
      packages: [
        sampleDetail.packages[0]!,
        {
          kind: 'glb_only',
          label: 'GLB Only',
          description: 'The model as one GLB file.',
          file_size: 524288,
          price: '19.99',
          discount_price: null,
          effective_price: '19.99',
          sale_ends_at: null,
        },
      ],
    })
    renderProductDetails()

    const from = await screen.findByText('From')
    const dialog = document.querySelector<HTMLDialogElement>('dialog.product-purchase-dialog')!
    expect(dialog).not.toBeNull()
    expect(dialog).not.toHaveAttribute('open')
    expect(dialog.contains(from)).toBe(false)
    expect(within(from.parentElement!).getByText('$39.99')).toBeInTheDocument()
    expect(dialog.contains(screen.getByText(/standard license/i))).toBe(false)
    expect(within(dialog).getByText('GLB Only')).toBeInTheDocument()
  })

  it('loads the public product by slug and renders hero details', async () => {
    renderProductDetails()

    expect(screen.getByLabelText(/loading product details/i)).toBeInTheDocument()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    expect(productsApi.getPublicProduct).toHaveBeenCalledWith('cyberpunk-drone-3d')
    expect(screen.getByText(/standard license/i)).toBeInTheDocument()
    expect(screen.getByText(/-20%/i)).toBeInTheDocument()
    expect(screen.queryByText(/futuristic sci-fi drone asset/i)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /model specifications/i })).toBeInTheDocument()
    expect(screen.queryByText(/^triangles$/i)).not.toBeInTheDocument()
    expect(screen.getByText(/^vertices$/i)).toBeInTheDocument()
    expect(screen.getByText('8,000')).toBeInTheDocument()
    expect(screen.queryByText(/^game ready$/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/^download size$/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/^geometry$/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /close/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /show 3d preview/i })).toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: /interactive 3d preview of cyberpunk drone 3d/i }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('lazy-model-viewer')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /show image 1 of 2/i }))
    expect(screen.queryByTestId('lazy-model-viewer')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /view larger image of cyberpunk drone 3d/i })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /show 3d preview/i }))
    expect(screen.getByTestId('lazy-model-viewer')).toBeInTheDocument()
    expect(document.title).toContain('Cyberpunk Drone 3D')

    expect(screen.queryByRole('link', { name: /browse sci-fi assets/i })).not.toBeInTheDocument()
  })

  describe('search engine tags', () => {
    function structuredData(): Array<Record<string, any>> {
      return [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((node) =>
        [JSON.parse(node.textContent ?? '[]')].flat(),
      )
    }

    it('gives the page a keyword title, a factual description and its own canonical address', async () => {
      renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })

      await waitFor(() => {
        expect(document.title).toMatch(/^Cyberpunk Drone 3D.*3D Model \| AssetHive3D$/)
      })
      // The facts come first, then the hand-written short description.
      expect(document.querySelector('meta[name="description"]')).toHaveAttribute(
        'content',
        'Cyberpunk Drone 3D for Blender. PBR materials, 12,000 polygons. Standard license, $39.99. Futuristic sci-fi drone asset',
      )
      expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
        'href',
        expect.stringMatching(/\/products\/cyberpunk-drone-3d$/),
      )
      expect(document.querySelector('meta[property="og:type"]')).toHaveAttribute('content', 'product')
      expect(document.querySelector('meta[property="og:image"]')).toHaveAttribute(
        'content',
        'https://cdn.example.com/thumb.jpg',
      )
    })

    it('uses the full description when no short description was written', async () => {
      vi.mocked(productsApi.getPublicProduct).mockResolvedValue({ ...sampleDetail, short_description: '' })
      renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })

      await waitFor(() => {
        expect(document.querySelector('meta[name="description"]')).toHaveAttribute(
          'content',
          'Cyberpunk Drone 3D for Blender. PBR materials, 12,000 polygons. Standard license, $39.99. A detailed sci-fi drone for cinematic scenes.',
        )
      })
    })

    it('builds the description only from real facts when no description was written', async () => {
      vi.mocked(productsApi.getPublicProduct).mockResolvedValue({ ...sampleDetail, short_description: '', description: '' })
      renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })

      await waitFor(() => {
        expect(document.querySelector('meta[name="description"]')).toHaveAttribute(
          'content',
          'Cyberpunk Drone 3D for Blender. PBR materials, 12,000 polygons. Standard license, $39.99. Secure checkout and instant download.',
        )
      })
    })

    it('publishes the real price, currency and rating as structured data, nothing invented', async () => {
      renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })

      await waitFor(() => expect(structuredData().some((item) => item['@type'] === 'Product')).toBe(true))
      const product = structuredData().find((item) => item['@type'] === 'Product')!
      expect(product.name).toBe('Cyberpunk Drone 3D')
      expect(product.offers).toMatchObject({
        '@type': 'Offer',
        priceCurrency: 'USD',
        price: '39.99',
        availability: 'https://schema.org/InStock',
      })
      expect(product.aggregateRating).toMatchObject({ ratingValue: 4.8, ratingCount: 12 })
      expect(product.image).toEqual(expect.arrayContaining(['https://cdn.example.com/thumb.jpg']))
    })

    it('adds a breadcrumb trail through the category, shown as a breadcrumb rather than a label above the title', async () => {
      renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })

      await waitFor(() => expect(structuredData().some((item) => item['@type'] === 'BreadcrumbList')).toBe(true))
      const crumbs = structuredData().find((item) => item['@type'] === 'BreadcrumbList')!
      expect(crumbs.itemListElement.map((entry: { name: string }) => entry.name)).toEqual([
        'Home',
        '3D Models',
        'Sci-Fi Assets',
        'Cyberpunk Drone 3D',
      ])
      const trail = screen.getByRole('navigation', { name: /breadcrumb/i })
      expect(within(trail).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
        '/',
        '/3d-models',
        '/3d-models/sci-fi-assets',
      ])
      expect(within(trail).getByText('Cyberpunk Drone 3D')).toHaveAttribute('aria-current', 'page')
      // It sits in the gallery with the title, so both start at the same left edge.
      expect(trail.closest('.product-detail-gallery')).toBe(screen.getByRole('heading', { level: 1 }).closest('.product-detail-gallery'))
      // The category link lives only in the breadcrumb.
      expect(screen.getAllByRole('link', { name: 'Sci-Fi Assets' })).toHaveLength(1)
    })

    it('keeps placeholder demo products out of search results, and indexes real ones', async () => {
      renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })
      expect(document.querySelector('meta[name="robots"]')).toBeNull()
    })

    it('does not index a demo product', async () => {
      vi.mocked(productsApi.getPublicProduct).mockResolvedValue({
        ...sampleDetail,
        category: { id: 'demo', name: 'Demo Assets', slug: 'demo-assets' },
      })
      renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })
      await waitFor(() => {
        expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
      })
    })

    it('removes its tags again when the visitor leaves the page', async () => {
      const { unmount } = renderProductDetails()
      await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })
      await waitFor(() => expect(document.querySelector('link[rel="canonical"]')).not.toBeNull())

      unmount()

      expect(document.querySelector('link[rel="canonical"]')).toBeNull()
      expect(document.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(0)
    })
  })

  it('keeps the image stage when no preview model is available', async () => {
    vi.mocked(productsApi.getPublicProduct).mockResolvedValue({
      ...sampleDetail,
      preview_model: '',
    })

    renderProductDetails()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    expect(screen.queryByTestId('lazy-model-viewer')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /show 3d preview/i })).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /view larger image of cyberpunk drone 3d/i }),
    ).toBeInTheDocument()
  })

  it('does not mount the viewer for unsafe preview_model URLs', async () => {
    vi.mocked(productsApi.getPublicProduct).mockResolvedValue({
      ...sampleDetail,
      preview_model: 'https://cdn.example.com/private/package.zip',
    })

    renderProductDetails()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    expect(screen.queryByTestId('lazy-model-viewer')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('private/package.zip')
  })

  it('shows not-found state for unpublished or missing products', async () => {
    const error = new AxiosError('Not found')
    error.response = {
      status: 404,
      statusText: 'Not Found',
      headers: {},
      config: { headers: {} } as never,
      data: { detail: 'Not found.' },
    }
    vi.mocked(productsApi.getPublicProduct).mockRejectedValue(error)

    renderProductDetails('/products/hidden-desk')

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument()
    })

    expect(screen.getByRole('link', { name: /homepage/i })).toHaveAttribute('href', '/')
  })

  it('shows error state with retry for non-404 failures', async () => {
    vi.mocked(productsApi.getPublicProduct).mockRejectedValue(new Error('network down'))

    renderProductDetails()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /could not load this model/i })).toBeInTheDocument()
    })

    vi.mocked(productsApi.getPublicProduct).mockResolvedValue(sampleDetail)
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })
  })

  it('supports keyboard-accessible image gallery lightbox', async () => {
    const user = userEvent.setup()
    renderProductDetails()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /show image 1 of 2/i }))
    await user.click(
      screen.getByRole('button', { name: /view larger image of cyberpunk drone 3d/i }),
    )

    const dialog = await screen.findByRole('dialog', { name: /image viewer/i })
    expect(within(dialog).getByAltText(/cyberpunk drone 3d 3d model, image 1/i)).toBeInTheDocument()

    await user.keyboard('{ArrowRight}')
    expect(within(dialog).getByAltText(/cyberpunk drone 3d 3d model, image 2/i)).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /image viewer/i })).not.toBeInTheDocument()
    })
  })

  it('prompts guests to sign in for cart and wishlist CTAs', async () => {
    const user = userEvent.setup()
    renderProductDetails()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    expect(screen.queryByRole('button', { name: 'Sign in to buy' })).not.toBeInTheDocument()
    const trigger = screen.getByRole('button', { name: 'See packages & prices' })
    expect(screen.queryByRole('checkbox', { name: 'Whole File' })).not.toBeInTheDocument()
    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Product packages' })
    expect(within(dialog).getByRole('checkbox', { name: 'Whole File' })).toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: 'Sign in to buy' }))
    expect(useAuthUiStore.getState().mode).toBe('login')
    expect(dialog).not.toHaveAttribute('open')
    act(() => useAuthUiStore.getState().close())
    expect(within(dialog).getByRole('checkbox', { name: 'Whole File' })).toBeChecked()
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(dialog).not.toHaveAttribute('open')
    expect(trigger).toHaveFocus()
    expect(
      screen.getByRole('button', { name: /sign in to add cyberpunk drone 3d to wishlist/i }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^buy now$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /share link for/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/sign in to leave a review/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /sign in to add cyberpunk drone 3d to wishlist/i }))

    expect(useAuthUiStore.getState().isOpen).toBe(true)
    expect(useAuthUiStore.getState().mode).toBe('login')
  })

  it('shows working add-to-cart and wishlist controls for authenticated users', async () => {
    const user = userEvent.setup()
    useAuthStore.setState({
      accessToken: 'access-token',
      user: testUser,
      isAuthenticated: true,
      postLogoutRedirect: null,
    })
    vi.mocked(wishlistApi.addWishlistItem).mockResolvedValue({
      id: '11111111-1111-1111-1111-111111111111',
      product_type: 'product',
      product_id: productId,
      catalog: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    })
    vi.mocked(cartApi.addCartItem).mockResolvedValue({
      id: '22222222-2222-2222-2222-222222222222',
      product_type: 'product',
      product_id: productId,
      package_kind: 'whole',
      quantity: 1,
      unit_price: '39.99',
      line_total: '39.99',
      catalog: null,
    })

    renderProductDetails()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Choose packages' }))
    expect(screen.getByRole('checkbox', { name: 'Whole File' })).toBeChecked()
    expect(screen.getByRole('button', { name: /^buy now$/i })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Add selected to cart' }))
    await waitFor(() =>
      expect(vi.mocked(cartApi.addCartItem).mock.calls[0]?.[0]).toEqual({
        product_type: 'product',
        product_id: productId,
        package_kind: 'whole',
        quantity: 1,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /add to wishlist for cyberpunk drone 3d/i }),
    )
    expect(vi.mocked(wishlistApi.addWishlistItem).mock.calls[0]?.[0]).toEqual({
      product_type: 'product',
      product_id: productId,
    })
  })

  it('renders the reviews and comments section below the model description', async () => {
    renderProductDetails()
    await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })
    const heading = await screen.findByRole('heading', { name: /reviews & comments/i })
    expect(heading.closest('.product-hub-detail__media-reviews')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add a comment/i })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /comment/i })).not.toBeInTheDocument()
    await waitFor(() => expect(reviewsApi.listReviews).toHaveBeenCalled())
  })

  it('starts Stripe checkout when Buy now is clicked', async () => {
    const user = userEvent.setup()
    const originalLocation = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: '' },
    })

    useAuthStore.setState({
      accessToken: 'access-token',
      user: testUser,
      isAuthenticated: true,
      postLogoutRedirect: null,
    })
    vi.mocked(cartApi.getCart).mockResolvedValue({
      id: 'cart-id',
      currency: 'USD',
      subtotal: '0.00',
      discount_amount: '0.00',
      total: '0.00',
      item_count: 0,
      total_quantity: 0,
      items: [],
    })
    vi.mocked(cartApi.addCartItem).mockResolvedValue({
      id: '22222222-2222-2222-2222-222222222222',
      product_type: 'product',
      product_id: productId,
      package_kind: 'whole',
      quantity: 1,
      unit_price: '39.99',
      line_total: '39.99',
      catalog: null,
    })
    vi.mocked(paymentsApi.createCheckoutSession).mockResolvedValue({
      checkout_url: 'https://checkout.stripe.com/pay/cs_test_product',
      order_id: 'order-id',
    })

    renderProductDetails()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Choose packages' }))
    expect(screen.getByRole('checkbox', { name: 'Whole File' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: /^buy now$/i }))

    await waitFor(() => {
      expect(cartApi.addCartItem).toHaveBeenCalledWith({
        product_type: 'product',
        product_id: productId,
        package_kind: 'whole',
        quantity: 1,
      })
      expect(paymentsApi.createCheckoutSession).toHaveBeenCalledTimes(1)
      expect(window.location.href).toBe('https://checkout.stripe.com/pay/cs_test_product')
    })

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    })
  })

  it('hides the share control and short summary and excludes package storage paths', async () => {
    renderProductDetails()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /cyberpunk drone 3d/i }),
      ).toBeInTheDocument()
    })

    expect(screen.queryByRole('button', { name: /share link for/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Futuristic sci-fi drone asset')).not.toBeInTheDocument()

    expect(document.body.textContent).not.toMatch(/storage_path/i)
    expect(document.body.innerHTML).not.toContain('secret.zip')
    expect(document.body.textContent).not.toContain('https://cdn.example.com/preview.glb')
  })

  it('renders related products from the same category and excludes the current product', async () => {
    renderProductDetails()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /neon hoverbike/i })).toBeInTheDocument()
    })

    expect(productsApi.listPublicProducts).toHaveBeenCalledWith(
      expect.objectContaining({ category_id: categoryId }),
    )
    expect(
      screen.getAllByRole('heading', { name: /cyberpunk drone 3d/i }).length,
    ).toBe(1)
    // The cards show on their own, with no "Similar products" title above them.
    expect(screen.getByRole('region', { name: 'Similar products' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /similar products/i })).not.toBeInTheDocument()
  })

  describe('similar products beside and below the comments', () => {
    const moreRelated = {
      ...relatedList,
      count: 4,
      results: [
        ...relatedList.results,
        { ...relatedList.results[1], id: 'rel-2', name: 'Orbital Crate', slug: 'orbital-crate' },
        { ...relatedList.results[1], id: 'rel-3', name: 'Plasma Lantern', slug: 'plasma-lantern' },
      ],
    }

    function stubLayout({ wide }: { wide: boolean }) {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: wide,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      )
      // The left column ends 200px below where the sidebar list starts; a card is 150px tall,
      // so one card fits beside the comments.
      const box = (top: number, height: number) =>
        ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('product-detail-layout__media')) return box(0, 500)
        if (this.classList.contains('product-hub-detail__suggestions')) return box(300, 0)
        if (this.parentElement?.classList.contains('product-hub-detail__suggestions')) return box(0, 150)
        return box(0, 0)
      })
    }

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    it('keeps the cards that fit beside the comments in the sidebar and puts the rest below', async () => {
      stubLayout({ wide: true })
      vi.mocked(productsApi.listPublicProducts).mockResolvedValue(moreRelated)
      renderProductDetails()

      const sidebar = await screen.findByRole('region', { name: 'Similar products' })
      const below = await screen.findByRole('region', { name: 'More similar products' })
      expect(within(sidebar).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
        'Neon Hoverbike',
      ])
      expect(within(below).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
        'Orbital Crate',
        'Plasma Lantern',
      ])
    })

    it('puts every similar product below the comments on a narrow screen', async () => {
      stubLayout({ wide: false })
      vi.mocked(productsApi.listPublicProducts).mockResolvedValue(moreRelated)
      renderProductDetails()

      const below = await screen.findByRole('region', { name: 'More similar products' })
      expect(within(below).getAllByRole('heading', { level: 3 })).toHaveLength(3)
      expect(screen.queryByRole('region', { name: 'Similar products' })).not.toBeInTheDocument()
    })
  })

  it('shows nothing at all when the category has no other products', async () => {
    vi.mocked(productsApi.listPublicProducts).mockResolvedValue({ ...relatedList, count: 0, results: [] })
    renderProductDetails()

    await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })
    await waitFor(() => expect(productsApi.listPublicProducts).toHaveBeenCalled())

    expect(screen.queryByRole('region', { name: 'Similar products' })).not.toBeInTheDocument()
    expect(screen.queryByText(/similar products/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Browse all products' })).not.toBeInTheDocument()
  })

  it('shows nothing when similar products fail to load', async () => {
    vi.mocked(productsApi.listPublicProducts).mockRejectedValue(new Error('network'))
    renderProductDetails()

    await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })
    await waitFor(() => expect(productsApi.listPublicProducts).toHaveBeenCalled())

    expect(screen.queryByText(/similar products/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})

describe('ProductDetailsPage sale end', () => {
  it('shows when a running sale ends, in the visitor time zone', async () => {
    const ends = '2099-01-31T13:00:00Z'
    vi.mocked(productsApi.getPublicProduct).mockResolvedValue({ ...sampleDetail, discount_ends_at: ends })
    renderProductDetails()

    const line = await screen.findByText(/^sale ends /i)
    expect(line).toHaveTextContent(
      new Date(ends).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
    )
  })

  it('shows no end line for a sale without an end date', async () => {
    vi.mocked(productsApi.getPublicProduct).mockResolvedValue({ ...sampleDetail, discount_ends_at: null })
    renderProductDetails()

    await screen.findByRole('heading', { level: 1, name: /cyberpunk drone 3d/i })
    expect(screen.queryByText(/^sale ends /i)).not.toBeInTheDocument()
  })
})

// The Worker draws the model page with the app's markup before the app starts
// (worker/productDetail.ts): element for element the same, so nothing moves when the app takes over.
describe('ProductDetailsPage and the Worker\'s model page', () => {
  const spin = Array.from({ length: 36 }, (_, index) => `https://cdn.example.com/360_${String(index + 1).padStart(2, '0')}.jpg`)
  const variants: Record<string, PublicProductDetail> = {
    'on sale, with a 3D preview': { ...sampleDetail, review_count: 0, discount_ends_at: '2027-01-05T10:00:00Z' } as PublicProductDetail,
    'several packages, a 360° view and an All variations offer': {
      ...sampleDetail,
      review_count: 0,
      average_rating: '0.00',
      preview_model: '',
      discount_price: null,
      spin_images: spin,
      sale: { name: 'Winter Sale' },
      images: sampleDetail.images.map((image) => ({ ...image, aspect_ratio: 1.5, edge_colors: { left: '#e9e8e7', right: '#f3f3f2' } })),
      packages: [
        { ...sampleDetail.packages[0], kind: '3ds_max', label: '3ds Max', discount_price: '9.00', price: '12.00', effective_price: '9.00', sale_ends_at: '2027-01-05T10:00:00Z',
          contents: { models: { MAX: 1, FBX: 1 }, textures: 12, texture_formats: ['PNG'], renders: 4 } },
        { ...sampleDetail.packages[0], kind: 'blender', label: 'Blender', discount_price: null, price: '10.00', effective_price: '10.00' },
      ],
      bundle: { eligible: true, reason: '', kinds: ['3ds_max', 'blender'], subtotal: '19.00', price: '15.20', discount_percent: '20' },
    } as unknown as PublicProductDetail,
    free: {
      ...sampleDetail,
      review_count: 0,
      price: '0.00',
      discount_price: null,
      is_free: true,
      license_type: 'extended',
      packages: [
        { ...sampleDetail.packages[0], kind: 'whole', label: 'Whole File', price: '0.00', discount_price: null, effective_price: '0.00' },
        { ...sampleDetail.packages[0], kind: 'blender', label: 'Blender', price: '0.00', discount_price: null, effective_price: '0.00' },
      ],
    } as unknown as PublicProductDetail,
    'no pictures at all': { ...sampleDetail, review_count: 0, thumbnail: '', images: [], preview_model: '' },
  }

  // Signed-out actions are sign-in links on the server page where the app has buttons; the app's
  // picture shape, element ids and loading hints are set apart; all else must be equal.
  const authEntries = ['product-card__wishlist', 'product-detail-reviews__composer-trigger', 'package-options__sign-in', 'model-rating__sign-in']
  function shape(root: Element | null) {
    return Array.from(root?.querySelectorAll('*') ?? [], (el) => {
      const auth = authEntries.some((name) => el.classList.contains(name))
      return [
        auth ? 'AUTH' : el.tagName,
        ...['class', 'href', 'src', 'alt', 'aria-label', 'aria-hidden', 'aria-current', 'aria-expanded', 'aria-haspopup', 'role', 'title', 'type', 'tabindex', 'disabled']
          .map((name) => (auth && (name === 'href' || name === 'type') ? null : el.getAttribute(name))),
        Array.from(el.childNodes, (node) => (node.nodeType === Node.TEXT_NODE ? node.textContent : '')).join(''),
      ].join('|')
    })
  }
  // A model with a 3D preview opens on the viewer in the app; the server page shows the first
  // picture in its place until the viewer takes over. Everything around the stage stays equal.
  function withoutSuggestions(root: Element, withoutStage = false): Element {
    const copy = root.cloneNode(true) as Element
    copy.querySelectorAll('.product-hub-detail__suggestions, .product-hub-detail__suggestions-below, [hidden]').forEach((el) => el.remove())
    if (withoutStage) {
      copy.querySelector('.product-detail-stage > :first-child')?.remove()
      copy.querySelector('.product-detail-stage')?.classList.remove('product-detail-stage--image')
    }
    return copy
  }
  function cards(root: Element, selector: string) {
    return shape(root.querySelector(selector)).length ? Array.from(root.querySelectorAll(`${selector} .product-card`), (card) => shape(card)) : []
  }

  for (const [name, product] of Object.entries(variants)) {
    it(`draws the same page: ${name}`, async () => {
      vi.mocked(productsApi.getPublicProduct).mockResolvedValue(product)
      const { container } = renderProductDetails()
      await screen.findByText('No reviews or comments yet.')
      await screen.findByRole('heading', { name: /neon hoverbike/i })
      const app = container.querySelector('.product-hub-detail')!

      const server = document.createElement('div')
      server.innerHTML = productDetailHtml(product, relatedList.results.filter((item) => item.id !== product.id) as never)
      // The packages button's words follow the saved session hint (src/lib/sessionHint.ts).
      server.querySelectorAll('[data-session="signed-in"]').forEach((el) => el.remove())
      server.querySelectorAll('[data-session="guest"]').forEach((el) => el.replaceWith(el.textContent ?? ''))
      // Wide screens get the app's own pictures; narrow ones lighter stand-ins (the <picture> wrappers).
      server.querySelectorAll('picture').forEach((picture) => {
        const img = picture.querySelector('img')!
        img.setAttribute('src', picture.querySelector('source')!.getAttribute('srcset')!)
        picture.replaceWith(img)
      })
      server.normalize()
      const drawn = server.querySelector('.product-hub-detail')!

      const viewer = app.querySelector('.product-detail-stage__viewer') !== null
      expect(viewer).toBe(Boolean(product.preview_model))
      if (viewer) {
        expect(drawn.querySelector('.product-detail-stage > :first-child img')?.getAttribute('src')).toBe(product.images[0].image_url)
      }
      expect(shape(withoutSuggestions(drawn, viewer))).toEqual(shape(withoutSuggestions(app, viewer)))
      // The similar models: the app places them beside or under the page; the server page has them in both.
      const appCards = [...cards(app, '.product-hub-detail__suggestions'), ...cards(app, '.product-hub-detail__suggestions-below')]
      expect(cards(drawn, '.product-hub-detail__suggestions')).toEqual(appCards)
      expect(cards(drawn, '.product-hub-detail__suggestions-below')).toEqual(appCards)
    })
  }

  it('starts the server page at the shape the app measures, with the picture\'s edge colours', () => {
    const product = variants['several packages, a 360° view and an All variations offer']
    const server = document.createElement('div')
    server.innerHTML = productDetailHtml(product, [])
    expect(server.querySelector<HTMLElement>('.product-detail-gallery')!.style.getPropertyValue('--stage-ratio')).toBe('1.5')
    expect(server.querySelector<HTMLElement>('.product-detail-stage__image')!.style.backgroundImage)
      .toBe('linear-gradient(to right, rgb(233, 232, 231), rgb(243, 243, 242))')
  })
})
