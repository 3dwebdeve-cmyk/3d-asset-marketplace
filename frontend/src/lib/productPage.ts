/**
 * Facts the product page shows, shared by the React page and the first HTML response
 * (worker/productPage.ts), so a visitor without JavaScript reads the same page.
 */
import type { ProductImage, PublicProductDetail } from '../types/product'
import { isFreeProduct } from '../types/product'
import { categoryPath } from './categorySeo'

export interface BreadcrumbLink {
  name: string
  path: string
}

/** A free model's zip, on the site's own address; ``packageKind`` picks the package (else the first one). */
export function freeDownloadPath(slug: string, packageKind?: string): string {
  const base = `/api/v1/products/${encodeURIComponent(slug)}/free-download/`
  return packageKind ? `${base}?package=${encodeURIComponent(packageKind)}` : base
}

export function productPath(slug: string): string {
  return `/products/${encodeURIComponent(slug)}`
}

/** Home → 3D Models → category → product, as shown above the product and in its JSON-LD. */
export function productBreadcrumbs(product: Pick<PublicProductDetail, 'name' | 'slug' | 'category'>): BreadcrumbLink[] {
  return [
    { name: 'Home', path: '/' },
    { name: '3D Models', path: '/3d-models' },
    { name: product.category.name, path: categoryPath(product.category.slug) },
    { name: product.name, path: productPath(product.slug) },
  ]
}

export interface GalleryImage {
  id: string
  src: string
  alt: string
  edgeColors?: ProductImage['edge_colors']
  /** Width divided by height, when the render was measured. */
  aspectRatio?: number | null
}

/** The gallery's pictures in display order: the primary render first, then by display order.
 * Only the public preview renders the API lists; with none, the thumbnail alone. Each picture's
 * alt text is the SEO team's (SEO console > Images) when written, else the built-in text, which
 * backend/seo/images.py default_alt repeats for the console. */
export function productGalleryImages(
  productName: string,
  thumbnail: string,
  images: readonly ProductImage[],
): GalleryImage[] {
  const ordered = [...images].sort((a, b) => {
    if (a.is_primary !== b.is_primary) {
      return a.is_primary ? -1 : 1
    }
    return a.display_order - b.display_order
  })

  const fromApi = ordered
    .filter((image) => Boolean(image.image_url.trim()))
    .map((image, index) => ({
      id: image.id,
      src: image.image_url,
      alt: image.alt_text?.trim() || `${productName} 3D model, image ${index + 1}`,
      edgeColors: image.edge_colors,
      aspectRatio: image.aspect_ratio,
    }))

  if (fromApi.length > 0) {
    return fromApi
  }

  if (thumbnail.trim()) {
    return [{ id: 'thumbnail', src: thumbnail, alt: `${productName} 3D model` }]
  }

  return []
}

/** The share picture's alt text (og:image:alt): the first gallery picture's saved alt text,
 * else the item's name, as before the SEO console. */
export function shareImageAlt(name: string, images: readonly Pick<ProductImage, 'alt_text' | 'is_primary' | 'display_order' | 'image_url'>[] | undefined): string {
  const first = [...(images ?? [])]
    .filter((image) => Boolean(image.image_url.trim()))
    .sort((a, b) => (a.is_primary !== b.is_primary ? (a.is_primary ? -1 : 1) : a.display_order - b.display_order))[0]
  return first?.alt_text?.trim() || name
}

export interface ProductPriceSummary {
  isFree: boolean
  /** What the headline price shows now: the sale price while a sale runs, else the price. */
  current: string
  /** The regular price beside a running sale, else null. */
  original: string | null
  /** True with several packages: the headline is the cheapest, shown as "From". */
  isFrom: boolean
  /** The dearest package price now (equals current with one package). */
  highest: string
  currency: string
}

/** The price block of a product, as the page shows it. The product's own price is the
 * summary the backend keeps equal to its cheapest package (products.packages.sync_summary_price). */
export function productPriceSummary(
  product: Pick<PublicProductDetail, 'price' | 'discount_price' | 'currency' | 'packages' | 'is_free'>,
): ProductPriceSummary {
  const isFree = isFreeProduct(product)
  const onSale = !isFree && product.discount_price !== null &&
    Number(product.discount_price) < Number(product.price)
  const current = onSale ? product.discount_price! : product.price
  const packages = product.packages ?? []
  const highest = packages.reduce(
    (max, item) => (Number(item.effective_price) > Number(max) ? item.effective_price : max),
    current,
  )
  return {
    isFree,
    current,
    original: onSale ? product.price : null,
    isFrom: !isFree && packages.length > 1,
    highest,
    currency: product.currency,
  }
}

type CardPriceFields = {
  price: string
  discount_price: string | null
  is_free?: boolean
  price_from?: string | null
}

/** The price on a model card: "Free", or "$ 12.00": the lowest package price with several
 * packages, else the sale price while it is lower, else the price. */
export function productCardPrice(product: CardPriceFields): string {
  if (isFreeProduct(product)) return 'Free'
  if (product.price_from) return `$ ${Number(product.price_from).toFixed(2)}`
  const onSale = product.discount_price !== null && Number(product.discount_price) < Number(product.price)
  return `$ ${Number(onSale ? product.discount_price : product.price).toFixed(2)}`
}

export function productCardImageAlt(name: string): string {
  return `${name} 3D model preview`
}

export function licenseLabel(license: string | undefined): string {
  switch (license) {
    case 'extended':
      return 'Extended'
    case 'editorial':
      return 'Editorial'
    default:
      return 'Standard'
  }
}
