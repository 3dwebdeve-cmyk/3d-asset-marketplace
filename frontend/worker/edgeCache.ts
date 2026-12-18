/** Short edge caching of public catalog API answers (Cloudflare's cache, keyed by address). */

// Public catalog reads (lists and detail pages of categories, products and plugins) and the SEO
// console's saved page tags (page-seo) and the blog (blog/, blog/posts/<slug>/). Their answers are
// the same for every visitor; the backend still decides by sending `public, s-maxage=N`.
const EDGE_CACHEABLE_API = /^\/api\/v1\/(?:(?:categories|products|plugins|plugin-categories|page-seo)\/(?:[a-z0-9_-]+\/)?|blog\/(?:posts\/[a-z0-9-]+\/)?)$/i
const EDGE_CACHE_MAX_SECONDS = 300
const BROWSER_CACHE_HEADER = 'X-Browser-Cache-Control'
// Everything stored here carries this tag. When the catalog changes, the backend asks Cloudflare to
// drop every copy with it (backend/config/edge_cache.py, CATALOG_CACHE_TAG): keep the two the same.
export const CATALOG_CACHE_TAG = 'catalog'
// Never stored: they belong to one visitor or one cross-site caller.
const UNSHAREABLE_HEADERS = [
  'Set-Cookie',
  'Vary',
  'Access-Control-Allow-Origin',
  'Access-Control-Allow-Credentials',
  'Access-Control-Expose-Headers',
]

export function edgeCache(): Cache | undefined {
  return typeof caches === 'undefined' ? undefined : (caches as unknown as { default: Cache }).default
}

export function isEdgeCacheable(request: Request, url: URL): boolean {
  return (
    request.method === 'GET' &&
    EDGE_CACHEABLE_API.test(url.pathname) &&
    !request.headers.has('Authorization')
  )
}

/** Seconds a shared cache may keep the answer, from the backend's own header; 0 = do not keep. */
export function sharedMaxAge(response: Response): number {
  if (response.status !== 200 || response.headers.has('Set-Cookie')) return 0
  if (!(response.headers.get('Content-Type') ?? '').toLowerCase().includes('application/json')) return 0
  const cacheControl = (response.headers.get('Cache-Control') ?? '').toLowerCase()
  if (!/(^|[\s,])public([\s,]|$)/.test(cacheControl) || /no-store|private/.test(cacheControl)) return 0
  const match = /s-maxage=(\d+)/.exec(cacheControl)
  return match ? Math.min(Number(match[1]), EDGE_CACHE_MAX_SECONDS) : 0
}

function etagMatches(ifNoneMatch: string | null, etag: string | null): boolean {
  if (!ifNoneMatch || !etag) return false
  const strip = (tag: string) => tag.trim().replace(/^W\//, '')
  return ifNoneMatch.split(',').some((tag) => tag.trim() === '*' || strip(tag) === strip(etag))
}

/** 304 when the visitor already has this version, otherwise the answer with the given headers. */
export function conditionalResponse(request: Request, body: BodyInit | null, headers: Headers): Response {
  if (etagMatches(request.headers.get('If-None-Match'), headers.get('ETag'))) {
    for (const name of ['Content-Length', 'Content-Type', 'Content-Encoding']) headers.delete(name)
    return new Response(null, { status: 304, headers })
  }
  return new Response(body, { status: 200, headers })
}

/** The stored copy keeps the backend's browser header aside; the cache itself uses s-maxage. */
export function toStoredCopy(response: Response, seconds: number): Response {
  const headers = new Headers(response.headers)
  for (const name of UNSHAREABLE_HEADERS) headers.delete(name)
  headers.set(BROWSER_CACHE_HEADER, response.headers.get('Cache-Control') ?? '')
  headers.set('Cache-Control', `public, max-age=${seconds}`)
  headers.set('Cache-Tag', CATALOG_CACHE_TAG)
  return new Response(response.body, { status: response.status, headers })
}

/** Where the Worker keeps a catalog answer it reads for a server-rendered page. A made-up address on
 * the shop's own host, so a purge by tag reaches it; none without a configured site address. */
export function catalogDataKey(backendUrl: URL, siteUrl: string | undefined): Request | undefined {
  try {
    if (!siteUrl) return undefined
    const site = new URL(siteUrl)
    return new Request(`${site.origin}/__catalog-data${backendUrl.pathname}${backendUrl.search}`, { method: 'GET' })
  } catch {
    return undefined
  }
}

/** The stored copy of such an answer: the JSON text, kept for `seconds` and tagged for purging. */
export function toCatalogDataCopy(json: string, seconds: number): Response {
  return new Response(json, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=${seconds}`,
      'Cache-Tag': CATALOG_CACHE_TAG,
    },
  })
}

export function fromStoredCopy(stored: Response, request: Request): Response {
  const headers = new Headers(stored.headers)
  headers.set('Cache-Control', headers.get(BROWSER_CACHE_HEADER) || 'no-cache')
  headers.delete(BROWSER_CACHE_HEADER)
  headers.set('X-Edge-Cache', 'HIT')
  return conditionalResponse(request, stored.body, headers)
}
