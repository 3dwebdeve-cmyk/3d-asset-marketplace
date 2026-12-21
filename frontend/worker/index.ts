import {
  appendSitemapLine,
  getNotFoundPageSeo,
  getPluginPageSeo,
  getProductPageSeo,
  getStaticPageSeo,
  isLikelyAssetPath,
  normalizePath,
  pageHeadingFromTitle,
  renderPrivateHead,
  renderSeoHead,
  escapeHtml,
  SLUG_PATTERN,
  type PageSeo,
} from './seo'
import type { PublicPlugin, PublicPluginDetail } from '../src/types/plugin'
import type { PaginatedPublicProducts, PublicProductDetail } from '../src/types/product'
import type { CategoryPublic } from '../src/types/category'
import { NOINDEX_CATEGORY_SLUGS, buildCategoryTitle, categoryPath, getCategorySeo } from '../src/lib/categorySeo'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildItemListJsonLd } from '../src/lib/seo'
import { buildPluginsPageGraph } from '../src/lib/sitePagesSeo'
import { productCardPrice } from '../src/lib/productPage'
import { publicImageUrl } from './productPage'
import { heroPreloadLink } from '../src/lib/heroBanners'
import {
  conditionalResponse,
  catalogDataKey,
  edgeCache,
  fromStoredCopy,
  isEdgeCacheable,
  sharedMaxAge,
  toStoredCopy,
  toCatalogDataCopy,
} from './edgeCache'
import { isKnownAppPath } from './routes'
import { blogFeedXml, blogSitemapXml, fetchBlogIndex, resolveBlogSeo, type BlogFetch } from './blogPages'
import { BLOG_FEED_PATH, BLOG_SITEMAP_PATH } from '../src/lib/blog'
import { resolveGuideSeo } from './guidePages'
import { applyCatalogSeo, catalogApiUrl, modelSummaries } from './catalogSeo'
import { hasCatalogFilters, readCatalogPage } from '../src/lib/modelCatalogSeo'
import { ALL_MODELS_SEO } from '../src/lib/categorySeo'
import { HOME_RAIL_SIZE, homeTrendingCategories } from '../src/lib/homeContent'
import { isAdminSpaPath } from '../src/config/adminPaths'
import { watchBackend, type UptimeEnv } from './uptimeWatch'
import { withTextPage } from './textPages'
import { SALES_PATH, resolveSalesSeo } from './salesPage'
import {
  PAGE_SEO_API_PATH,
  REDIRECT_HIT_API_PATH,
  applySeoOverride,
  overrideAppliesTo,
  parseOverrideMap,
  parseRedirectMap,
  type RedirectMap,
  type SeoOverrideMap,
} from '../src/lib/seoOverrides'

interface AssetsBinding {
  fetch(request: Request): Promise<Response>
}

export interface WorkerEnv extends UptimeEnv {
  ASSETS: AssetsBinding
  BACKEND_ORIGIN?: string
  /** Public origin for canonical URLs and the sitemap, e.g. https://example.com. Defaults to the request origin. */
  SITE_URL?: string
  // Shared with the backend (EDGE_SHARED_SECRET). Set it as a Worker secret, not a plain variable.
  EDGE_SHARED_SECRET?: string
}

type CatalogKind = 'products' | 'plugins'

/** The parts of the Workers ExecutionContext the Worker uses. */
export interface WorkerContext {
  waitUntil(promise: Promise<unknown>): void
}

// Product and plugin detail routes, e.g. /products/desk-lamp or /Plugins/uv-tools.
const DETAIL_ROUTE = /^\/(products|plugins)\/([^/]+)$/i
const DETAIL_TIMEOUT_MS = 4000
const CATALOG_CACHE_TTL_SECONDS = 300
// The similar models a product page asks for (ProductDetailsPage RELATED_PAGE_SIZE).
const RELATED_PAGE_SIZE = 13
const PLUGIN_HUB_SIZE = 24

/** One schema.org entity, wrapped as a @graph so more can be added beside it. */
function graphEntity(entity: Record<string, unknown>): Record<string, unknown> {
  return { '@graph': [withoutContext(entity)] }
}

function withoutContext(entity: Record<string, unknown>): Record<string, unknown> {
  const { '@context': _context, ...rest } = entity
  return rest
}

