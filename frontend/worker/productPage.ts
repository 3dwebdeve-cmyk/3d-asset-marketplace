/**
 * Shared pieces of the Worker's catalog pages: safe picture addresses and model cards as plain,
 * crawlable links. The model page itself is drawn in the app's markup (worker/productDetail.ts).
 */
import { productCardImageAlt, productCardPrice, productPath } from '../src/lib/productPage'
import type { PublicProduct } from '../src/types/product'
import { escapeHtml } from './html'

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
