/**
 * The model page as plain HTML, for the page the Worker renders before the app takes over: the
 * same markup and classes as ProductDetailsPage.tsx, ProductImageGallery.tsx, ProductSpecs.tsx,
 * PackageOptions.tsx and ProductCard.tsx (a test compares them element for element), so the
 * product page's stylesheets (linked by worker/seo.ts) draw it exactly like the app.
 *
 * Drawn as a signed-out visitor sees it; the reviews themselves load in the app. Without the app it still
 * works: links lead on, free downloads download, and the wishlist heart leads to sign-in; the
 * gallery buttons and the packages box start working once the app is ready.
 *
 * Only public preview renders appear here. Package downloads, storage paths and signed links are
 * never part of the public product answer, so they cannot reach this HTML.
 */
import { isSafePreviewModelUrl } from '../src/components/viewer/isSafePreviewModelUrl'
import { formatFileSize, formatMoney } from '../src/lib/format'
import { packageContentsText } from '../src/lib/modelDetails'
import {
  hasPictureCopies,
  pictureCopy,
  pictureSrcSet,
  STAGE_SIZES,
  STAGE_WIDTHS,
  THUMBNAIL_WIDTH,
} from '../src/lib/pictureCopies'
import { discountPercent, formatSaleEnd } from '../src/lib/pricing'
import {
  freeDownloadPath,
  licenseLabel,
  productBreadcrumbs,
  productGalleryImages,
  type GalleryImage,
} from '../src/lib/productPage'
import { productSpecifications } from '../src/lib/productSpecifications'
import { ratingSummaryText } from '../src/lib/ratings'
import { hasSpin } from '../src/lib/spin'
import { isFreeProduct, type PublicProduct, type PublicProductDetail } from '../src/types/product'
import { productCardHtml, safeImageSrc } from './homeRails'
import { escapeHtml } from './html'

// Same address as LICENSE_PATH (src/lib/legalDocuments.ts), which loads the browser API client.
const LICENSE_PATH = '/license'
// ProductImageGallery.tsx: the stage's shape before the first picture is measured, and its limits.
const DEFAULT_STAGE_RATIO = 1.9
const MIN_STAGE_RATIO = 0.5
const MAX_STAGE_RATIO = 3
const HEX_COLOR = /^#[0-9a-f]{6}$/i
// Where the page has two columns (product-hub-details.css). Wider screens get the app's own
// pictures; narrower ones (phones, on slower links) light stand-ins until the app takes over, so
// the full renders do not hold up the app's code. src/styles/preloader.css lays the <picture>
// wrappers out as if they were not there.
const WIDE = '(min-width: 960px)'
// An empty picture: a thumbnail frame on a narrow screen stays blank until the app fills it.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

const VERIFIED_BADGE = '<span class="product-hub-detail__verified-badge" title="Verified Asset" role="img" aria-label="Verified asset">' +
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="#1d6bf3" aria-hidden="true">' +
  '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" fill="#1d6bf3"></path>' +
  '<path d="m10 15.17-3.59-3.58L5 13l5 5 9-9-1.41-1.42L10 15.17z" fill="#ffffff"></path></svg></span>'
const STAGE_HEART = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
  '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>'
const THUMB_3D = '<span class="product-detail-gallery__thumb-3d"><svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 10 9-5M12 12 3 7m9 5v10"></path></svg><span>3D</span></span>'
const THUMB_CUSTOM = '<span class="product-detail-gallery__thumb-3d"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M4 20h4L19 9l-4-4L4 16v4Z"></path><path d="m13.5 6.5 4 4"></path></svg><span>Custom</span></span>'
const THUMB_SPIN = '<span class="product-detail-gallery__thumb-3d"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M17.5 8.6C20 9.5 21.5 10.7 21.5 12c0 2.8-4.3 5-9.5 5s-9.5-2.2-9.5-5 4.3-5 9.5-5"></path><path d="m10 5 2 2-2 2"></path></svg><span>360°</span></span>'
const RAIL_PREVIOUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"></path></svg>'
const RAIL_NEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6"></path></svg>'