/** Plugins as crawlable links: picture, name and price. */
function pluginLinksHtml(plugins: readonly PublicPlugin[], origin: string): string {
  return `<section aria-label="Plugins"><h2>Plugins</h2><ul class="site-page-summary__cards">${plugins.map((plugin) => {
    const image = publicImageUrl(plugin.thumbnail, origin)
    const picture = image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(`${plugin.name} plugin`)}" loading="lazy" decoding="async" />` : ''
    const price = typeof plugin.price === 'string' ? `<p>${escapeHtml(productCardPrice(plugin))}</p>` : ''
    return `<li><a href="/plugins/${encodeURIComponent(plugin.slug)}">${picture}${escapeHtml(plugin.name)}</a>${price}</li>`
  }).join('')}</ul></section>`
}

// Same security headers nginx sends for the SPA (frontend/nginx.conf). The Worker
// serves static assets directly, so without these the Cloudflare deploy has no CSP.
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-zE9D5WxRTI78NIqAUKe913DUbW7J4X9G6Ee96tzfu/U=' https://accounts.google.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' blob: https://cloudflareinsights.com https://accounts.google.com https://*.googleapis.com https://*.sentry.io https://*.ingest.sentry.io https://media.assethive3d.com https://pub-a20fb6d206fc47a1b1e5e247e82838e0.r2.dev https://0d3f756f61c3239ec77f9941c82c20c3.r2.cloudflarestorage.com; worker-src 'self' blob:; frame-src https://accounts.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; report-uri /api/v1/security/csp-report/",
}

// The administrator console is never kept by a browser or the edge, so Back after sign-out or
// a restored browser cannot show it again. React Router matches /Console too, hence lower case.
export const CONSOLE_CACHE_CONTROL = 'no-store, no-cache, must-revalidate, private'

function isConsolePage(pathname: string): boolean {
  return isAdminSpaPath(pathname.toLowerCase().replace(/\/+$/, '') || '/')
}

function withNoStore(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('Cache-Control', CONSOLE_CACHE_CONTROL)
  headers.set('Pragma', 'no-cache')
  headers.set('Expires', '0')
  headers.delete('ETag')
  headers.delete('Last-Modified')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const isApiPath = (pathname: string): boolean =>
  pathname === '/api' || pathname.startsWith('/api/')

// The sitemap is built from the database by the backend; search engines ask for it at the site root.
const SITEMAP_PATH = '/sitemap.xml'
const UPSTREAM_SITEMAP_PATH = '/api/v1/sitemap.xml'

/**
 * robots.txt comes from the static file, plus a Sitemap line that uses whatever address the
 * visitor used. That keeps it correct on the current address and on the real domain later.
 */
async function robotsTxt(request: Request, env: WorkerEnv, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(405, 'Method not allowed.')
  }
  const asset = await env.ASSETS.fetch(request)
  const rules = asset.ok ? (await asset.text()).trimEnd() : 'User-agent: *\nAllow: /'
  return new Response(appendSitemapLine(rules, resolveSiteOrigin(env, url)), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}

/** The blog API, read through the Worker's tagged cache like the catalog (a save in the SEO
 * console clears it). Without a backend it is "unavailable". */
function blogFetch(env: WorkerEnv): BlogFetch {
  return async (apiPath) => {
    const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
    return backend ? fetchCatalogJson(new URL(apiPath, backend), env) : { kind: 'unavailable' }
  }
}

/** The blog's sitemap and RSS feed, built from the blog API (worker/blogPages.ts). If the API
 * cannot answer, 503: an empty sitemap would tell search engines the posts are gone. */
async function blogXml(request: Request, env: WorkerEnv, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(405, 'Method not allowed.')
  }
  const origin = resolveSiteOrigin(env, url)
  const feed = url.pathname === BLOG_FEED_PATH
  const [index, saved] = await Promise.all([fetchBlogIndex(blogFetch(env)), feed ? undefined : fetchSavedSeo(env)])
  if (!index) {
    return new Response(request.method === 'HEAD' ? null : 'The blog is not available right now.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '300', 'Cache-Control': 'no-store' },
    })
  }
  const body = feed ? blogFeedXml(index, origin) : blogSitemapXml(index, origin, hiddenPaths(saved))
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      'Content-Type': feed ? 'application/rss+xml; charset=utf-8' : 'application/xml; charset=utf-8',
      // Short, so a new post reaches the feed and the sitemap within minutes.
      'Cache-Control': 'public, max-age=300',
    },
  })
}

function backendOrigin(value: string | undefined): URL {
  if (!value) {
    throw new Error('BACKEND_ORIGIN is not configured')
  }

  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('BACKEND_ORIGIN must be an HTTPS origin without a path')
  }

  return url
}

function errorResponse(status: number, detail: string): Response {
  return Response.json(
    { detail },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  )
}

function resolveSiteOrigin(env: WorkerEnv, requestUrl: URL): string {
  const configured = env.SITE_URL?.trim()
  if (configured) {
    try {
      return new URL(configured).origin
    } catch {
      // A malformed SITE_URL should not break the site; fall back to the request origin.
    }
  }
  return requestUrl.origin
}

function optionalBackendOrigin(value: string | undefined): URL | undefined {
  try {
    return backendOrigin(value)
  } catch {
    return undefined
  }
}

type CatalogFetchResult =
  | { kind: 'ok'; body: unknown }
  | { kind: 'missing' }
  | { kind: 'moved'; slug: string }
  | { kind: 'unavailable' }

interface SavedSeo {
  pages: SeoOverrideMap
  redirects: RedirectMap
}

/** The SEO console's saved tags for every page and its 301 rules (backend PublicPageSeoView),
 * kept with the catalog data and cleared with it on every save. undefined: no answer. */
async function fetchSavedSeo(env: WorkerEnv): Promise<SavedSeo | undefined> {
  const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
  if (!backend) return undefined
  const result = await fetchCatalogJson(new URL(PAGE_SEO_API_PATH, backend), env)
  return result.kind === 'ok' ? { pages: parseOverrideMap(result.body), redirects: parseRedirectMap(result.body) } : undefined
}

/** Pages set to noindex, pointing their canonical elsewhere, or redirected: not for a sitemap. */
function hiddenPaths(saved: SavedSeo | undefined): Set<string> {
  return new Set([
    ...Object.entries(saved?.pages ?? {})
      .filter(([, values]) => values.noindex || values.canonical_path)
      .map(([path]) => path),
    ...Object.keys(saved?.redirects ?? {}),
  ])
}

/** Tells the backend a visitor followed a rule, for "last used" in the console. Signed with the
 * edge secret, which the backend requires; without it nothing is sent. Never delays the visitor. */
async function reportRedirectHit(env: WorkerEnv, fromPath: string): Promise<void> {
  const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
  if (!backend || !env.EDGE_SHARED_SECRET) return
  await fetch(new URL(REDIRECT_HIT_API_PATH, backend), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Edge-Secret': env.EDGE_SHARED_SECRET },
    body: JSON.stringify({ from_path: fromPath }),
    signal: AbortSignal.timeout(DETAIL_TIMEOUT_MS),
  }).then(() => undefined, () => undefined)
}

/** Reads a public catalog endpoint. Failures are reported, never thrown, so pages still render. */
async function fetchCatalogJson(url: URL, env: WorkerEnv): Promise<CatalogFetchResult> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  // With EDGE_REQUIRE on, the backend refuses calls that do not carry the shared secret.
  if (env.EDGE_SHARED_SECRET) {
    headers['X-Edge-Secret'] = env.EDGE_SHARED_SECRET
  }
  // Kept in the Worker's own cache (tagged, so the backend can clear it the moment the catalog
  // changes) rather than by fetch's cacheTtl, which a purge on the shop's domain cannot reach.
  const cache = edgeCache()
  const dataKey = cache ? catalogDataKey(url, env.SITE_URL) : undefined
  if (cache && dataKey) {
    const stored = await cache.match(dataKey).catch(() => undefined)
    if (stored) {
      try {
        return { kind: 'ok', body: await stored.json() }
      } catch {
        // an unreadable copy is ignored; the answer is fetched again below
      }
    }
  }
  let response: Response
  try {
    response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(DETAIL_TIMEOUT_MS),
      // An old product address answers 301 (backend ProductDetailView); the page itself must
      // redirect, so the move is read here instead of followed.
      redirect: 'manual',
    })
  } catch {
    return { kind: 'unavailable' }
  }

  if (!response) return { kind: 'unavailable' }
  if (response.status === 404) {
    return { kind: 'missing' }
  }
  if (response.status === 301 || response.status === 308) {
    // Only a slug is taken from the answer, and only one a product can have.
    const target = /^\/api\/v1\/(?:products|plugins)\/([^/]+)\/$/.exec(
      new URL(response.headers.get('Location') ?? '', url).pathname,
    )?.[1]
    const slug = target ? decodeURIComponent(target) : ''
    return SLUG_PATTERN.test(slug) ? { kind: 'moved', slug } : { kind: 'unavailable' }
  }
  if (!response.ok) {
    return { kind: 'unavailable' }
  }

  try {
    const text = await response.text()
    const body: unknown = JSON.parse(text)
    if (cache && dataKey) {
      await cache.put(dataKey, toCatalogDataCopy(text, CATALOG_CACHE_TTL_SECONDS)).catch(() => undefined)
    }
    return { kind: 'ok', body }
  } catch {
    return { kind: 'unavailable' }
  }
}

function hasCatalogShape(body: unknown): body is PublicProductDetail | PublicPluginDetail {
  if (typeof body !== 'object' || body === null) {
    return false
  }
  const candidate = body as { name?: unknown; category?: unknown }
  return (
    typeof candidate.name === 'string' &&
    typeof candidate.category === 'object' &&
    candidate.category !== null
  )
}

async function resolveDetailSeo(
  kind: CatalogKind,
  slug: string,
  env: WorkerEnv,
  siteOrigin: string,
): Promise<PageSeo | undefined> {
  const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
  if (!backend) {
    return undefined
  }

  const result = await fetchCatalogJson(
    new URL(`/api/v1/${kind}/${encodeURIComponent(slug)}/`, backend),
    env,
  )
  if (result.kind === 'missing') {
    return getNotFoundPageSeo(kind === 'products' ? 'Product' : 'Plugin')
  }
  if (result.kind === 'moved') {
    return { ...getNotFoundPageSeo('Product'), status: 301, redirectTo: `/${kind}/${encodeURIComponent(result.slug)}` }
  }
  if (result.kind !== 'ok' || !hasCatalogShape(result.body)) {
    return undefined
  }
  if (kind !== 'products') {
    return getPluginPageSeo(result.body as PublicPluginDetail, siteOrigin)
  }

  const product = result.body as PublicProductDetail
  // The similar models, asked for exactly as the page asks (ProductDetailsPage): the page then
  // starts from this answer. Without it the page still renders, only without the list.
  const relatedUrl = new URL('/api/v1/products/', backend)
  relatedUrl.searchParams.set('category_id', product.category.id)
  relatedUrl.searchParams.set('page', '1')
  relatedUrl.searchParams.set('page_size', String(RELATED_PAGE_SIZE))
  relatedUrl.searchParams.set('ordering', '-created_at')
  const related = await fetchCatalogJson(relatedUrl, env)
  const relatedListing = related.kind === 'ok' && Array.isArray((related.body as { results?: unknown } | null)?.results)
    ? related.body as PaginatedPublicProducts
    : null
  return getProductPageSeo(product, siteOrigin, relatedListing)
}

/** The public categories, following the API's pages on our own origin. undefined: no answer. */
async function fetchCategories(env: WorkerEnv, backend: URL): Promise<CategoryPublic[] | undefined> {
  return (await fetchCategoryPages(env, backend))?.categories
}

/** The public categories, and the API's first page of them as it answered (the one the app asks
 * for, firstCategoriesPageQuery). undefined: no answer. */
async function fetchCategoryPages(env: WorkerEnv, backend: URL): Promise<{ categories: CategoryPublic[]; firstPage: unknown } | undefined> {
  const categories: CategoryPublic[] = []
  let firstPage: unknown
  for (let page = 1; page <= 20; page += 1) {
    const url = new URL('/api/v1/categories/', backend)
    url.searchParams.set('page_size', '100')
    url.searchParams.set('page', String(page))
    const result = await fetchCatalogJson(url, env)
    if (result.kind !== 'ok' || typeof result.body !== 'object' || !result.body) return undefined
    const body = result.body as { results?: CategoryPublic[]; next?: unknown }
    if (!Array.isArray(body.results)) return undefined
    if (page === 1) firstPage = body
    categories.push(...body.results.filter((item) =>
      typeof item?.slug === 'string' && /^[a-z0-9_-]+$/i.test(item.slug) && typeof item.name === 'string'))
    if (!body.next) return { categories, firstPage }
  }
  return { categories, firstPage }
}

/** Category links with their pictures, as crawlable HTML. */
function categoryLinksHtml(categories: readonly CategoryPublic[], origin: string, heading: string): string {
  const shown = categories.filter((item) => !NOINDEX_CATEGORY_SLUGS.has(item.slug))
  if (!shown.length) return ''
  return `<section aria-label="${escapeHtml(heading)}"><h2>${escapeHtml(heading)}</h2><ul class="site-page-summary__cards">${shown.map((item) => {
    const copy = getCategorySeo(item.slug, item.name, item.description)
    const image = publicImageUrl(item.image, origin)
    const picture = image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(`${copy.h1}`)}" loading="lazy" decoding="async" />` : ''
    return `<li><a href="${escapeHtml(categoryPath(item.slug))}">${picture}${escapeHtml(copy.h1)}</a><p>${escapeHtml(copy.intro)}</p></li>`
  }).join('')}</ul></section>`
}

/** Head content for a page path, or undefined when the client should render its own head. */
async function resolvePageSeo(
  path: string,
  env: WorkerEnv,
  siteOrigin: string,
  params: URLSearchParams,
): Promise<PageSeo | undefined> {
  if (path === SALES_PATH) {
    return resolveSalesSeo(optionalBackendOrigin(env.BACKEND_ORIGIN), siteOrigin, async (url) => {
      const result = await fetchCatalogJson(url, env)
      return result.kind === 'ok' ? result.body : undefined
    })
  }
  const guide = resolveGuideSeo(path, siteOrigin)
  if (guide) return guide
  if (path === '/blog' || path.startsWith('/blog/')) return resolveBlogSeo(path, siteOrigin, blogFetch(env), params)
  const staticSeo = getStaticPageSeo(path, siteOrigin)
  if (staticSeo) {
    if (path === '/3d-models') {
      staticSeo.heading = ALL_MODELS_SEO.h1
      staticSeo.intro = ALL_MODELS_SEO.intro
      staticSeo.modelsHeading = '3D models'
      staticSeo.structuredData = graphEntity(buildBreadcrumbJsonLd([
        { name: 'Home', path: '/' },
        { name: '3D Models', path: '/3d-models' },
      ], siteOrigin))
      const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
      if (backend) {
        if (hasCatalogFilters(params)) return applyCatalogSeo(staticSeo, null, path, params, siteOrigin)
        // The categories fill the page's category filter, as in the app.
        const [result, categories] = await Promise.all([
          fetchCatalogJson(catalogApiUrl(backend, params), env), fetchCategoryPages(env, backend),
        ])
        if (result.kind === 'missing' && readCatalogPage(params) > 1) return getNotFoundPageSeo('Page')
        return applyCatalogSeo(staticSeo, result.kind === 'ok' ? result.body : null, path, params, siteOrigin,
          { categoriesPage: categories?.firstPage })
      }
    }
    if (path === '/plugins') {
      // Like an empty category, the plugin hub stays out of search until it has a plugin to show.
      // Only a definite count of 0 does this; if the backend cannot answer, the page stays indexable.
      const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
      if (backend) {
        const plugins = await fetchCatalogJson(new URL(`/api/v1/plugins/?page=1&page_size=${PLUGIN_HUB_SIZE}`, backend), env)
        const body = plugins.kind === 'ok' ? plugins.body as { count?: unknown; results?: unknown } | null : null
        if (body?.count === 0) {
          staticSeo.robots = 'noindex, follow'
          // The page's "coming soon" state goes into the first HTML (worker/textPages.ts).
          staticSeo.catalogEmpty = true
        }
        const listed = Array.isArray(body?.results) ? (body.results as PublicPlugin[]).filter((item) =>
          typeof item?.name === 'string' && typeof item.slug === 'string' && SLUG_PATTERN.test(item.slug)) : []
        if (listed.length) {
          staticSeo.extraContent = pluginLinksHtml(listed, siteOrigin)
          staticSeo.structuredData = buildPluginsPageGraph(listed, siteOrigin)
          staticSeo.serverRendered = true
        }
      }
    }
    if (path === '/categories') {
      const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
      const categories = backend ? await fetchCategories(env, backend) : undefined
      if (categories?.length) {
        const shown = categories.filter((item) => !NOINDEX_CATEGORY_SLUGS.has(item.slug))
        const crumbs = [{ name: 'Home', path: '/' }, { name: 'Categories', path: '/categories' }]
        staticSeo.extraContent = categoryLinksHtml(categories, siteOrigin, '3D model categories')
        staticSeo.serverRendered = true
        staticSeo.structuredData = {
          '@graph': [
            buildCollectionPageJsonLd(pageHeadingFromTitle(staticSeo.title), staticSeo.description, '/categories', siteOrigin),
            buildBreadcrumbJsonLd(crumbs, siteOrigin),
            buildItemListJsonLd('3D model categories', shown.map((item) => ({
              name: getCategorySeo(item.slug, item.name, item.description).h1, path: categoryPath(item.slug),
            })), siteOrigin),
          ].map(withoutContext),
        }
      }
    }
    if (path === '/') {
      const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
      if (backend) {
        const recent = new URL(`/api/v1/products/?page=1&page_size=${HOME_RAIL_SIZE}&ordering=-created_at`, backend)
        const trending = new URL('/api/v1/categories/trending/?limit=50', backend)
        // The same newest plugins the app's "Explore Plugins" rail asks for.
        const newestPlugins = new URL(`/api/v1/plugins/?page=1&page_size=${HOME_RAIL_SIZE}&ordering=-created_at`, backend)
        const [products, categories, trendingCategories, plugins] = await Promise.all([
          fetchCatalogJson(recent, env), fetchCategories(env, backend), fetchCatalogJson(trending, env),
          fetchCatalogJson(newestPlugins, env),
        ])
        // The app starts from the same answers (src/lib/initialData.ts), so it shows these cards.
        staticSeo.initialData = { home: {
          products: products.kind === 'ok' ? products.body : undefined,
          plugins: plugins.kind === 'ok' ? plugins.body : undefined,
          trendingCategories: trendingCategories.kind === 'ok' ? trendingCategories.body : undefined,
        } }
        const pluginList = plugins.kind === 'ok' ? (plugins.body as { results?: unknown } | null)?.results : undefined
        if (Array.isArray(pluginList)) {
          staticSeo.homePlugins = (pluginList as PublicPlugin[]).filter((item) =>
            typeof item?.id === 'string' && typeof item.name === 'string' && typeof item.slug === 'string' && SLUG_PATTERN.test(item.slug))
        }
        if (products.kind === 'ok') staticSeo.models = modelSummaries(products.body)
        // The same list and order the app's "Trending Categories" shows (ProductsBrowsePage.tsx).
        if (trendingCategories.kind === 'ok' && Array.isArray(trendingCategories.body)) {
          staticSeo.homeCategories = homeTrendingCategories((trendingCategories.body as CategoryPublic[]).filter((item) =>
            typeof item?.slug === 'string' && /^[a-z0-9_-]+$/i.test(item.slug) && typeof item.name === 'string'))
        }
        if (categories?.length) staticSeo.extraContent = categoryLinksHtml(categories, siteOrigin, 'Browse by category')
        if (staticSeo.models?.length) staticSeo.serverRendered = true
      }
    }
    return staticSeo
  }

  const categoryMatch = /^\/3d-models\/([a-z0-9_-]+)$/i.exec(path)
  if (categoryMatch) {
    const backend = optionalBackendOrigin(env.BACKEND_ORIGIN)
    if (!backend) return undefined
    const slug = categoryMatch[1].toLowerCase()
    const pages = await fetchCategoryPages(env, backend)
    if (!pages) return undefined
    const category = pages.categories.find((item) => item.slug === slug)
    if (!category) {
      return { title: 'Category not found | AssetHive3D', description: 'The requested category could not be found.', ogType: 'website', status: 404, robots: 'noindex, nofollow' }
    }
    const copy = getCategorySeo(slug, category.name, category.description)
    const productsUrl = catalogApiUrl(backend, params, category.id)
    const products = await fetchCatalogJson(productsUrl, env)
    if (products.kind === 'missing' && readCatalogPage(params) > 1) return getNotFoundPageSeo('Page')
    const listing = products.kind === 'ok' ? products.body as { results?: unknown[] } : null
    const empty = Array.isArray(listing?.results) && listing.results.length === 0
    const crumbs = [
      { name: 'Home', path: '/' },
      { name: '3D Models', path: '/3d-models' },
      { name: copy.h1, path: categoryPath(slug) },
    ]
    return applyCatalogSeo({
      title: buildCategoryTitle(copy), description: copy.description, ogType: 'website', status: 200,
      heading: copy.h1,
      intro: copy.intro,
      canonicalPath: categoryPath(slug),
      robots: !copy.indexable || empty ? 'noindex, follow' : undefined,
      structuredData: graphEntity(buildBreadcrumbJsonLd(crumbs, siteOrigin)),
    }, products.kind === 'ok' ? products.body : null, categoryPath(slug), params, siteOrigin,
    { category, categoriesPage: pages.firstPage })
  }

  const match = DETAIL_ROUTE.exec(path)
  if (!match) {
    // An address the app has no page for: answer 404 so it is not indexed as a copy of the home page.
    return isKnownAppPath(path) ? undefined : getNotFoundPageSeo('Page')
  }

  const kind = match[1].toLowerCase() as CatalogKind
  if (!SLUG_PATTERN.test(match[2])) {
    // No product or plugin can have this address.
    return getNotFoundPageSeo(kind === 'products' ? 'Product' : 'Plugin')
  }
  return resolveDetailSeo(kind, match[2], env, siteOrigin)
}


const PRIVATE_PAGE = /^\/(?:cart|checkout|dashboard|profile|login|register|forgot-password|reset-password|verify-email|account|console|admin)(?:\/|$)/i

// "Customise this model / plugin": one near-copy page per item, so none belongs in search results.
const CUSTOMISE_PAGE = /^\/(?:products|plugins)\/[^/]+\/customise$/i

function isPrivatePagePath(path: string): boolean {
  return PRIVATE_PAGE.test(path) || CUSTOMISE_PAGE.test(path)
}

function isHtmlResponse(response: Response): boolean {
  return (response.headers.get('Content-Type') ?? '').toLowerCase().includes('text/html')
}

async function handleSitePath(request: Request, env: WorkerEnv, url: URL, ctx?: WorkerContext): Promise<Response> {
  const siteOrigin = resolveSiteOrigin(env, url)
  // Keep old collection links working after consolidating all models in one catalog.
  if ((request.method === 'GET' || request.method === 'HEAD') && normalizePath(url.pathname) === '/free-3d-models') {
    const target = new URL(url)
    target.pathname = '/3d-models'
    target.searchParams.delete('is_free')
    return withSecurityHeaders(new Response(null, { status: 301, headers: { Location: target.toString() } }))
  }

  const assetResponse = await env.ASSETS.fetch(request)

  const isHead = request.method === 'HEAD'
  // A missing file such as /llms.txt gets the app shell from the single-page fallback. Answer 404
  // instead, so it is not indexed as a copy of the home page. Real .html files are served as they are.
  const missingFile = isLikelyAssetPath(url.pathname) && isHtmlResponse(assetResponse) && !/\.html?$/i.test(url.pathname)
  if (
    (request.method !== 'GET' && !isHead) ||
    !assetResponse.ok ||
    !isHtmlResponse(assetResponse) ||
    (isLikelyAssetPath(url.pathname) && !missingFile)
  ) {
    return withSecurityHeaders(assetResponse)
  }

  const path = normalizePath(url.pathname)
  let seo = missingFile ? getNotFoundPageSeo('Page') : await resolvePageSeo(path, env, siteOrigin, url.searchParams)
  // Policy, help, contact and company pages: their whole text goes into the first HTML.
  if (seo && !isHead) seo = await withTextPage(seo, path, env.ASSETS, url.origin)
  // The SEO console's 301 rules and saved tags. The list is kept at the edge with the catalog data,
  // so reading it is quick. Account, cart and console pages can never be redirected, so they skip it.
  const saved = !missingFile && !seo?.redirectTo && (seo || !isPrivatePagePath(path)) ? await fetchSavedSeo(env) : undefined
  const redirectTarget = saved?.redirects[path]
  if (redirectTarget) {
    const target = new URL(redirectTarget, url)
    target.search = url.search
    const hit = reportRedirectHit(env, path)
    if (ctx) ctx.waitUntil(hit)
    // Kept briefly: a rule the team deletes or changes must stop working soon in browsers too.
    return withSecurityHeaders(new Response(null, {
      status: 301,
      headers: { Location: target.toString(), 'Cache-Control': 'public, max-age=300' },
    }))
  }
  // Saved tags are laid over the page's built-in ones. A later catalog page or a filtered view
  // keeps its own (src/lib/seoOverrides.ts).
  if (seo && seo.status === 200 && !seo.redirectTo && saved && overrideAppliesTo(url.searchParams)) {
    const values = saved.pages[path]
    seo = { ...applySeoOverride(seo, values, siteOrigin), seoOverride: { path, values: values ?? null } }
  }
  if (seo?.redirectTo) {
    // An old address: send browsers and crawlers to the current one, keeping the query.
    const target = new URL(seo.redirectTo, url)
    target.search = url.search
    return withSecurityHeaders(new Response(null, {
      status: 301,
      headers: { Location: target.toString(), 'Cache-Control': 'public, max-age=3600' },
    }))
  }
  const headers = new Headers(assetResponse.headers)
  // The banner is otherwise only found after the JavaScript has run. The Link header lets the browser
  // start on it as soon as the page's headers arrive, with the same srcset the <img> will use.
  const preload = heroPreloadLink(path)
  if (preload && (!seo || seo.status === 200)) {
    headers.append('Link', preload)
  }
  if (!seo) {
    // Account, cart, checkout and sign-in pages are for one visitor: never in search results.
    if (!isPrivatePagePath(path)) return withSecurityHeaders(new Response(assetResponse.body, { status: assetResponse.status, headers }))
    headers.set('X-Robots-Tag', 'noindex, nofollow')
    headers.delete('Content-Length')
    headers.delete('ETag')
    const body = isHead ? null : renderPrivateHead(await assetResponse.text())
    return withSecurityHeaders(new Response(body, { status: assetResponse.status, headers }))
  }
  if ((path === '/3d-models' || path.startsWith('/3d-models/') || path === '/plugins') && url.searchParams.get('search')?.trim()) {
    seo.robots = 'noindex, follow'
  }

  headers.delete('Content-Length')
  headers.delete('ETag')
  if (seo.robots) {
    headers.set('X-Robots-Tag', seo.robots)
  }
  // Link checkers and crawlers often ask with HEAD; they must see the same status as GET.
  if (isHead) {
    return withSecurityHeaders(new Response(null, { status: seo.status, headers }))
  }

  const html = renderSeoHead(await assetResponse.text(), seo, { origin: siteOrigin, path })
  return withSecurityHeaders(new Response(html, { status: seo.status, headers }))
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  ctx?: WorkerContext,
): Promise<Response> {
  const incomingUrl = new URL(request.url)
  if (incomingUrl.pathname === '/robots.txt') {
    return withSecurityHeaders(await robotsTxt(request, env, incomingUrl))
  }
  if (incomingUrl.pathname === BLOG_SITEMAP_PATH || incomingUrl.pathname === BLOG_FEED_PATH) {
    return withSecurityHeaders(await blogXml(request, env, incomingUrl))
  }
  if (!isApiPath(incomingUrl.pathname) && incomingUrl.pathname !== SITEMAP_PATH) {
    const page = await handleSitePath(request, env, incomingUrl, ctx)
    return isConsolePage(incomingUrl.pathname) ? withNoStore(page) : page
  }

  let origin: URL
  try {
    origin = backendOrigin(env.BACKEND_ORIGIN)
  } catch {
    return errorResponse(503, 'API proxy is not configured.')
  }

  const cache = isEdgeCacheable(request, incomingUrl) ? edgeCache() : undefined
  // Keyed on the address alone: these answers do not depend on who asks.
  const cacheKey = new Request(incomingUrl.toString(), { method: 'GET' })
  if (cache) {
    const stored = await cache.match(cacheKey).catch(() => undefined)
    if (stored) {
      return fromStoredCopy(stored, request)
    }
  }

  const upstreamPath = incomingUrl.pathname === SITEMAP_PATH ? UPSTREAM_SITEMAP_PATH : incomingUrl.pathname
  const upstreamUrl = new URL(`${upstreamPath}${incomingUrl.search}`, origin)
  const headers = new Headers(request.headers)
  headers.delete('host')
  // Drop anything a visitor could use to pose as someone else; the backend must only see
  // the IP and signature set below.
  for (const name of ['x-real-ip', 'x-forwarded-for', 'x-edge-secret', 'x-edge-client-ip']) {
    headers.delete(name)
  }
  if (env.EDGE_SHARED_SECRET) {
    headers.set('X-Edge-Secret', env.EDGE_SHARED_SECRET)
    const visitorIp = request.headers.get('CF-Connecting-IP')
    if (visitorIp) {
      headers.set('X-Edge-Client-IP', visitorIp)
    }
  }
  headers.set('X-Forwarded-Host', incomingUrl.host)
  headers.set('X-Forwarded-Proto', 'https')
  if (cache) {
    // A full answer is needed to fill the cache; the visitor's own tag is checked on the way out.
    headers.delete('If-None-Match')
    headers.delete('If-Modified-Since')
  }

  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    redirect: 'manual',
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body
    init.duplex = 'half'
  }

  try {
    const response = await fetch(new Request(upstreamUrl, init))
    // The backend may still have the previous frontend origin during a domain move.
    // Keep its catalog selection and paths, but publish the same origin as our canonicals.
    if (incomingUrl.pathname === SITEMAP_PATH && request.method === 'GET' && response.ok &&
      (response.headers.get('Content-Type') ?? '').toLowerCase().includes('xml')) {
      const siteOrigin = escapeHtml(resolveSiteOrigin(env, incomingUrl))
      const xml = (await response.text()).replace(
        /<loc>https?:\/\/[^/<\s]+([^<]*)<\/loc>/g,
        (_match, path: string) => `<loc>${siteOrigin}${path || '/'}</loc>`,
      )
      const sitemapHeaders = new Headers(response.headers)
      for (const header of ['Content-Length', 'Content-Encoding', 'ETag', 'Last-Modified']) {
        sitemapHeaders.delete(header)
      }
      return withSecurityHeaders(new Response(xml, { status: response.status, headers: sitemapHeaders }))
    }
    const seconds = cache ? sharedMaxAge(response) : 0
    if (cache && seconds > 0) {
      const store = cache.put(cacheKey, toStoredCopy(response.clone(), seconds)).catch(() => undefined)
      if (ctx) ctx.waitUntil(store)
      else await store
      const headers = new Headers(response.headers)
      headers.set('X-Edge-Cache', 'MISS')
      return conditionalResponse(request, response.body, headers)
    }
    return response
  } catch {
    return errorResponse(502, 'The API service is temporarily unavailable.')
  }
}

export default {
  fetch: (request: Request, env: WorkerEnv, ctx?: WorkerContext) => handleRequest(request, env, ctx),
  // Cron trigger (wrangler.jsonc): watch the backend for outages.
  scheduled: (_event: unknown, env: WorkerEnv, ctx: WorkerContext) => ctx.waitUntil(watchBackend(env)),
}
