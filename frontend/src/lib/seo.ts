import type { PublicProductDetail } from '../types/product'
import { formatMoney } from './format'
import { productGalleryImages, productPriceSummary } from './productPage'
import { productFormats, productSpecifications } from './productSpecifications'
import { ratingNumbers } from './ratings'

/** One spelling of the brand everywhere search engines read it. */
export const SITE_NAME = 'AssetHive3D'
export const DEFAULT_OG_IMAGE_PATH = '/og-default.jpg'
export const DEFAULT_SOCIAL_IMAGE = DEFAULT_OG_IMAGE_PATH
export const DEFAULT_SOCIAL_IMAGE_ALT = 'Sofa, armchair and coffee table in a modern interior, with the AssetHive3D name'
export const LOGO_PATH = '/images/AssetHive%203D.svg'

export const HOME_TITLE = `${SITE_NAME} | Buy & Download 3D Models and Blender Plugins`
export const HOME_DESCRIPTION =
  'Furniture and interior 3D models for visualization, architecture and games, ' +
  'plus Blender and Unreal plugins. Secure checkout and instant download.'

const TITLE_LIMIT = 60
const DESCRIPTION_LIMIT = 155

/**
 * The public address of the site, without a trailing slash. Set VITE_SITE_URL at build time
 * (for example https://assethive3d.com) so canonical links and social cards use the real
 * domain; falls back to the address the page is served from.
 */
export function getSiteUrl(): string {
  const configured = String(import.meta.env.VITE_SITE_URL ?? '').trim()
  const base = configured || (typeof window !== 'undefined' ? window.location.origin : '')
  return base.replace(/\/+$/, '')
}

export function absoluteUrl(pathOrUrl: string, origin = getSiteUrl()): string {
  const value = pathOrUrl.trim()
  if (/^https?:\/\//i.test(value)) return value
  return `${origin}${value.startsWith('/') ? value : `/${value}`}`
}

/**
 * Collapse whitespace and cut at a word boundary so a snippet never ends mid-word. No "…" is
 * added: search results add their own when they shorten a snippet.
 */
export function truncateText(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= limit) return clean
  // One character more, so a word that ends exactly at the limit is kept whole.
  const cut = clean.slice(0, limit + 1)
  const lastSpace = cut.lastIndexOf(' ')
  const kept = lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : clean.slice(0, limit)
  return kept.replace(/[\s,;:(–-]+$/, '')
}

/** Remove markup a description might carry, so structured data stays plain text. */
export function plainText(text: string): string {
  return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

export function buildPageTitle(pageTitle: string): string {
  const suffix = ` | ${SITE_NAME}`
  return `${truncateText(pageTitle, TITLE_LIMIT + 6 - suffix.length)}${suffix}`
}

// Search audits allow 60 and count the dash as three, which leaves 58 characters. Longer than
// this, the formats are left out, then the category, then the brand.
const PRODUCT_TITLE_LIMIT = 58

/** "{Name} – {Category} 3D Model ({Formats}) | AssetHive3D", shortened step by step to fit.
 * The product's name is always kept whole. */
export function buildProductTitle(name: string, categoryName?: string, formats: readonly string[] = []): string {
  const withCategory = categoryName ? `${name} – ${categoryName} 3D Model` : ''
  const candidates = [
    withCategory && formats.length ? `${withCategory} (${formats.join(', ')}) | ${SITE_NAME}` : '',
    withCategory ? `${withCategory} | ${SITE_NAME}` : '',
    `${name} 3D Model | ${SITE_NAME}`,
  ]
  return candidates.find((title) => title && title.length <= PRODUCT_TITLE_LIMIT) ?? `${name} 3D Model`
}

/** The product facts a meta description is built from. */
export interface ProductDescriptionInput {
  name: string
  short_description?: string
  description?: string
  software_used?: string
  formats: readonly string[]
  pbr_ready?: boolean
  polygon_count?: number | null
  license_type?: string
  isFree: boolean
  /** The headline price ("1.00"); with isFrom it is the cheapest package. */
  price: string
  currency: string
  isFrom: boolean
}

/**
 * Meta description for a product, 155 characters at most, made of whole sentences:
 * "{Name} 3D model for {Software}. Formats: {Formats}. PBR materials, N polygons. Standard
 * license, from $X." followed by the written sentences that fit. Every part comes
 * from the product's own data; a fact it lacks is left out, never guessed.
 */
export function buildProductDescription(input: ProductDescriptionInput): string {
  const software = input.software_used?.trim()
  const traits = [
    input.pbr_ready ? 'PBR materials' : '',
    typeof input.polygon_count === 'number' && input.polygon_count > 0
      ? `${input.polygon_count.toLocaleString('en-US')} polygons`
      : '',
  ].filter(Boolean)
  const license = `${licenseName(input.license_type)} license`
  const price = input.isFree
    ? `${license}, free download.`
    : `${license}, ${input.isFrom ? 'from ' : ''}${formatMoney(input.price, input.currency)}.`
  // "Drone 3D 3D model" reads badly: a name that already says 3D keeps its own wording.
  const subject = /\b3d(\s+models?)?$/i.test(input.name.trim()) ? input.name.trim() : `${input.name} 3D model`
  const facts = [
    `${subject}${software ? ` for ${software}` : ''}.`,
    input.formats.length ? `Formats: ${input.formats.join(', ')}.` : '',
    traits.length ? `${traits.join(', ')}.` : '',
    price,
  ].filter(Boolean).join(' ')
  const written = plainText(input.short_description || input.description || '')
  // Only whole sentences of the written text are added, so the snippet never stops mid-sentence.
  let text = facts
  for (const sentence of written ? written.split(/(?<=[.!?])\s+/) : []) {
    const next = `${text} ${sentence}`
    if (next.length > DESCRIPTION_LIMIT) break
    text = next
  }
  // Nothing added: close with what every purchase gets.
  const closed = `${facts} Secure checkout and instant download.`
  if (text === facts && !input.isFree && closed.length <= DESCRIPTION_LIMIT) text = closed
  return truncateText(text, DESCRIPTION_LIMIT)
}

function licenseName(value: string | undefined): string {
  const license = value?.trim() || 'standard'
  return license.charAt(0).toUpperCase() + license.slice(1)
}

export interface BreadcrumbItem {
  name: string
  path: string
}

export function buildBreadcrumbJsonLd(items: readonly BreadcrumbItem[], origin = getSiteUrl()): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path, origin),
    })),
  }
}

