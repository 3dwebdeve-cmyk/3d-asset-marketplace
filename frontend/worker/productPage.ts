/**
 * The product page as plain HTML, for the first response: the same facts the React page shows
 * (src/pages/Products/ProductDetailsPage.tsx), built by the same helpers from the same public API
 * answer, so a crawler or a browser without JavaScript reads the page a visitor sees.
 *
 * Only public preview renders appear here. Package downloads, storage paths and signed links are
 * never part of the public product answer, so they cannot reach this HTML.
 */
import { formatMoney } from '../src/lib/format'
import {
  licenseLabel,
  productCardImageAlt,
  productCardPrice,
  productGalleryImages,
  productPath,
  productPriceSummary,
} from '../src/lib/productPage'
import { packageContentsText } from '../src/lib/modelDetails'
import { productSpecifications } from '../src/lib/productSpecifications'
import { categoryPath } from '../src/lib/categorySeo'
import type { PublicProduct, PublicProductDetail } from '../src/types/product'
import { escapeHtml } from './html'

// Same address as LICENSE_PATH (src/lib/legalDocuments.ts), which loads the browser API client.
const LICENSE_PATH = '/license'
// The gallery's renders are 1200 pixels wide in the page; the height follows the measured shape.
const GALLERY_WIDTH = 1200
// Every preview thumbnail is made at this size (the upload pipeline's card preview).
const THUMBNAIL_WIDTH = 1212
const THUMBNAIL_HEIGHT = 759
const CARD_WIDTH = 640
const CARD_HEIGHT = 400

/** A full http(s) address for a picture, or undefined for anything else (never javascript: or data:). */
export function publicImageUrl(value: string | undefined, origin: string): string | undefined {
  if (!value?.trim()) return undefined
  try {
    const url = new URL(value, `${origin}/`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function galleryHtml(product: PublicProductDetail, origin: string): string {
  const images = productGalleryImages(product.name, product.thumbnail, product.images ?? [])
    .map((image) => ({ ...image, src: publicImageUrl(image.src, origin) }))
    .filter((image) => image.src)
  if (!images.length) return ''
  const renders = images.map((image) => {
    const ratio = image.aspectRatio && image.aspectRatio > 0 ? image.aspectRatio : undefined
    const size = ratio ? ` width="${GALLERY_WIDTH}" height="${Math.round(GALLERY_WIDTH / ratio)}"` : ''
    return `<li><img src="${escapeHtml(image.src!)}" alt="${escapeHtml(image.alt)}"${size} loading="lazy" decoding="async" /></li>`
  })
  // The main picture is the small preview thumbnail (tens of KB), not a full render (often over
  // a megabyte): on a phone a render would take the bandwidth the app needs to start, and the app
  // replaces this page within seconds anyway. Without a thumbnail, the first render stands in.
  const thumbnail = publicImageUrl(product.thumbnail, origin)
  const main = thumbnail
    ? `<li><img class="site-page-summary__main-image" src="${escapeHtml(thumbnail)}" alt="${escapeHtml(productCardImageAlt(product.name))}" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}" decoding="async" /></li>`
    : renders[0].replace(' loading="lazy"', '')
  // (A product with no renders gets its thumbnail back as the only "render": not twice.)
  const rest = thumbnail ? renders.filter((_, index) => images[index].src !== thumbnail) : renders.slice(1)
  // The renders sit in a closed disclosure: lazy images there are not fetched until it is
  // opened. Crawlers still read every one, and the sitemap lists them as well.
  const more = rest.length
    ? `<details><summary>${thumbnail ? 'Renders' : 'More renders'} (${rest.length})</summary><ul>${rest.join('')}</ul></details>`
    : ''
  return `<section class="site-page-summary__gallery" aria-label="Gallery"><ul>${main}</ul>${more}</section>`
}

function priceHtml(product: PublicProductDetail): string {
  const prices = productPriceSummary(product)
  const headline = prices.isFree
    ? 'Free'
    : `${prices.isFrom ? 'From ' : ''}<strong>${escapeHtml(formatMoney(prices.current, prices.currency))}</strong>${
      prices.original ? ` <s>${escapeHtml(formatMoney(prices.original, prices.currency))}</s>` : ''}`
  const sale = product.sale ? `<p>${escapeHtml(product.sale.name)}</p>` : ''
  const packages = !prices.isFree && product.packages?.length
    ? `<ul class="site-page-summary__packages">${product.packages.map((item) => {
      const contents = packageContentsText(item.contents)
      return `<li><strong>${escapeHtml(item.label)}</strong>: ${escapeHtml(formatMoney(item.effective_price, product.currency))}${
        item.description ? ` – ${escapeHtml(item.description)}` : ''}${
        contents ? ` In the zip: ${escapeHtml(contents)}.` : ''}</li>`
    }).join('')}</ul>`
    : ''
  const license = product.license_type || 'standard'
  return `<section aria-labelledby="summary-price-heading"><h2 id="summary-price-heading">Price</h2>` +
    `<p class="site-page-summary__price">${headline}</p>${sale}${packages}` +
    `<p><a href="${LICENSE_PATH}#${escapeHtml(license)}">${escapeHtml(licenseLabel(license))} License</a></p></section>`
}

function specsHtml(product: PublicProductDetail): string {
  const rows = productSpecifications(product).map((row) => {
    const value = row.label === 'Category'
      ? `<a href="${escapeHtml(categoryPath(product.category.slug))}">${escapeHtml(row.value)}</a>`
      : escapeHtml(row.value)
    return `<div><dt>${escapeHtml(row.label)}</dt><dd>${value}</dd></div>`
  })
  return `<section aria-labelledby="summary-specs-heading"><h2 id="summary-specs-heading">Model specifications</h2>` +
    `<dl class="site-page-summary__specs">${rows.join('')}</dl></section>`
}

function descriptionHtml(product: PublicProductDetail): string {
  const text = product.description || product.short_description || 'No description is available for this asset.'
  return `<section aria-labelledby="summary-description-heading"><h2 id="summary-description-heading">Description</h2>` +
    `<p class="site-page-summary__description">${escapeHtml(text.trim())}</p></section>`
}

/** Model cards as crawlable links: picture, name and the price the card shows. */
export function modelCardsHtml(models: readonly PublicProduct[], origin: string, heading: string, headingLevel = 2): string {
  if (!models.length) return ''
  const items = models.map((model) => {
    const image = publicImageUrl(model.thumbnail, origin)
    const picture = image
      ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(productCardImageAlt(model.name))}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" loading="lazy" decoding="async" />`
      : ''
    const price = typeof model.price === 'string' ? `<p class="site-page-summary__card-price">${escapeHtml(productCardPrice(model))}</p>` : ''
    // Shaped like the app's model card (ProductCard.tsx): picture, then name and price.
    return `<li class="site-page-summary__card"><a href="${escapeHtml(productPath(model.slug))}">${picture}` +
      `<span class="site-page-summary__card-title">${escapeHtml(model.name)}</span></a>${price}</li>`
  })
  return `<section aria-label="${escapeHtml(heading)}"><h${headingLevel}>${escapeHtml(heading)}</h${headingLevel}>` +
    `<ul class="site-page-summary__cards">${items.join('')}</ul></section>`
}

/** Everything under the product's H1, in reading order. */
export function renderProductContent(
  product: PublicProductDetail,
  related: readonly PublicProduct[],
  origin: string,
): string {
  return [
    galleryHtml(product, origin),
    priceHtml(product),
    specsHtml(product),
    descriptionHtml(product),
    modelCardsHtml(related, origin, 'Similar products'),
  ].join('')
}