type StageItem = { mode: 'model' } | { mode: 'spin' } | { mode: 'customise' } | { mode: 'image'; index: number }

/** ProductImageGallery's buildStageItems: 3D preview, images with the 360° second, customise last. */
function stageItems(hasModel: boolean, hasSpinView: boolean, imageCount: number): StageItem[] {
  const items: StageItem[] = [
    ...(hasModel ? [{ mode: 'model' as const }] : []),
    ...Array.from({ length: imageCount }, (_, index) => ({ mode: 'image' as const, index })),
  ]
  if (hasSpinView) items.splice(Math.min(1, items.length), 0, { mode: 'spin' })
  items.push({ mode: 'customise' })
  return items
}

/**
 * The stage's shape: the app measures its first picture once it has loaded; the public answer
 * already carries that picture's shape, so the server page starts at the size the app ends at.
 */
function stageRatio(image: GalleryImage | undefined): number {
  const ratio = image?.aspectRatio
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0) return DEFAULT_STAGE_RATIO
  return Math.min(MAX_STAGE_RATIO, Math.max(MIN_STAGE_RATIO, ratio))
}

function thumbButton(className: string, label: string, active: boolean, inner: string): string {
  return `<li><button type="button" class="product-detail-gallery__thumb${className}${active ? ' product-detail-gallery__thumb--active' : ''}" ` +
    `aria-label="${escapeHtml(label)}"${active ? ' aria-current="true"' : ''}>${inner}</button></li>`
}

/** A srcset lists addresses split by commas and spaces: an address holding either cannot be one. */
function fitsSrcset(src: string): boolean {
  return !/[\s,]/.test(src)
}

/**
 * A thumbnail's picture. The app's thumbnails are the full renders: here they load on a wide
 * screen only, once in view, and stay blank on a narrow one until the app takes over.
 */
function thumbImage(src: string, alt: string): string {
  // The button around it names it for screen readers.
  const attributes = `alt="${escapeHtml(alt)} thumbnail" aria-hidden="true" width="240" height="240" class="product-detail-gallery__thumb-image" loading="lazy" decoding="async"`
  if (hasPictureCopies(src)) {
    return `<img src="${escapeHtml(pictureCopy(src, THUMBNAIL_WIDTH))}" ${attributes} />`
  }
  if (!fitsSrcset(src)) return `<img src="${escapeHtml(src)}" ${attributes} />`
  return `<picture><source media="${WIDE}" srcset="${escapeHtml(src)}" />` +
    `<img src="${BLANK}" ${attributes} /></picture>`
}

/** Home / 3D Models / category / model, above the title and inside the gallery so both share a left edge. */
function breadcrumbHtml(product: PublicProductDetail): string {
  const crumbs = productBreadcrumbs(product)
  const trail = crumbs.map((crumb, index) => index === crumbs.length - 1
    ? `<li><span aria-current="page">${escapeHtml(crumb.name)}</span></li>`
    : `<li><a href="${escapeHtml(crumb.path)}">${escapeHtml(crumb.name)}</a></li>`).join('')
  return `<nav class="product-hub-detail__breadcrumbs" aria-label="Breadcrumb"><ol>${trail}</ol></nav>`
}

