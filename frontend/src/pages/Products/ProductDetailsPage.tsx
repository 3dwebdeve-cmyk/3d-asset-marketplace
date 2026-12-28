import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Link, useParams } from 'react-router-dom'

import { getPublicProduct, listPublicProducts } from '../../api/productsApi'
import { RatingDisplay } from '../../components/reviews/RatingDisplay'
import { ModelRating } from '../../components/reviews/ModelRating'
import { ReviewsSection } from '../../components/reviews/ReviewsSection'
import { ErrorState } from '../../components/ui/ErrorState'
import { WishlistToggle } from '../../components/wishlist/WishlistToggle'
import type { ModelViewerProps } from '../../components/viewer/ModelViewer'
import {
  buildProductMetaDescription,
  buildProductPageTitle,
  useDocumentSeo,
} from '../../hooks/useDocumentSeo'
import { useCart } from '../../hooks/useCart'
import { useOwnedItems } from '../../hooks/useOwnedItems'
import { initialDataTime, initialProduct, initialRelated } from '../../lib/initialData'
import { licenseLabel, productBreadcrumbs, productPriceSummary, shareImageAlt } from '../../lib/productPage'
import { productFormats } from '../../lib/productSpecifications'
import { isHttpNotFound } from '../../lib/apiError'
import { formatMoney } from '../../lib/format'
import { LICENSE_PATH } from '../../lib/legalDocuments'
import { discountPercent, formatSaleEnd } from '../../lib/pricing'
import { NOINDEX_CATEGORY_SLUGS } from '../../lib/categorySeo'
import { buildBreadcrumbJsonLd, buildProductJsonLd } from '../../lib/seo'
import { useTrackProductView } from '../../lib/trackProductView'
import { useCartUiStore } from '../../store/cartUiStore'
import { useAuthUiStore } from '../../store/authUiStore'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { isFreeProduct } from '../../types/product'
import type { PublicProductDetail } from '../../types/product'
import { ProductCard } from './ProductCard'
import { PackageOptions } from './PackageOptions'
import { ProductImageGallery } from './ProductImageGallery'
import { ProductSpecs } from './ProductSpecs'
import '../../styles/product-details.css'
import '../../styles/product-hub-details.css'
import '../../styles/products-browse.css'

// One extra, because the current product can come back in its own category's list.
const RELATED_PAGE_SIZE = 13
const MAX_RELATED = 12
// Matches the two-column layout in product-hub-details.css; below it the sidebar stacks.
const TWO_COLUMN_QUERY = '(min-width: 960px)'

/**
 * How many similar-product cards fit in the sidebar beside the gallery, description and
 * comments. The rest go in a full-width grid under the comments, so a short comment section
 * leaves no empty space. Measured from the page, and again whenever the left column or the
 * window changes size. Where the page cannot be measured (no matchMedia or ResizeObserver)
 * every card stays in the sidebar.
 */
function useSidebarCardCount(
  total: number,
  mainColumnRef: RefObject<HTMLElement | null>,
  sidebarListRef: RefObject<HTMLElement | null>,
) {
  // null: not measured (yet), so every card stays in the sidebar.
  const [count, setCount] = useState<number | null>(null)
  const cardSize = useRef<{ width: number; height: number } | null>(null)

  const measure = useCallback(() => {
    const main = mainColumnRef.current
    const list = sidebarListRef.current
    if (
      !main ||
      !list ||
      typeof window.matchMedia !== 'function' ||
      typeof ResizeObserver === 'undefined'
    ) {
      setCount(null)
      return
    }
    if (!window.matchMedia(TWO_COLUMN_QUERY).matches) {
      setCount(0)
      return
    }
    const width = list.clientWidth
    const firstCard = list.firstElementChild
    if (firstCard) {
      cardSize.current = { width, height: firstCard.getBoundingClientRect().height }
    }
    const size = cardSize.current
    if (!size || size.width !== width) {
      // No card in the sidebar to measure at this width: put one there, then measure again.
      setCount(Math.min(total, 1))
      return
    }
    if (size.height <= 0) {
      setCount(null)
      return
    }
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0
    const room = main.getBoundingClientRect().bottom - list.getBoundingClientRect().top
    const fit = Math.floor((room + gap) / (size.height + gap))
    setCount(Math.max(0, Math.min(total, fit)))
  }, [total, mainColumnRef, sidebarListRef])

  // After every render that changes the split, measure again before the browser paints.
  useLayoutEffect(measure, [measure, count])

  useEffect(() => {
    const main = mainColumnRef.current
    if (!main || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => measure())
    observer.observe(main)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure, mainColumnRef])

  return count === null ? total : Math.min(count, total)
}
const PC_CASE_VIEWER_PRESENTATION: ModelViewerProps['presentation'] = {
  cameraPosition: [1, 0.5, 1],
}

