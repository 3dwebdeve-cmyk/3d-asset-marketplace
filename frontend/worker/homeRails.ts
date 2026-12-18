/**
 * The rest of the home page under "Trending Categories", as plain HTML, for the page the Worker
 * renders before the app takes over: the "Shop 3D Models" and "Explore Plugins" rails and "What we
 * offer". Same markup and classes as ProductsBrowsePage.tsx, ProductCard.tsx and PluginCard.tsx
 * (a test compares them element for element), so the home page's stylesheets draw them exactly
 * like the app. The rails stand still until the app takes over and starts them moving.
 *
 * Without the app it still works: every card is a link, and the wishlist heart leads to sign-in.
 */
import { modelTypeCardLabel } from '../src/lib/modelDetails'
import { OFFER_SERVICES, railDisplayItems, type OfferIconName } from '../src/lib/homeContent'
import { CARD_SIZES, CARD_WIDTHS, pictureCopy, pictureSrcSet } from '../src/lib/pictureCopies'
import { discountPercent } from '../src/lib/pricing'
import { productCardImageAlt, productCardPrice } from '../src/lib/productPage'
import { cardRating } from '../src/lib/ratings'
import type { PublicPlugin } from '../src/types/plugin'
import { isFreeProduct, type PublicProduct } from '../src/types/product'
import { escapeHtml } from './html'
import { publicImageUrl } from './productPage'

const HEART = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
  '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>'
const MODEL_PLACEHOLDER = '<div class="product-card__image-placeholder" aria-hidden="true">' +
  '<svg class="product-card__placeholder-icon" viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.5">' +
  '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>' +
  '<polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>' +
  '<span class="product-card__placeholder-text">3D Asset</span></div>'
const PLUGIN_PLACEHOLDER = '<div class="product-card__image-placeholder" aria-hidden="true">' +
  '<svg class="product-card__placeholder-icon" viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.5">' +
  '<path d="M12 2L2 7l10 5 10-5-10-5z"></path><path d="M2 17l10 5 10-5"></path><path d="M2 12l10 5 10-5"></path></svg>' +
  '<span class="product-card__placeholder-text">Plugin</span></div>'
const OFFER_ICONS: Readonly<Record<OfferIconName, string>> = {
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"></path><path d="m4 7.5 8 4.5 8-4.5M12 12v9"></path>',
  plugin: '<circle cx="8" cy="8" r="2.25"></circle><circle cx="16" cy="8" r="2.25"></circle><circle cx="8" cy="16" r="2.25"></circle>' +
    '<circle cx="16" cy="16" r="2.25"></circle><path d="M10.1 8h3.8M8 10.1v3.8M16 10.1v3.8M10.1 16h3.8"></path>',
  pencil: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"></path><path d="m13.5 6.5 3 3"></path>',
  camera: '<path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"></path><circle cx="12" cy="13" r="3"></circle>',
}
const CHECK = '<span class="hub-offer__check" aria-hidden="true"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="8"></circle>' +
  '<path d="M4.5 8.2 6.8 10.4 11.5 5.6"></path></svg></span>'

const money = (amount: number) => `$ ${amount.toFixed(2)}`
const price = (text: string, original = false) =>
  `<span class="product-card__price${original ? ' product-card__price--original' : ''}">${escapeHtml(text)}</span>`

/** A copy in a rail is out of the Tab order (ProductsBrowsePage's useRailCopiesOutOfTabOrder). */
function focusable(copy: boolean): string {
  return copy ? ' tabindex="-1"' : ''
}

/** The picture's address as the app uses it, or undefined for one that is not a web address. */
export function safeImageSrc(src: string | null | undefined): string | undefined {
  return src && publicImageUrl(src, 'https://assethive3d.com') ? src : undefined
}

/** ProductCard.tsx's `priority`. */
export type CardPriority = 'first' | 'eager' | undefined

function thumbnailHtml(value: string | null | undefined, alt: string, placeholder: string, priority?: CardPriority): string {
  const src = safeImageSrc(value)
  if (!src) return placeholder
  const srcset = pictureSrcSet(src, CARD_WIDTHS)
  // The same copies as the app asks for (lib/pictureCopies), so one download serves both.
  const address = srcset
    ? `sizes="${CARD_SIZES}" srcset="${escapeHtml(srcset)}" src="${escapeHtml(pictureCopy(src, CARD_WIDTHS[CARD_WIDTHS.length - 1]))}"`
    : `src="${escapeHtml(src)}"`
  const loading = `loading="${priority ? 'eager' : 'lazy'}"${priority === 'first' ? ' fetchpriority="high"' : ''}`
  return `<img ${address} alt="${escapeHtml(alt)}" width="640" height="400" class="product-card__image" ${loading} decoding="async" />`
}