function galleryHtml(product: PublicProductDetail): string {
  const name = product.name
  const images = productGalleryImages(name, product.thumbnail, product.images ?? [])
    .filter((image) => safeImageSrc(image.src))
  const hasModel = isSafePreviewModelUrl(product.preview_model ?? '')
  const items = stageItems(hasModel, hasSpin(product.spin_images), images.length)
  const first = images[0]
  // The app opens on the 3D preview when there is one; the server page shows the first picture
  // in its place until the app's viewer takes over.
  const edges = first?.edgeColors && HEX_COLOR.test(first.edgeColors.left) && HEX_COLOR.test(first.edgeColors.right)
    ? ` style="background-image: linear-gradient(to right, ${first.edgeColors.left}, ${first.edgeColors.right})"`
    : ''
  // The stage shows the app's first picture on a wide screen; on a narrow one the small preview
  // thumbnail (tens of KB, where a render is often over half a megabyte) until the app takes over.
  const light = first && fitsSrcset(first.src) ? safeImageSrc(product.thumbnail) ?? first.src : first?.src
  const picture = first && hasPictureCopies(first.src)
    // The app's own picture, at the size this screen needs: the app then asks for the same file.
    ? `<img sizes="${STAGE_SIZES}" srcset="${escapeHtml(pictureSrcSet(first.src, STAGE_WIDTHS)!)}" ` +
      `src="${escapeHtml(pictureCopy(first.src, STAGE_WIDTHS[STAGE_WIDTHS.length - 1]))}" alt="${escapeHtml(first.alt)}" ` +
      `width="1600" height="1200" decoding="async" fetchpriority="high" class="product-detail-stage__image"${edges} />`
    : first
      ? `<picture><source media="${WIDE}" srcset="${escapeHtml(first.src)}" />` +
        `<img src="${escapeHtml(light!)}" alt="${escapeHtml(first.alt)}" width="1600" height="1200" decoding="async" fetchpriority="high" class="product-detail-stage__image"${edges} /></picture>`
      : ''
  const stage = first
    ? `<button type="button" class="product-detail-stage__main" aria-label="View larger image of ${escapeHtml(name)}" aria-expanded="false">` +
      `${picture}</button>`
    : `<div class="product-detail-stage__empty" role="img" aria-label="${escapeHtml(name)} has no preview image">` +
      '<p class="product-detail-stage__empty-title">No preview image</p><p class="product-detail-stage__empty-body">' +
      `${hasModel ? 'Interactive preview model is loading when available.' : 'No preview image or model is available for this product yet.'}</p></div>`
  const counter = items.length > 1
    ? '<span class="product-detail-stage__counter" role="status" aria-live="polite" aria-atomic="true">' +
      `<span class="product-detail-stage__counter-label">Preview </span>1 / ${items.length}</span>`
    : ''
  const heart = '<div class="product-detail-stage__overlays"><a class="product-card__wishlist product-card__wishlist--guest product-detail-stage__overlay-btn" ' +
    `href="/login" aria-label="Sign in to add ${escapeHtml(name)} to wishlist">${STAGE_HEART}</a></div>`
  const background = first ? thumbImage(first.src, first.alt) : ''
  const thumbs = items.map((item) => {
    if (item.mode === 'model') return thumbButton('', 'Show 3D preview', true, THUMB_3D)
    if (item.mode === 'spin') return thumbButton(' product-detail-gallery__thumb--spin', 'Show 360° view', false, background + THUMB_SPIN)
    if (item.mode === 'customise') {
      return thumbButton(' product-detail-gallery__thumb--customise', 'Show how to customise this model', false, background + THUMB_CUSTOM)
    }
    return thumbButton('', `Show image ${item.index + 1} of ${images.length}`, !hasModel && item.index === 0, thumbImage(images[item.index].src, images[item.index].alt))
  }).join('')
  const disabled = items.length <= 1 ? ' disabled=""' : ''
  const rail = '<section class="product-detail-gallery__rail" aria-label="Gallery thumbnails"><div class="product-detail-gallery__rail-controls">' +
    `<button type="button" class="product-detail-gallery__rail-nav" aria-label="Previous gallery item"${disabled}>${RAIL_PREVIOUS}</button>` +
    `<ul class="product-detail-gallery__thumbs" aria-label="Product image thumbnails">${thumbs}</ul>` +
    `<button type="button" class="product-detail-gallery__rail-nav" aria-label="Next gallery item"${disabled}>${RAIL_NEXT}</button></div></section>`

  const rating = Number(product.average_rating)
  const ratingText = !Number.isNaN(rating) && rating > 0
    ? `<span class="">${rating.toFixed(1)} rating${(product.review_count ?? 0) > 0 ? ` (${product.review_count.toLocaleString('en-US')})` : ''}</span>`
    : ''
  const header = breadcrumbHtml(product) + '<header class="product-hub-detail__header"><div class="product-hub-detail__header-text">' +
    `<h1 class="product-hub-detail__title" id="page-summary-title">${escapeHtml(name)}${VERIFIED_BADGE}</h1>` +
    `<div class="product-hub-detail__meta">${ratingText}</div></div></header>`
  const description = '<section class="product-hub-detail__description" aria-labelledby="product-description-heading">' +
    '<h2 id="product-description-heading" class="product-detail-section-title">Description</h2>' +
    `<div class="product-hub-detail__description-copy">${escapeHtml(product.description || product.short_description || 'No description is available for this asset.')}</div></section>`

  return `<div class="product-detail-gallery" style="--stage-ratio: ${stageRatio(first)}">${header}` +
    `<div class="product-detail-stage${first ? ' product-detail-stage--image' : ''}" role="region" aria-label="${escapeHtml(name)} media gallery" tabindex="0">` +
    `${stage}${counter}${heart}</div>${rail}${description}</div>`
}