/** The id other entities point at, so the site's pages describe one organization, not several. */
export function organizationId(origin = getSiteUrl()): string {
  return `${origin}/#organization`
}

/** The site's own name for the company, shared by the home and About page data. */
export function buildOrganizationJsonLd(origin = getSiteUrl()): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': organizationId(origin),
    name: SITE_NAME,
    alternateName: 'AssetHive 3D',
    url: origin,
    logo: absoluteUrl(LOGO_PATH, origin),
    // The whole home description, as the page's meta tag has it; nothing is cut here.
    description: HOME_DESCRIPTION,
    knowsAbout: ['3D models', 'Furniture and interior 3D models', 'Blender plugins', 'Unreal Engine plugins', 'Custom 3D modeling and rendering'],
  }
}

export function buildWebSiteJsonLd(origin = getSiteUrl()): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${origin}/#website`,
    name: SITE_NAME,
    alternateName: 'AssetHive 3D',
    url: origin,
    description: HOME_DESCRIPTION,
    inLanguage: 'en',
    publisher: { '@id': organizationId(origin) },
    // The home page's search box sends the same request: /3d-models?search=...
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${origin}/3d-models?search={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  }
}

export function buildItemListJsonLd(
  name: string,
  items: readonly { name: string; path: string }[],
  origin = getSiteUrl(),
  firstPosition = 1,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: firstPosition + index,
      url: absoluteUrl(item.path, origin),
      name: item.name,
    })),
  }
}

/** schema.org CollectionPage for a catalog, category or category index page. */
export function buildCollectionPageJsonLd(
  name: string,
  description: string,
  path: string,
  origin = getSiteUrl(),
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    description,
    url: absoluteUrl(path, origin),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: origin },
  }
}

// The whole description, as the page shows it; only a runaway text is shortened.
const JSON_LD_DESCRIPTION_LIMIT = 5000

const COUNT_SPECS = new Set(['Polygons', 'Vertices', 'Materials'])
const TECHNICAL_SPECS = ['Type', 'Software', 'Polygons', 'Vertices', 'Materials', 'Renderer', 'Texture type', 'PBR materials', 'Texture maps', 'Texture formats']

/**
 * The technical facts the page's specifications table shows, as schema.org PropertyValue rows. A
 * row exists only when the model has that detail, so nothing here is guessed or filled in.
 */
function productTechnicalProperties(product: PublicProductDetail): Record<string, unknown>[] {
  return productSpecifications(product)
    .filter((row) => TECHNICAL_SPECS.includes(row.label))
    .map((row) => ({
      '@type': 'PropertyValue',
      name: row.label,
      value: COUNT_SPECS.has(row.label) ? Number(row.value.replace(/,/g, '')) : row.value,
    }))
}

/**
 * The model itself as a schema.org 3DModel (a MediaObject): its file formats and the license page.
 * The files are sold, so no download address is given.
 */
function build3DModelJsonLd(
  product: PublicProductDetail,
  url: string,
  origin: string,
  image: string | undefined,
): Record<string, unknown> {
  const formats = productFormats(product)
  const model: Record<string, unknown> = {
    '@type': '3DModel',
    name: `${product.name} 3D model`,
    url,
    license: absoluteUrl('/license', origin),
    creator: { '@type': 'Organization', name: SITE_NAME, url: origin },
  }
  if (formats.length > 0) model.encodingFormat = formats
  if (image) model.image = image
  return model
}

/**
 * schema.org Product with its offer, so a result can show the price. Only real values go in, all
 * of them visible on the page: the price block (one Offer, or an AggregateOffer from the
 * cheapest to the dearest package), the gallery images, the full description and the Model ID.
 * The rating appears only when people have rated the model: the average and count of the
 * visible star ratings, shown on the page as "4.5 out of 5 · 8 ratings". Most ratings carry no
 * written review, so the count is a ratingCount, not a reviewCount.
 */
