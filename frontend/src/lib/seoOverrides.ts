import { hasCatalogFilters, readCatalogPage } from './modelCatalogSeo'
import { SITE_NAME } from './seo'

/**
 * Tags the SEO team saved for a page in the SEO console (backend seo app, phase 2). An empty
 * field is left out and the page keeps its built-in text. The Worker (worker/seo.ts) and the app
 * (useDocumentSeo) both apply them with applySeoOverride, so the first HTML and the page after
 * it loads say the same thing.
 */
export interface SeoOverrideValues {
  title?: string
  description?: string
  keywords?: string[]
  og_title?: string
  og_description?: string
  /** Absolute https:// address, or a path on this site. */
  og_image?: string
  og_image_alt?: string
  noindex?: boolean
  /** Another page of this site, as a path ("/3d-models"). */
  canonical_path?: string
}

export type SeoOverrideMap = Readonly<Record<string, SeoOverrideValues>>

/** Public list of every page's saved tags (backend seo.views.PublicPageSeoView). */
export const PAGE_SEO_API_PATH = '/api/v1/page-seo/'
/** Where the Worker reports a followed redirect (backend seo.views.RedirectHitView). */
export const REDIRECT_HIT_API_PATH = '/api/v1/page-seo/redirect-hit/'
/** The Worker puts the served page's own tags here, so the app has them before any request. */
export const SEO_OVERRIDE_SCRIPT_ID = 'seo-override'

const TEXT_FIELDS = ['title', 'description', 'og_title', 'og_description', 'og_image', 'og_image_alt', 'canonical_path'] as const
const TEXT_LIMIT = 1000

/** One page's values, keeping only fields of the expected type. undefined: nothing usable. */
export function sanitizeOverride(value: unknown): SeoOverrideValues | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const source = value as Record<string, unknown>
  const result: SeoOverrideValues = {}
  for (const field of TEXT_FIELDS) {
    const text = source[field]
    if (typeof text === 'string' && text.trim() && text.length <= TEXT_LIMIT) result[field] = text.trim()
  }
  if (result.canonical_path && !/^\/(?!\/)[^?#\s\\]*$/.test(result.canonical_path)) delete result.canonical_path
  if (result.og_image && !/^(?:https:\/\/|\/(?!\/))/.test(result.og_image)) delete result.og_image
  if (Array.isArray(source.keywords)) {
    const keywords = source.keywords.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      .map((item) => item.trim()).slice(0, 20)
    if (keywords.length) result.keywords = keywords
  }
  if (source.noindex === true) result.noindex = true
  return Object.keys(result).length ? result : undefined
}

/** The public list's answer as a map of page path to values; anything malformed is dropped. */
export function parseOverrideMap(body: unknown): SeoOverrideMap {
  const pages = body && typeof body === 'object' ? (body as { pages?: unknown }).pages : undefined
  if (!pages || typeof pages !== 'object' || Array.isArray(pages)) return {}
  const map: Record<string, SeoOverrideValues> = {}
  for (const [path, value] of Object.entries(pages as Record<string, unknown>)) {
    const clean = sanitizeOverride(value)
    if (clean && path.startsWith('/')) map[path] = clean
  }
  return map
}

/** Page addresses as the console stores them: no trailing slash ("/" stays "/"). */
export function overridePath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/'
}

/**
 * Saved tags describe a page's clean address. A later catalog page (?page=2) or a filtered or
 * searched view has its own title and canonical, so it keeps them.
 */
export function overrideAppliesTo(params: URLSearchParams): boolean {
  return readCatalogPage(params) === 1 && !hasCatalogFilters(params)
}

/** The fields of a page's head that saved tags can change (worker PageSeo, useDocumentSeo). */
export interface OverridableSeo {
  title?: string
  description?: string
  keywords?: string[]
  ogTitle?: string
  ogDescription?: string
  image?: string
  imageAlt?: string
  robots?: string
  canonicalPath?: string
  structuredData?: Record<string, unknown>
}