/**
 * ReviewsSection.tsx (hub layout) as a signed-out visitor sees it. With no reviews that is the
 * whole section; otherwise the list fills in when the app has loaded the reviews.
 */
function reviewsHtml(product: PublicProductDetail): string {
  const count = product.review_count ?? 0
  const list = count > 0 ? '' : '<p class="product-detail-reviews__empty">No reviews or comments yet.</p>'
  // ModelRating.tsx as a signed-out visitor sees it.
  const rating = '<section class="model-rating" aria-labelledby="model-rating-heading"><div class="model-rating__text">' +
    '<h2 id="model-rating-heading" class="model-rating__title">Rate this model</h2>' +
    `<p class="model-rating__summary">${escapeHtml(ratingSummaryText(product))}</p></div>` +
    '<a class="model-rating__sign-in" href="/login">Sign in to rate</a></section>'
  return `<div class="product-hub-detail__media-reviews">${rating}<section class="product-detail-reviews product-detail-reviews--hub" aria-labelledby="product-reviews-heading">` +
    '<div class="product-detail-reviews__header"><h2 id="product-reviews-heading" class="product-detail-section-title">' +
    `<span class="product-detail-reviews__title-icon" aria-hidden="true">★</span>Reviews &amp; Comments (${count})</h2>` +
    '<div class="product-detail-reviews__sort"><span>Sort by:</span>' +
    '<button class="product-detail-reviews__sort-trigger" type="button" aria-label="Sort reviews: Newest" aria-expanded="false">Newest</button></div></div>' +
    '<div class="product-detail-reviews__columns"><div class="product-detail-reviews__form-panel">' +
    // "GU": the initials ReviewsSection gives a visitor who is not signed in ("Guest").
    '<span class="product-detail-reviews__composer-avatar" aria-hidden="true">GU</span><div class="product-detail-reviews__composer-content">' +
    '<a class="product-detail-reviews__composer-trigger" href="/login">Add a comment...</a></div></div>' +
    `<div class="product-detail-reviews__list-panel">${list}</div></div></section></div>`
}