/** ProductCard.tsx for a model, as a signed-out visitor sees it. */
export function productCardHtml(product: PublicProduct, copy: boolean, priority?: CardPriority): string {
  const free = isFreeProduct(product)
  const onSale = !free && Boolean(product.discount_price && Number(product.discount_price) < Number(product.price))
  const salePercent = onSale && product.discount_price ? discountPercent(product.price, product.discount_price) : null
  const typeLabel = modelTypeCardLabel(product.model_type)
  const rating = cardRating(product)
  const path = escapeHtml(`/products/${product.slug}`)
  const name = escapeHtml(product.name)
  const prices = !free && product.price_from
    ? price(money(Number(product.price_from)))
    : onSale ? price(productCardPrice(product)) + price(money(Number(product.price)), true) : price(productCardPrice(product))
  return '<article class="product-card product-card--marketplace"><div class="product-card__media">' +
    `<a class="product-card__media-link" tabindex="-1" aria-label="View ${name} 3D model" href="${path}">` +
    `${thumbnailHtml(product.thumbnail, productCardImageAlt(product.name), MODEL_PLACEHOLDER, priority)}</a>` +
    `<a class="product-card__wishlist product-card__wishlist--guest product-detail-stage__overlay-btn" href="/login"${focusable(copy)} aria-label="Sign in to add ${name} to wishlist">${HEART}</a>` +
    (typeLabel ? `<span class="product-card__badge-type" title="Model type: ${escapeHtml(typeLabel)}">${escapeHtml(typeLabel)}</span>` : '') +
    (product.has_360 ? '<span class="product-card__badge-360" title="This model has a 360° view">360°</span>' : '') +
    (onSale ? `<span class="product-card__badge-discount">${salePercent !== null ? `-${salePercent}%` : 'Sale'}</span>` : '') +
    '</div><div class="product-card__body">' +
    `<h3 class="product-card__title"><a class="product-card__title-link" href="${path}"${focusable(copy)}>${name}</a></h3>` +
    (product.sale ? `<p class="product-card__sale-name">${escapeHtml(product.sale.name)}</p>` : '') +
    (rating ? `<p class="product-card__stars" aria-label="${escapeHtml(rating.label)}"><span class="product-card__stars-icon" aria-hidden="true">★</span>` +
      `<span aria-hidden="true">${escapeHtml(rating.text)}</span></p>` : '') +
    `<div class="product-card__price-container">${prices}</div></div></article>`
}

function pluginCardHtml(plugin: PublicPlugin, copy: boolean): string {
  const onSale = Boolean(plugin.discount_price && Number(plugin.discount_price) < Number(plugin.price))
  const shown = `$${Number(onSale ? plugin.discount_price : plugin.price).toFixed(2)}`
  const category = plugin.category?.name?.trim() ?? ''
  const path = escapeHtml(`/plugins/${plugin.slug}`)
  const name = escapeHtml(plugin.name)
  const prices = onSale ? price(shown) + price(`$${Number(plugin.price).toFixed(2)}`, true) : price(shown)
  return '<article class="product-card product-card--marketplace"><div class="product-card__media">' +
    `<a class="product-card__media-link" tabindex="-1" aria-label="View ${name} plugin" href="${path}">` +
    `${thumbnailHtml(plugin.thumbnail, `${plugin.name} plugin preview`, PLUGIN_PLACEHOLDER)}</a>` +
    (category ? `<span class="product-card__badge-category">${escapeHtml(category)}</span>` : '') +
    (onSale ? '<span class="product-card__badge-discount">Sale</span>' : '') +
    '</div><div class="product-card__body">' +
    `<h3 class="product-card__title"><a class="product-card__title-link" href="${path}"${focusable(copy)}>${name}</a></h3>` +
    `<div class="product-card__price-container">${prices}</div></div></article>`
}

function railHtml<T extends { id: string }>(
  kind: 'models' | 'plugins', heading: string, headingId: string, items: readonly T[], card: (item: T, copy: boolean) => string,
): string {
  const cards = railDisplayItems(items).map(({ item, cycle }) =>
    `<div class="browse-rail__item" data-cycle="${cycle}"${cycle > 0 ? ' aria-hidden="true" data-rail-copy=""' : ''}>${card(item, cycle > 0)}</div>`).join('')
  return `<section class="browse-rail-section browse-rail-section--${kind}" aria-labelledby="${headingId}">` +
    `<div class="browse-rail-section__header"><h2 id="${headingId}" class="browse-rail-section__title">${heading}</h2></div>` +
    `<div class="browse-rail browse-rail--cards browse-rail--auto" aria-label="${heading}">${cards}</div></section>`
}

export function homeModelsRailHtml(products: readonly PublicProduct[]): string {
  return railHtml('models', 'Shop 3D Models', 'shop-models-heading', products, productCardHtml)
}

export function homePluginsRailHtml(plugins: readonly PublicPlugin[]): string {
  if (!plugins.length) return ''
  return railHtml('plugins', 'Explore Plugins', 'explore-plugins-heading', plugins, pluginCardHtml)
}

export function homeOffersHtml(): string {
  const cards = OFFER_SERVICES.map((offer) => {
    const thumb = offer.image.includes('custom-texture') ? 'hub-offer__thumb hub-offer__thumb--contain' : 'hub-offer__thumb'
    return '<article class="hub-offer__card"><div class="hub-offer__media" tabindex="0">' +
      `<img class="${thumb}" src="${escapeHtml(offer.image)}" alt="${escapeHtml(`${offer.title} service preview`)}" width="${offer.imageWidth}" height="${offer.imageHeight}" loading="lazy" decoding="async" />` +
      `<div class="hub-offer__details"><p>${escapeHtml(offer.summary)}</p><ul>${offer.points.map((point) => `<li>${CHECK}${escapeHtml(point)}</li>`).join('')}</ul></div></div>` +
      `<div class="hub-offer__label"><span class="hub-offer__icon"><svg viewBox="0 0 24 24" aria-hidden="true">${OFFER_ICONS[offer.icon]}</svg></span><h3>${escapeHtml(offer.title)}</h3></div>` +
      `<a class="home-page__cta hub-offer__cta" href="/custom-projects">${escapeHtml(offer.cta)}</a></article>`
  }).join('')
  return '<section class="browse-rail-section browse-rail-section--models hub-offer" aria-labelledby="what-we-offer-heading">' +
    '<div class="browse-rail-section__header"><h2 id="what-we-offer-heading" class="browse-rail-section__title">What we offer</h2></div>' +
    `<div class="hub-offer__grid">${cards}</div></section>`
}
