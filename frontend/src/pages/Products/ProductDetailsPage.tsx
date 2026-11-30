import { useQuery } from '@tanstack/react-query'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'

import { getPublicProduct, listPublicProducts } from '../../api/productsApi'
import { RatingDisplay } from '../../components/reviews/RatingDisplay'
import { ReviewsSection } from '../../components/reviews/ReviewsSection'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { ErrorState } from '../../components/ui/ErrorState'
import { WishlistToggle } from '../../components/wishlist/WishlistToggle'
import type { ModelViewerProps } from '../../components/viewer/ModelViewer'
import {
  buildProductMetaDescription,
  buildProductPageTitle,
  useDocumentSeo,
} from '../../hooks/useDocumentSeo'
import { getApiErrorMessage, isHttpNotFound } from '../../lib/apiError'
import { formatMoney } from '../../lib/format'
import { discountPercent, formatSaleEnd } from '../../lib/pricing'
import { NOINDEX_CATEGORY_SLUGS, categoryPath } from '../../lib/categorySeo'
import { buildBreadcrumbJsonLd, buildProductJsonLd } from '../../lib/seo'
import { useTrackProductView } from '../../lib/trackProductView'
import { useAuthStore } from '../../store/authStore'
import { useAuthUiStore } from '../../store/authUiStore'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { isFreeProduct } from '../../types/product'
import type { ProductLicenseType, PublicProductDetail } from '../../types/product'
import { ProductCard } from './ProductCard'
import { PackageOptions } from './PackageOptions'
import { ProductImageGallery } from './ProductImageGallery'
import { ProductSpecs } from './ProductSpecs'
import '../../styles/product-details.css'
import '../../styles/product-hub-details.css'
import '../../styles/products-browse.css'

const RELATED_PAGE_SIZE = 5
const PC_CASE_VIEWER_PRESENTATION: ModelViewerProps['presentation'] = {
  cameraPosition: [1, 0.5, 1],
}

function licenseLabel(license: ProductLicenseType): string {
  switch (license) {
    case 'extended':
      return 'Extended'
    case 'editorial':
      return 'Editorial'
    default:
      return 'Standard'
  }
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

function PurchaseDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const authOpen = useAuthUiStore((state) => state.isOpen)
  const signedIn = useAuthStore((state) => state.isAuthenticated && Boolean(state.accessToken))
  const dialogRef = useRef<HTMLDialogElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !authOpen && !dialog.open) dialog.showModal()
    if ((!open || authOpen) && dialog.open) {
      dialog.close()
      triggerRef.current?.focus()
    }
  }, [open, authOpen])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ui-button ui-button--primary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {signedIn ? 'Choose packages' : 'See packages & prices'}
      </button>
      <dialog
        ref={dialogRef}
        className="product-purchase-dialog"
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault()
          setOpen(false)
        }}
      >
        <div className="product-purchase-dialog__header">
          <h2 id={titleId}>Product packages</h2>
          <button type="button" aria-label="Close product packages" onClick={() => setOpen(false)}>×</button>
        </div>
        {children}
      </dialog>
    </>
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
  const browseCategoryHref = categoryPath(product.category.slug)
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
  })

  const relatedProducts =
    relatedQuery.data?.results.filter((item) => item.id !== product.id).slice(0, 4) ?? []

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
          {hasDiscount && product.discount_ends_at ? (
            <p className="product-detail-purchase__sale-ends">
              Sale ends {formatSaleEnd(product.discount_ends_at)}
            </p>
          ) : null}

          <p className="product-hub-detail__license">
            <span className="product-hub-detail__license-check" aria-hidden="true">
              ✓
            </span>
            {licenseLabel(product.license_type)} License
          </p>
        </div>
      </div>
      {isFree || product.packages.length === 0 ? (
        <PackageOptions product={product} isFree={isFree} />
      ) : (
        <PurchaseDialog key={product.id}>
          <PackageOptions product={product} isFree={isFree} />
        </PurchaseDialog>
      )}
    </div>
  )

  return (
    <div className="product-detail-layout product-hub-detail__layout">
      <div className="product-detail-layout__media">
        {/* The title sits in the media column so the specs card starts level with it. */}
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

          <ProductImageGallery
            productName={product.name}
            thumbnail={product.thumbnail}
            images={product.images}
            previewModelUrl={product.preview_model}
            viewerPresentation={product.slug === 'black-gaming-pc-case' ? PC_CASE_VIEWER_PRESENTATION : undefined}
            spinImages={product.spin_images}
            showPreviewModeThumbs
            showStageChrome
            stageOverlays={
              <WishlistToggle
                productType="product"
                productId={product.id}
                productName={product.name}
                variant="icon"
              />
            }
          />

          <section className="product-hub-detail__description" aria-labelledby="product-description-heading">
            <h2 id="product-description-heading" className="product-detail-section-title">
              Description
            </h2>
            <div className="product-hub-detail__description-copy">
              {product.description || product.short_description || 'No description is available for this asset.'}
            </div>
          </section>

          <div className="product-hub-detail__media-reviews">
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

          <div className="product-hub-detail__lower-grid">
            <section className="product-detail-related" aria-labelledby="product-related-heading">
          <div className="product-detail-related__header">
            <h2 id="product-related-heading" className="product-detail-section-title">
              Similar products
            </h2>
            <Link to={browseCategoryHref} className="product-detail-related__browse">
              Browse {product.category.name}
            </Link>
          </div>

          {relatedQuery.isLoading ? (
            <div
              className="products-grid products-grid--skeleton"
              aria-label="Loading similar products"
            >
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="product-card-skeleton">
                  <div className="product-card-skeleton__media" />
                  <div className="product-card-skeleton__body">
                    <div className="product-card-skeleton__line product-card-skeleton__line--short" />
                    <div className="product-card-skeleton__line" />
                  </div>
                </div>
              ))}
            </div>
          ) : relatedQuery.isError ? (
            <ErrorState
              title="Could not load similar products"
              description="Try refreshing this section."
              action={
                <Button variant="secondary" onClick={() => relatedQuery.refetch()}>
                  Try again
                </Button>
              }
            />
          ) : relatedProducts.length === 0 ? (
            <EmptyState
              title="No similar products yet"
              description={`There are no other published products in ${product.category.name} right now.`}
              action={
                <Link to="/3d-models" className="ui-button ui-button--secondary">
                  Browse all products
                </Link>
              }
            />
          ) : (
            <div className="products-grid">
              {relatedProducts.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          )}
            </section>
          </div>
        </aside>
    </div>
  )
}