function useScrollProductPageToTop(resetKey: string): void {
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [resetKey])
}

function ProductDetailSkeleton() {
  return (
    <div className="product-detail-skeleton" aria-label="Loading product details" aria-busy="true">
      <div className="product-detail-skeleton__layout">
        <div className="product-detail-skeleton__gallery" />
        <div className="product-detail-skeleton__info">
          <div className="product-detail-skeleton__line product-detail-skeleton__line--title" />
          <div className="product-detail-skeleton__line product-detail-skeleton__line--short" />
          <div className="product-detail-skeleton__line" />
          <div className="product-detail-skeleton__line product-detail-skeleton__line--medium" />
          <div className="product-detail-skeleton__cta" />
        </div>
      </div>
    </div>
  )
}

type PurchaseIntent = 'buy' | 'cart'

/**
 * A paid model's Buy now and Add to cart buttons, and the popup they open. Buy now always shows
 * the popup (what is inside, or the variations to pick) before payment. Add to cart needs it only
 * when there is something to pick; a model with one package goes straight into the cart.
 */
function PurchaseActions({ product }: { product: PublicProductDetail }) {
  const [intent, setIntent] = useState<PurchaseIntent | null>(null)
  const authOpen = useAuthUiStore((state) => state.isOpen)
  const openCartDrawer = useCartUiStore((state) => state.openDrawer)
  const { isSignedIn, isInCart, addPackages, isPending } = useCart()
  const { ownedPackages } = useOwnedItems()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const open = intent !== null

  const owned = isSignedIn ? ownedPackages(product.id) : null
  const ownsEverything = owned !== null && product.packages.every((item) => owned.has(item.kind))
  const only = product.packages.length === 1 ? product.packages[0].kind : null
  const onlyInCart = isSignedIn && only !== null && isInCart('product', product.id, only)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !authOpen && !dialog.open) dialog.showModal()
    if ((!open || authOpen) && dialog.open) {
      dialog.close()
      triggerRef.current?.focus()
    }
  }, [open, authOpen])

  const show = (next: PurchaseIntent, trigger: HTMLElement) => {
    triggerRef.current = trigger
    setIntent(next)
  }
  const close = () => setIntent(null)

  return (
    <div className="product-hub-detail__actions">
      <button
        type="button"
        className="ui-button ui-button--primary"
        aria-haspopup="dialog"
        onClick={(event) => show('buy', event.currentTarget)}
      >
        {ownsEverything ? 'Download' : 'Buy now'}
      </button>
      {ownsEverything ? null : (
        <button
          type="button"
          className="ui-button ui-button--secondary"
          disabled={isPending}
          onClick={(event) => {
            if (onlyInCart) openCartDrawer()
            else if (isSignedIn && only !== null) addPackages(product.id, [only], openCartDrawer)
            else show('cart', event.currentTarget)
          }}
        >
          {onlyInCart ? 'Go to cart' : 'Add to cart'}
        </button>
      )}
      <dialog
        ref={dialogRef}
        className="product-purchase-dialog"
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault()
          close()
        }}
      >
        <div className="product-purchase-dialog__header">
          <h2 id={titleId}>Product packages</h2>
          <button type="button" aria-label="Close product packages" onClick={close}>×</button>
        </div>
        {/* Kept in the page while closed, as the server page has it (worker/productDetail.ts). */}
        <PackageOptions product={product} isFree={false} intent={intent ?? 'buy'} onLeave={close} />
      </dialog>
    </div>
  )
}

