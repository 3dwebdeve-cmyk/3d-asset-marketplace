import { useState } from 'react'
import { Link } from 'react-router-dom'

import { SizedImage } from '../../components/SizedImage'
import { WishlistToggle } from '../../components/wishlist/WishlistToggle'
import { modelTypeCardLabel } from '../../lib/modelDetails'
import { CARD_SIZES, CARD_WIDTHS } from '../../lib/pictureCopies'
import { discountPercent } from '../../lib/pricing'
import { productCardImageAlt, productCardPrice } from '../../lib/productPage'
import { cardRating } from '../../lib/ratings'
import { isFreeProduct } from '../../types/product'
import type { PublicProduct } from '../../types/product'

interface ProductCardProps {
  product: PublicProduct
  /** On screen as the page opens: not loaded lazily. 'first' is also fetched ahead of the rest. */
  priority?: 'first' | 'eager'
}

function formatCardPrice(amount: number): string {
  return `$ ${amount.toFixed(2)}`
}

export function ProductCard({ product, priority }: ProductCardProps) {
  const [imgError, setImgError] = useState(false)

  const isFree = isFreeProduct(product)
  const hasDiscount = !isFree && Boolean(
    product.discount_price && Number(product.discount_price) < Number(product.price),
  )

  const salePercent =
    hasDiscount && product.discount_price ? discountPercent(product.price, product.discount_price) : null

  // The same text the first HTML response shows (worker/catalogSeo.ts).
  const formattedPrice = productCardPrice(product)
  const formattedOriginal = formatCardPrice(Number(product.price))
  const detailPath = `/products/${product.slug}`
  const typeLabel = modelTypeCardLabel(product.model_type)
  const rating = cardRating(product)

  return (
    <article className="product-card product-card--marketplace">
      <div className="product-card__media">
        <Link to={detailPath} className="product-card__media-link" tabIndex={-1} aria-label={`View ${product.name} 3D model`}>
          {product.thumbnail && !imgError ? (
            <SizedImage
              src={product.thumbnail}
              widths={CARD_WIDTHS}
              sizes={CARD_SIZES}
              alt={productCardImageAlt(product.name)}
              width={640}
              height={400}
              className="product-card__image"
              onError={() => setImgError(true)}
              loading={priority ? 'eager' : 'lazy'}
              fetchPriority={priority === 'first' ? 'high' : undefined}
              decoding="async"
            />
          ) : (
            <div className="product-card__image-placeholder" aria-hidden="true">
              <svg
                className="product-card__placeholder-icon"
                viewBox="0 0 24 24"
                width="44"
                height="44"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                <line x1="12" y1="22.08" x2="12" y2="12" />
              </svg>
              <span className="product-card__placeholder-text">3D Asset</span>
            </div>
          )}
        </Link>

        <WishlistToggle
          productType="product"
          productId={product.id}
          productName={product.name}
          variant="icon"
        />

        {typeLabel ? (
          <span className="product-card__badge-type" title={`Model type: ${typeLabel}`}>
            {typeLabel}
          </span>
        ) : null}

        {product.has_360 ? (
          <span className="product-card__badge-360" title="This model has a 360° view">
            360°
          </span>
        ) : null}

        {hasDiscount ? (
          <span className="product-card__badge-discount">
            {salePercent !== null ? `-${salePercent}%` : 'Sale'}
          </span>
        ) : null}
      </div>

      <div className="product-card__body">
        <h3 className="product-card__title">
          <Link to={detailPath} className="product-card__title-link">
            {product.name}
          </Link>
        </h3>

        {product.sale ? <p className="product-card__sale-name">{product.sale.name}</p> : null}

        {rating ? (
          <p className="product-card__stars" aria-label={rating.label}>
            <span className="product-card__stars-icon" aria-hidden="true">★</span>
            <span aria-hidden="true">{rating.text}</span>
          </p>
        ) : null}

        <div className="product-card__price-container">
          {/* Several packages: the lowest price a buyer can pay now. */}
          {!isFree && product.price_from ? (
            <span className="product-card__price">{formatCardPrice(Number(product.price_from))}</span>
          ) : hasDiscount ? (
            <>
              <span className="product-card__price">{formattedPrice}</span>
              <span className="product-card__price product-card__price--original">
                {formattedOriginal}
              </span>
            </>
          ) : (
            <span className="product-card__price">{formattedPrice}</span>
          )}
        </div>
      </div>
    </article>
  )
}