export function ProductDetailsPage() {
  const { slug = '' } = useParams<{ slug: string }>()
  const trimmedSlug = slug.trim()

  const productQuery = useQuery({
    queryKey: ['public-product-detail', trimmedSlug],
    queryFn: () => getPublicProduct(trimmedSlug),
    enabled: Boolean(trimmedSlug),
  })

  useScrollProductPageToTop(`${trimmedSlug}:${productQuery.data?.id ?? 'pending'}`)

  const isNotFound = !trimmedSlug || isHttpNotFound(productQuery.error)

  const seoProduct = productQuery.data
  const seoPath = seoProduct ? `/products/${seoProduct.slug}` : undefined
  useDocumentSeo({
    title: isNotFound
      ? 'Product not found | AssetHive3D'
      : seoProduct
        ? buildProductPageTitle(seoProduct.name, seoProduct.category.name)
        : 'Product details | AssetHive3D',
    description: isNotFound
      ? 'The requested product could not be found.'
      : seoProduct
        ? buildProductMetaDescription(seoProduct.name, seoProduct.short_description, {
          categoryName: seoProduct.category.name,
          polygonCount: seoProduct.polygon_count,
          licenseType: seoProduct.license_type,
          isFree: isFreeProduct(seoProduct),
        })
        : 'Loading product details from the marketplace catalog.',
    canonicalPath: seoPath,
    type: 'product',
    image: seoProduct?.thumbnail || seoProduct?.images[0]?.image_url || undefined,
    imageAlt: seoProduct?.name,
    // Placeholder (demo) products and missing products stay out of search results.
    robots: isNotFound || (seoProduct && NOINDEX_CATEGORY_SLUGS.has(seoProduct.category.slug)) ? 'noindex' : undefined,
    jsonLd: seoProduct && seoPath
      ? [
        buildProductJsonLd(seoProduct, seoPath),
        buildBreadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: '3D Models', path: '/3d-models' },
          { name: seoProduct.category.name, path: categoryPath(seoProduct.category.slug) },
          { name: seoProduct.name, path: seoPath },
        ]),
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
          title="Failed to load product"
          description={getApiErrorMessage(
            productQuery.error,
            'We could not load this product. Please try again.',
          )}
          action={
            <Button variant="secondary" onClick={() => productQuery.refetch()}>
              Try again
            </Button>
          }
        />
      ) : (
        <ProductDetailContent product={productQuery.data} />
      )}
    </main>
  )
}