// Schema types that describe the page itself: they take the saved description, and the canonical
// address as their url. Breadcrumbs, offers and the like are left alone.
const PAGE_ENTITY_TYPES = new Set([
  'WebPage', 'AboutPage', 'ContactPage', 'FAQPage', 'CollectionPage', 'ItemPage', 'Blog',
  'BlogPosting', 'Article', 'Product', 'SoftwareApplication', 'Service',
])
// These name the page, so a saved SEO title (without " | AssetHive3D") becomes their name.
// A product or post keeps its real name: Google wants structured data to match the page.
const NAMED_BY_TITLE = new Set(['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'Blog'])
// The home page's site-wide entities: they take the saved description only.
const SITE_ENTITY_TYPES = new Set(['Organization', 'WebSite'])

function entityTypes(entity: Record<string, unknown>): string[] {
  const type = entity['@type']
  return Array.isArray(type) ? type.filter((item): item is string => typeof item === 'string') : typeof type === 'string' ? [type] : []
}

function pageName(title: string): string {
  const suffix = ` | ${SITE_NAME}`
  return title.endsWith(suffix) ? title.slice(0, -suffix.length) : title
}

function patchEntity(entity: Record<string, unknown>, override: SeoOverrideValues, canonicalUrl: string | undefined): Record<string, unknown> {
  const types = entityTypes(entity)
  const isPage = types.some((type) => PAGE_ENTITY_TYPES.has(type))
  const isSite = types.some((type) => SITE_ENTITY_TYPES.has(type))
  if (!isPage && !isSite) return entity
  const next = { ...entity }
  if (override.description) next.description = override.description
  if (isPage && canonicalUrl) next.url = canonicalUrl
  if (override.title && types.some((type) => NAMED_BY_TITLE.has(type))) next.name = pageName(override.title)
  return next
}

/** The page's structured data rebuilt with the saved description, name and canonical address. */
export function patchStructuredData(
  data: Record<string, unknown> | undefined,
  override: SeoOverrideValues,
  origin: string,
): Record<string, unknown> | undefined {
  if (!data) return data
  const canonicalUrl = override.canonical_path && origin ? new URL(override.canonical_path, `${origin}/`).toString() : undefined
  const graph = data['@graph']
  if (Array.isArray(graph)) {
    return {
      ...data,
      '@graph': graph.map((entity) => entity && typeof entity === 'object' ? patchEntity(entity as Record<string, unknown>, override, canonicalUrl) : entity),
    }
  }
  return patchEntity(data, override, canonicalUrl)
}

/** ``seo`` with the saved tags laid over it. Without saved tags it is returned unchanged. */
export function applySeoOverride<T extends OverridableSeo>(seo: T, override: SeoOverrideValues | undefined, origin: string): T {
  if (!override) return seo
  const next: T = { ...seo }
  if (override.title) next.title = override.title
  if (override.description) next.description = override.description
  if (override.keywords?.length) next.keywords = override.keywords
  if (override.og_title) next.ogTitle = override.og_title
  if (override.og_description) next.ogDescription = override.og_description
  if (override.og_image) {
    next.image = override.og_image
    // A new picture needs its own alt text; the old one described a different picture.
    next.imageAlt = override.og_image_alt || undefined
  } else if (override.og_image_alt) {
    next.imageAlt = override.og_image_alt
  }
  if (override.noindex && !/noindex/i.test(seo.robots ?? '')) next.robots = 'noindex, follow'
  if (override.canonical_path) next.canonicalPath = override.canonical_path
  if (seo.structuredData) next.structuredData = patchStructuredData(seo.structuredData, override, origin)
  return next
}

/** 301 rules from the SEO console (phase 3): old address -> new address, both paths on this site. */
export type RedirectMap = Readonly<Record<string, string>>

const SITE_PATH = /^\/(?!\/)[^?#\s\\]*$/

/** The public list's ``redirects``, keeping only rules from one site path to another. */
export function parseRedirectMap(body: unknown): RedirectMap {
  const rules = body && typeof body === 'object' ? (body as { redirects?: unknown }).redirects : undefined
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return {}
  const map: Record<string, string> = {}
  for (const [from, to] of Object.entries(rules as Record<string, unknown>)) {
    if (typeof to === 'string' && from !== to && SITE_PATH.test(from) && SITE_PATH.test(to) && from.length <= 500 && to.length <= 500) {
      map[from] = to
    }
  }
  return map
}