function specsHtml(product: PublicProductDetail): string {
  const rows = productSpecifications(product).map((row) => {
    const value = row.list
      ? `<ul class="product-detail-specs__list">${row.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
      : escapeHtml(row.value)
    return `<div class="product-detail-specs__row"><dt>${escapeHtml(row.label)}</dt><dd>${value}</dd></div>`
  })
  return '<section class="product-detail-specs" aria-labelledby="product-specs-heading">' +
    '<h2 id="product-specs-heading" class="product-detail-specs__heading">Model specifications</h2>' +
    `<dl class="product-detail-specs__table">${rows.join('')}</dl></section>`
}

/** PackageOptions.tsx as a signed-out visitor sees it: nothing owned, nothing in the cart. */
function packageOptionsHtml(product: PublicProductDetail, isFree: boolean): string {
  const packages = product.packages ?? []
  if (packages.length === 0) return '<p class="package-options__empty">This model is not for sale yet.</p>'
  const money = (amount: string) => escapeHtml(formatMoney(amount, product.currency))
  const titleId = `package-options-${escapeHtml(product.id)}`
  // Several packages to buy are ticked; a single one has no tick and only shows what is inside.
  const single = packages.length === 1
  const tickable = !isFree && !single
  const rows = packages.map((item) => {
    const id = `package-${escapeHtml(product.id)}-${escapeHtml(item.kind)}`
    const contents = packageContentsText(item.contents)
    const price = item.discount_price
      ? `<span class="package-options__price"><span class="package-options__price-current">${money(item.discount_price)}</span> ` +
        `<s class="package-options__price-original">${money(item.price)}</s>` +
        `${item.sale_ends_at ? `<span class="package-options__sale-ends">Until ${escapeHtml(formatSaleEnd(item.sale_ends_at))}</span>` : ''}</span>`
      : `<span class="package-options__price-current">${money(item.price)}</span>`
    return '<li class="package-options__row"><div class="package-options__main">' +
      (tickable ? `<input id="${id}" type="checkbox" class="package-options__check" />` : '') +
      '<div class="package-options__text">' +
      (tickable
        ? `<label for="${id}" class="package-options__label">${escapeHtml(item.label)}</label>`
        : `<span class="package-options__label">${escapeHtml(item.label)}</span>`) +
      `<p class="package-options__description">${escapeHtml(item.description)}</p>` +
      (contents ? `<p class="package-options__contents"><span class="package-options__contents-label">In the zip:</span> ${escapeHtml(contents)}</p>` : '') +
      `</div></div><div class="package-options__side"><span class="package-options__size">${escapeHtml(formatFileSize(item.file_size))}</span>` +
      (isFree
        ? `<a class="ui-button ui-button--primary package-options__action" href="${escapeHtml(freeDownloadPath(product.slug, item.kind))}">Free download</a>`
        : price) +
      '</div></li>'
  }).join('')
  const offer = product.bundle
  const bundle = !isFree && offer?.eligible === true
    ? '<div class="package-options__bundle"><h3 class="package-options__bundle-title">All variations</h3>' +
      `<p class="package-options__bundle-description">${offer.kinds.length} packages in one download (the whole zip), with ${escapeHtml(String(offer.discount_percent))}% off the total.</p>` +
      `<p class="package-options__bundle-price"><s class="package-options__price-original">${money(offer.subtotal)}</s> ` +
      `<span class="package-options__price-current">${money(offer.price)}</span></p></div>`
    : ''
  // A model's only package is already chosen, so its price is the total.
  const total = single ? `1 package: ${money(packages[0].effective_price)}` : 'Tick the packages you want.'
  const footer = isFree
    ? ''
    : `<div class="package-options__footer"><p class="package-options__total" aria-live="polite">${total}</p>` +
      '<a class="ui-button ui-button--primary package-options__sign-in" href="/login">Sign in to buy</a></div>'
  return `<section class="package-options" aria-labelledby="${titleId}"><h2 id="${titleId}" class="package-options__title">` +
    `${isFree ? 'Free downloads' : single ? 'What you get' : 'Choose your packages'}</h2><ul class="package-options__list">${rows}</ul>${bundle}${footer}</section>`
}

function purchaseHtml(product: PublicProductDetail): string {
  const isFree = isFreeProduct(product)
  const money = (amount: string) => escapeHtml(formatMoney(amount, product.currency))
  const hasDiscount = !isFree && Boolean(product.discount_price && Number(product.discount_price) < Number(product.price))
  const salePercent = hasDiscount && product.discount_price ? discountPercent(product.price, product.discount_price) : null
  const current = (text: string) => `<span class="product-detail-purchase__price-current">${text}</span>`
  const price = isFree
    ? current('Free')
    : hasDiscount && product.discount_price
      ? current(money(product.discount_price)) + `<span class="product-detail-purchase__price-original">${money(product.price)}</span>` +
        `<span class="product-detail-badge product-detail-badge--sale">${salePercent !== null ? `-${salePercent}%` : 'Sale'}</span>`
      : current(money(product.price))
  const packages = product.packages ?? []
  const from = !isFree && packages.length > 1 ? '<span class="product-detail-purchase__price-from">From</span>' : ''
  const license = product.license_type || 'standard'
  const info = '<div class="product-hub-detail__purchase-row"><div class="product-hub-detail__purchase-info">' +
    `<div class="product-detail-purchase__price">${from}${price}</div>` +
    (product.sale ? `<p class="product-detail-purchase__sale-name">${escapeHtml(product.sale.name)}</p>` : '') +
    (hasDiscount && product.discount_ends_at ? `<p class="product-detail-purchase__sale-ends">Sale ends ${escapeHtml(formatSaleEnd(product.discount_ends_at))}</p>` : '') +
    '<p class="product-hub-detail__license"><span class="product-hub-detail__license-check" aria-hidden="true">✓</span>' +
    `<a href="${LICENSE_PATH}#${escapeHtml(license)}">${escapeHtml(licenseLabel(product.license_type))} License</a></p></div></div>`
  const options = packageOptionsHtml(product, isFree)
  // A paid model's packages wait in a closed box, as in the app (and a crawler reads them there).
  const action = isFree || packages.length === 0
    ? options
    : '<div class="product-hub-detail__actions"><button type="button" class="ui-button ui-button--primary" aria-haspopup="dialog">Buy now</button>' +
      '<button type="button" class="ui-button ui-button--secondary">Add to cart</button>' +
      '<dialog class="product-purchase-dialog" aria-labelledby="product-packages-heading"><div class="product-purchase-dialog__header">' +
      '<h2 id="product-packages-heading">Product packages</h2><button type="button" aria-label="Close product packages">×</button></div>' +
      `${options}</dialog></div>`
  return `<div class="product-hub-detail__purchase">${info}${action}</div>`
}

/**
 * The whole model page under the site header.
 *
 * The app measures how many similar models fit beside the gallery and moves the rest under the
 * page; on a narrow screen (one column) all of them. The server page cannot measure, so it holds
 * them in both places and src/styles/preloader.css shows one by the screen's width: beside the
 * gallery on a wide screen, under the page on a narrow one. A hidden copy's pictures never load.
 */
export function productDetailHtml(product: PublicProductDetail, related: readonly PublicProduct[]): string {
  const cards = related.map((item) => productCardHtml(item, false)).join('')
  const suggestions = related.length
    ? `<section class="product-hub-detail__suggestions" aria-label="Similar products">${cards}</section>`
    : ''
  const below = related.length
    ? `<section class="product-hub-detail__suggestions-below" aria-label="More similar products">${cards}</section>`
    : ''
  return '<div class="product-detail-page product-hub-detail product-hub-detail--fit">' +
    '<div class="product-detail-layout product-hub-detail__layout">' +
    `<div class="product-detail-layout__media">${galleryHtml(product)}${reviewsHtml(product)}</div>` +
    `<aside class="product-hub-detail__aside" aria-label="Product purchase details">${specsHtml(product)}${purchaseHtml(product)}${suggestions}</aside>` +
    `</div>${below}</div>`
}