export function buildProductJsonLd(product: PublicProductDetail, path: string, origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl(path, origin)
  const images = [
    ...productGalleryImages(product.name, product.thumbnail, product.images ?? []).map((image) => image.src),
    product.thumbnail,
  ]
    .filter(Boolean)
    .map((image) => absoluteUrl(image, origin))
  const prices = productPriceSummary(product)
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: truncateText(plainText(product.description || product.short_description || product.name), JSON_LD_DESCRIPTION_LIMIT),
    url,
    sku: product.sku || product.id,
    productID: product.id,
    category: product.category.name,
    brand: { '@type': 'Brand', name: SITE_NAME },
  }
  if (images.length > 0) data.image = [...new Set(images)]
  const properties = productTechnicalProperties(product)
  if (properties.length > 0) data.additionalProperty = properties
  data.subjectOf = build3DModelJsonLd(product, url, origin, images[0])
  const low = Number(prices.current)
  const high = Number(prices.highest)
  const seller = { '@type': 'Organization', name: SITE_NAME, url: origin }
  if (Number.isFinite(low) && low >= 0) {
    data.offers = prices.isFrom && high > low
      ? {
        '@type': 'AggregateOffer',
        url,
        priceCurrency: product.currency,
        lowPrice: low.toFixed(2),
        highPrice: high.toFixed(2),
        offerCount: product.packages.length,
        availability: 'https://schema.org/InStock',
        seller,
      }
      : {
        '@type': 'Offer',
        url,
        priceCurrency: product.currency,
        price: low.toFixed(2),
        availability: 'https://schema.org/InStock',
        seller,
      }
  }
  const aggregateRating = buildAggregateRating(product)
  if (aggregateRating) data.aggregateRating = aggregateRating
  return data
}

type PriceFields = Pick<PublicProductDetail, 'price' | 'currency' | 'discount_price'>
type RatingFields = Pick<PublicProductDetail, 'average_rating' | 'review_count'>

function buildOffer({ price, currency, discount_price }: PriceFields) {
  return {
    '@type': 'Offer',
    price: discount_price ?? price,
    priceCurrency: currency,
    availability: 'https://schema.org/InStock',
  }
}

function buildAggregateRating(fields: RatingFields) {
  const shown = ratingNumbers(fields)
  if (!shown) return undefined
  return {
    '@type': 'AggregateRating',
    ratingValue: shown.average,
    ratingCount: shown.count,
    bestRating: 5,
    worstRating: 1,
  }
}

export interface ProductSeoInput extends PriceFields, RatingFields {
  id: string
  name: string
  short_description: string
  thumbnail: string
  category?: { name: string } | null
  software_used?: string
}

/** schema.org Product data for a 3D model listing. */
export function buildProductStructuredData(product: ProductSeoInput) {
  return {
    '@type': 'Product',
    name: product.name,
    description: product.short_description || product.name,
    image: product.thumbnail || undefined,
    sku: product.id,
    category: product.category?.name,
    brand: { '@type': 'Brand', name: SITE_NAME },
    offers: buildOffer(product),
    aggregateRating: buildAggregateRating(product),
  }
}

export interface PluginSeoInput extends PriceFields, RatingFields {
  name: string
  short_description: string
  thumbnail: string
  version: string
}

/** schema.org SoftwareApplication data for a software plugin listing. */
export function buildPluginStructuredData(plugin: PluginSeoInput) {
  return {
    '@type': 'SoftwareApplication',
    name: plugin.name,
    description: plugin.short_description || plugin.name,
    image: plugin.thumbnail || undefined,
    applicationCategory: 'DesignApplication',
    softwareVersion: plugin.version || undefined,
    offers: buildOffer(plugin),
    aggregateRating: buildAggregateRating(plugin),
  }
}

export function buildPluginJsonLd(
  plugin: PluginSeoInput & { slug: string },
  origin = getSiteUrl(),
): Record<string, unknown> {
  const url = absoluteUrl(`/plugins/${plugin.slug}`, origin)
  return {
    '@context': 'https://schema.org',
    ...buildPluginStructuredData(plugin),
    url,
    image: plugin.thumbnail ? absoluteUrl(plugin.thumbnail, origin) : undefined,
    offers: { ...buildOffer(plugin), url },
  }
}

export const buildProductPageTitle = buildProductTitle
export const buildProductMetaDescription = buildProductDescription

export function buildPluginPageTitle(pluginName: string): string {
  return buildPageTitle(`${pluginName} Plugin`)
}

export function buildPluginMetaDescription(pluginName: string, shortDescription: string): string {
  const trimmed = shortDescription.trim()
  if (trimmed) {
    return truncateText(plainText(trimmed), 160)
  }
  return `View details for ${pluginName} on ${SITE_NAME}.`
}

/** schema.org CollectionPage data for a catalog or category listing. */
export function buildCollectionStructuredData(name: string, description: string) {
  return {
    '@type': 'CollectionPage',
    name,
    description,
  }
}