function ProductDetailContent({ product }: { product: PublicProductDetail }) {
  const isFree = isFreeProduct(product)
  const hasDiscount = !isFree && Boolean(
    product.discount_price && Number(product.discount_price) < Number(product.price),
  )
  const salePercent =
    hasDiscount && product.discount_price
      ? discountPercent(product.price, product.discount_price)
      : null
  useTrackProductView(product.id)

  const relatedQuery = useQuery({
    queryKey: ['public-products-related', product.category.id, product.id],
    queryFn: () =>
      listPublicProducts({
        category_id: product.category.id,
        page: 1,
        page_size: RELATED_PAGE_SIZE,
        ordering: '-created_at',
      }),
    // The similar models the page was served with (worker/productPage.ts), when it was this one.
    initialData: () => initialRelated(product.id),
    initialDataUpdatedAt: initialDataTime,
  })

  const relatedProducts =
    relatedQuery.data?.results.filter((item) => item.id !== product.id).slice(0, MAX_RELATED) ?? []
  const mainColumnRef = useRef<HTMLDivElement>(null)
  const sidebarListRef = useRef<HTMLElement>(null)
  const sidebarCount = useSidebarCardCount(relatedProducts.length, mainColumnRef, sidebarListRef)
  const sidebarProducts = relatedProducts.slice(0, sidebarCount)
  const belowProducts = relatedProducts.slice(sidebarCount)

  // The price sits on the page for every visitor; a paid model's packages open in a dialog below it.
  const purchasePanel = (
    <div className="product-hub-detail__purchase">
      <div className="product-hub-detail__purchase-row">
        <div className="product-hub-detail__purchase-info">
          <div className="product-detail-purchase__price">
            {/* With several packages the price shown is the cheapest one. */}
            {!isFree && product.packages.length > 1 ? (
              <span className="product-detail-purchase__price-from">From</span>
            ) : null}
            {isFree ? (
              <span className="product-detail-purchase__price-current">Free</span>
            ) : hasDiscount && product.discount_price ? (
              <>
                <span className="product-detail-purchase__price-current">
                  {formatMoney(product.discount_price, product.currency)}
                </span>
                <span className="product-detail-purchase__price-original">
                  {formatMoney(product.price, product.currency)}
                </span>
                {salePercent !== null ? (
                  <span className="product-detail-badge product-detail-badge--sale">
                    -{salePercent}%
                  </span>
                ) : (
                  <span className="product-detail-badge product-detail-badge--sale">Sale</span>
                )}
              </>
            ) : (
              <span className="product-detail-purchase__price-current">
                {formatMoney(product.price, product.currency)}
              </span>
            )}
          </div>
          {product.sale ? (
            <p className="product-detail-purchase__sale-name">{product.sale.name}</p>
          ) : null}
          {hasDiscount && product.discount_ends_at ? (
            <p className="product-detail-purchase__sale-ends">
              Sale ends {formatSaleEnd(product.discount_ends_at)}
            </p>
          ) : null}

          <p className="product-hub-detail__license">
            <span className="product-hub-detail__license-check" aria-hidden="true">
              ✓
            </span>
            <Link to={`${LICENSE_PATH}#${product.license_type || 'standard'}`}>
              {licenseLabel(product.license_type)} License
            </Link>
          </p>
        </div>
      </div>
      {isFree || product.packages.length === 0 ? (
        <PackageOptions product={product} isFree={isFree} />
      ) : (
        <PurchaseActions key={product.id} product={product} />
      )}
    </div>
  )

  const breadcrumbs = productBreadcrumbs(product)

  return (
    <>
    <div className="product-detail-layout product-hub-detail__layout">
      <div className="product-detail-layout__media" ref={mainColumnRef}>
          <ProductImageGallery
            productName={product.name}
            thumbnail={product.thumbnail}
            images={product.images}
            previewModelUrl={product.preview_model}
            viewerPresentation={product.slug === 'black-gaming-pc-case' ? PC_CASE_VIEWER_PRESENTATION : undefined}
            spinImages={product.spin_images}
            showPreviewModeThumbs
            showStageChrome
            customise={{ href: `/products/${product.slug}/customise`, itemLabel: 'model' }}
            heading={
              <>
                {/* The same trail as the BreadcrumbList in the page's structured data. It sits in the
                    gallery with the title, so the two always start at the same left edge. */}
                <nav className="product-hub-detail__breadcrumbs" aria-label="Breadcrumb">
                  <ol>
                    {breadcrumbs.map((crumb, index) => (
                      <li key={crumb.path}>
                        {index === breadcrumbs.length - 1 ? (
                          <span aria-current="page">{crumb.name}</span>
                        ) : (
                          <Link to={crumb.path}>{crumb.name}</Link>
                        )}
                      </li>
                    ))}
                  </ol>
                </nav>
                <header className="product-hub-detail__header">
                  <div className="product-hub-detail__header-text">
                    <h1 className="product-hub-detail__title">
                      {product.name}
                      <span className="product-hub-detail__verified-badge" title="Verified Asset" role="img" aria-label="Verified asset">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="#1d6bf3" aria-hidden="true">
                          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" fill="#1d6bf3" />
                          <path d="m10 15.17-3.59-3.58L5 13l5 5 9-9-1.41-1.42L10 15.17z" fill="#ffffff" />
                        </svg>
                      </span>
                    </h1>
                    <div className="product-hub-detail__meta">
                      <RatingDisplay
                        averageRating={product.average_rating}
                        reviewCount={product.review_count}
                        variant="detail"
                        className=""
                      />
                    </div>
                  </div>
                </header>
              </>
            }
            description={
              <section className="product-hub-detail__description" aria-labelledby="product-description-heading">
                <h2 id="product-description-heading" className="product-detail-section-title">
                  Description
                </h2>
                <div className="product-hub-detail__description-copy">
                  {product.description || product.short_description || 'No description is available for this asset.'}
                </div>
              </section>
            }
            stageOverlays={
              <WishlistToggle
                productType="product"
                productId={product.id}
                productName={product.name}
                variant="icon"
              />
            }
          />

          <div className="product-hub-detail__media-reviews">
            <ModelRating
              productId={product.id}
              catalogSlug={product.slug}
              averageRating={product.average_rating}
              reviewCount={product.review_count}
            />
            <ReviewsSection
              productType="product"
              productId={product.id}
              catalogSlug={product.slug}
              averageRating={product.average_rating}
              reviewCount={product.review_count}
              layout="hub"
            />
          </div>
        </div>

        <aside className="product-hub-detail__aside" aria-label="Product purchase details">
          <ProductSpecs product={product} />

          {purchasePanel}

          {/* Similar products are an extra: shown only once there are some, with no heading.
              While loading, on an error, or with none, nothing is shown here. The list stays
              in the page even when every card has moved below, so it can be measured; with
              no cards it has no name and is not announced as a region. */}
          {relatedProducts.length > 0 ? (
            <section
              ref={sidebarListRef}
              className="product-hub-detail__suggestions"
              aria-label={sidebarProducts.length > 0 ? 'Similar products' : undefined}
            >
              {sidebarProducts.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </section>
          ) : null}
        </aside>
    </div>
    {/* The similar products that do not fit beside the comments continue here, 4 per row. */}
    {belowProducts.length > 0 ? (
      <section className="product-hub-detail__suggestions-below" aria-label="More similar products">
        {belowProducts.map((item) => (
          <ProductCard key={item.id} product={item} />
        ))}
      </section>
    ) : null}
    </>
  )
}

export function ProductDetailsPage() {
  const { slug = '' } = useParams<{ slug: string }>()
  const trimmedSlug = slug.trim()

  const productQuery = useQuery({
    queryKey: ['public-product-detail', trimmedSlug],
    queryFn: () => getPublicProduct(trimmedSlug),
    enabled: Boolean(trimmedSlug),
    // The product the page was served with (worker/productPage.ts): no second request for it.
    initialData: () => initialProduct(trimmedSlug),
    initialDataUpdatedAt: initialDataTime,
  })

  useScrollProductPageToTop(`${trimmedSlug}:${productQuery.data?.id ?? 'pending'}`)

  const isNotFound = !trimmedSlug || isHttpNotFound(productQuery.error)

  const seoProduct = productQuery.data
  const seoPath = seoProduct ? `/products/${seoProduct.slug}` : undefined
  const seoFormats = seoProduct ? productFormats(seoProduct) : []
  const seoPrices = seoProduct ? productPriceSummary(seoProduct) : null
  useDocumentSeo({
    title: isNotFound
      ? 'Product not found | AssetHive3D'
      : seoProduct
        ? buildProductPageTitle(seoProduct.name, seoProduct.category.name, seoFormats)
        : 'Product details | AssetHive3D',
    description: isNotFound
      ? 'The requested product could not be found.'
      : seoProduct && seoPrices
        // Same text as the Worker serves (worker/seo.ts).
        ? buildProductMetaDescription({
          ...seoProduct,
          formats: seoFormats,
          isFree: seoPrices.isFree,
          price: seoPrices.current,
          isFrom: seoPrices.isFrom,
        })
        : 'Loading product details from the marketplace catalog.',
    canonicalPath: seoPath,
    type: 'product',
    image: seoProduct?.thumbnail || seoProduct?.images[0]?.image_url || undefined,
    imageAlt: seoProduct ? shareImageAlt(seoProduct.name, seoProduct.images) : undefined,
    // Placeholder (demo) products and missing products stay out of search results.
    robots: isNotFound || (seoProduct && NOINDEX_CATEGORY_SLUGS.has(seoProduct.category.slug)) ? 'noindex' : undefined,
    jsonLd: seoProduct && seoPath
      ? [
        buildProductJsonLd(seoProduct, seoPath),
        buildBreadcrumbJsonLd(productBreadcrumbs(seoProduct)),
      ]
      : undefined,
  })

  if (isNotFound) {
    return <NotFoundPage />
  }

  return (
    <main className="product-detail-page product-hub-detail product-hub-detail--fit">
      {productQuery.isLoading ? (
        <ProductDetailSkeleton />
      ) : productQuery.isError || !productQuery.data ? (
        <ErrorState
          title="Could not load this model"
          error={productQuery.error}
          onRetry={() => void productQuery.refetch()}
        />
      ) : (
        <ProductDetailContent product={productQuery.data} />
      )}
    </main>
  )
}
