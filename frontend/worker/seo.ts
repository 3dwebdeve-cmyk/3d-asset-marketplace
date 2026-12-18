import {
  buildBreadcrumbJsonLd,
  buildPluginMetaDescription,
  buildPluginPageTitle,
  buildPluginJsonLd,
  buildProductMetaDescription,
  buildProductPageTitle,
  buildProductJsonLd,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  DEFAULT_SOCIAL_IMAGE,
  DEFAULT_SOCIAL_IMAGE_ALT,
  SITE_NAME,
} from '../src/lib/seo'
import { BLOG_SITEMAP_PATH } from '../src/lib/blog'
import { STATIC_PAGE_SEO } from '../src/lib/seoPages'
import { productBreadcrumbs, productPath, productPriceSummary, shareImageAlt, type BreadcrumbLink } from '../src/lib/productPage'
import { productFormats } from '../src/lib/productSpecifications'
import { SESSION_HINT_SCRIPT } from '../src/lib/sessionHint'
import type { PublicPlugin, PublicPluginDetail } from '../src/types/plugin'
import type { PaginatedPublicProducts, PublicProduct, PublicProductDetail } from '../src/types/product'
import { escapeHtml, scriptJson } from './html'
import { productDetailHtml } from './productDetail'
import { modelCardsHtml, publicImageUrl } from './productPage'
import { homeHeroHtml } from './homeHero'
import { homeModelsRailHtml, homeOffersHtml, homePluginsRailHtml } from './homeRails'
import { homeCategoriesHtml, homeServicesHtml, type HomeCategory } from './homeSections'
import { siteBenefitsHtml, siteFooterHtml, siteHeaderHtml } from './siteChrome'

export { escapeHtml } from './html'
import { NOINDEX_CATEGORY_SLUGS } from '../src/lib/categorySeo'
import { buildCustomProjectsJsonLd } from '../src/lib/customProjectSeo'
import { buildAboutPageGraph, buildFaqPageGraph, buildPluginsPageGraph } from '../src/lib/sitePagesSeo'
import { HOME_HEADING } from '../src/lib/homeContent'
import type { TextPageStyles } from '../src/lib/textPages'
import { SEO_OVERRIDE_SCRIPT_ID, type SeoOverrideValues } from '../src/lib/seoOverrides'
/** Head content for one HTML response. Mirrors what useDocumentSeo sets in the browser. */
export type ModelSummary = PublicProduct

/** Which page's stylesheets the Worker links (scripts/pageStyles.ts): the home page, the model
 * page, the 3D models listing or one of the text pages (src/lib/textPages.ts). */
export type PageStyles = 'home' | 'product' | 'models' | 'blog' | 'blog-post' | TextPageStyles

export interface PageSeo {
  heading?: string
  /** Visible trail above the heading; the same list goes into the page's BreadcrumbList. */
  breadcrumbs?: BreadcrumbLink[]
  /** Visible paragraph under the heading. Defaults to the meta description. */
  intro?: string
  /** Ready-made, escaped HTML for everything under the heading. */
  content?: string
  /**
   * Ready-made, escaped HTML for the whole page under the site header, drawn with the app's own
   * markup (the model page, worker/productDetail.ts; the 3D models listing, worker/modelsBrowse.ts):
   * it takes the place of the heading and content.
   */
  appPage?: { html: string; styles: PageStyles; titleId?: string }
  /** Extra escaped HTML after the models, such as the category list. */
  extraContent?: string
  /** Public catalog JSON the app starts from (src/lib/initialData.ts). */
  initialData?: unknown
  /** The tags the SEO console saved for this page (null: none), already applied above. The app
   * reads them from the HTML (src/lib/seoOverrideStore.ts), so it shows the same head. */
  seoOverride?: { path: string; values: SeoOverrideValues | null }
  /** The Worker rendered this page's real content: the startup animation is left out, so the
   * content shows at once (src/main.tsx keeps it on screen until the app is ready). */
  serverRendered?: boolean
  /** The page's list (plugins, running sales) is definitely empty: its "nothing here yet" page,
   * rendered at build time, goes into the first HTML (worker/textPages.ts). */
  catalogEmpty?: boolean
  /** The home page's "Trending Categories", in the app's order (homeTrendingCategories). */
  homeCategories?: HomeCategory[]
  /** The home page's "Explore Plugins" rail: the newest plugins, as the app asks for them. */
  homePlugins?: PublicPlugin[]
  modelsHeading?: string
  pagination?: { current: number; previous?: string; next?: string }
  title: string
  description: string
  keywords?: string[]
  ogType: 'website' | 'product' | 'article'
  /** For og:type article (a blog post): its ISO dates and category, as article:* tags. */
  article?: { published: string; modified: string; section: string }
  /** Absolute social image URL. Defaults to the site banner. */
  image?: string
  imageAlt?: string
  /** For og:type product: the headline price ("1.00") and its currency. */
  productPrice?: string
  productCurrency?: string
  ogTitle?: string
  ogDescription?: string
  canonicalPath?: string
  robots?: string
  structuredData?: Record<string, unknown>
  models?: ModelSummary[]
  /** With status 301: the page's current address (an old product slug, for example). */
  redirectTo?: string
  status: number
}

/** Catalog slugs as the backend issues them. Anything else is not looked up. */
export const SLUG_PATTERN = /^[A-Za-z0-9_-]{1,200}$/

// Tags the browser-side hook also manages. They are removed from the shell and rendered again.
const HEAD_TAGS_TO_REPLACE: readonly RegExp[] = [
  /<title>[\s\S]*?<\/title>\s*/gi,
  /<meta\s+(?:name|property)="(?:title|description|keywords|robots|og:[a-z_:]+|twitter:[a-z_:]+|product:[a-z_:]+|article:[a-z_:]+)"[^>]*>\s*/gi,
  /<link\s+rel="canonical"[^>]*>\s*/gi,
  /<script\s+type="application\/ld\+json"\s+id="seo-structured-data"[\s\S]*?<\/script>\s*/gi,
]

/** Strips trailing slashes so `/plugins/x/` and `/plugins/x` resolve to one page. */
export function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '')
  return trimmed === '' ? '/' : trimmed
}

/** Requests for files (`/assets/app.js`, `/favicon.svg`) never get page head tags. */
export function isLikelyAssetPath(pathname: string): boolean {
  const lastSegment = pathname.split('/').pop() ?? ''
  return lastSegment.includes('.')
}

export function getStaticPageSeo(path: string, origin = ''): PageSeo | undefined {
  if (!Object.hasOwn(STATIC_PAGE_SEO, path)) {
    return undefined
  }

  const page = STATIC_PAGE_SEO[path]
  return {
    title: page.title,
    description: page.description,
    keywords: page.keywords,
    image: page.image && origin ? new URL(page.image, `${origin}/`).toString() : page.image,
    imageAlt: page.imageAlt,
    ogTitle: page.ogTitle,
    ogDescription: page.ogDescription,
    ogType: 'website',
    status: 200,
    structuredData: path === '/' ? {
      '@graph': [buildOrganizationJsonLd(origin), buildWebSiteJsonLd(origin)],
    } : path === '/custom-projects' ? buildCustomProjectsJsonLd(origin)
      : path === '/about' ? buildAboutPageGraph(origin)
      // The questions come with the page's content (worker/textPages.ts); this is its fallback.
      : path === '/faq' ? buildFaqPageGraph([], origin)
      : path === '/plugins' ? buildPluginsPageGraph([], origin) : undefined,
  }
}

function absoluteUrl(value: string, siteOrigin: string): string | undefined {
  if (!value) {
    return undefined
  }

  try {
    return new URL(value, `${siteOrigin}/`).toString()
  } catch {
    return undefined
  }
}

/** Similar models as the product page lists them: its category's newest, without itself. */
export function relatedModels(product: Pick<PublicProductDetail, 'id'>, listing: unknown, limit = 12): PublicProduct[] {
  return modelSummaries(listing).filter((item) => item.id !== product.id).slice(0, limit)
}

export function getProductPageSeo(
  product: PublicProductDetail,
  siteOrigin: string,
  relatedListing?: PaginatedPublicProducts | null,
): PageSeo {
  const image = publicImageUrl(product.thumbnail || product.images?.[0]?.image_url || '', siteOrigin)
  const formats = productFormats(product)
  const prices = productPriceSummary(product)
  const path = productPath(product.slug)
  const breadcrumbs = productBreadcrumbs(product)
  const related = relatedModels(product, relatedListing)
  return {
    heading: product.name,
    breadcrumbs,
    title: buildProductPageTitle(product.name, product.category.name, formats),
    description: buildProductMetaDescription({
      ...product,
      formats,
      isFree: prices.isFree,
      price: prices.current,
      isFrom: prices.isFrom,
    }),
    keywords: [product.name, product.category.name, '3D model', 'download 3D model'],
    ogType: 'product',
    image,
    imageAlt: shareImageAlt(product.name, product.images),
    productPrice: prices.isFree ? '0.00' : Number(prices.current).toFixed(2),
    productCurrency: product.currency,
    canonicalPath: path,
    robots: NOINDEX_CATEGORY_SLUGS.has(product.category.slug) ? 'noindex, follow' : undefined,
    structuredData: {
      '@graph': [
        buildProductJsonLd(product, path, siteOrigin),
        buildBreadcrumbJsonLd(breadcrumbs, siteOrigin),
      ].map(({ '@context': _context, ...entity }) => entity),
    },
    appPage: { html: productDetailHtml(product, related), styles: 'product' },
    initialData: { product, ...(relatedListing ? { related: relatedListing } : {}) },
    serverRendered: true,
    status: 200,
  }
}

/** The public list answer's models, keeping only items with a usable name and slug. */
export function modelSummaries(body: unknown): PublicProduct[] {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { results?: unknown }).results)) return []
  return (body as { results: unknown[] }).results.filter((item): item is PublicProduct => {
    if (!item || typeof item !== 'object') return false
    const model = item as PublicProduct
    return typeof model.name === 'string' && typeof model.slug === 'string' && SLUG_PATTERN.test(model.slug)
  })
}

export function getPluginPageSeo(plugin: PublicPluginDetail, siteOrigin: string): PageSeo {
  const image = absoluteUrl(plugin.thumbnail, siteOrigin)
  return {
    heading: plugin.name,
    title: buildPluginPageTitle(plugin.name),
    description: buildPluginMetaDescription(plugin.name, plugin.short_description),
    keywords: [plugin.name, plugin.category.name, '3D plugin', 'download plugin'],
    ogType: 'product',
    image,
    imageAlt: shareImageAlt(plugin.name, plugin.images),
    canonicalPath: plugin.slug ? `/plugins/${plugin.slug}` : undefined,
    structuredData: buildPluginJsonLd({ ...plugin, thumbnail: image ?? '' }, siteOrigin),
    status: 200,
  }
}

/** Unknown or unpublished catalog items answer 404 so search engines drop them. */
export function getNotFoundPageSeo(kind: 'Product' | 'Plugin' | 'Page'): PageSeo {
  return {
    title: `${kind} not found | ${SITE_NAME}`,
    description: `The requested ${kind.toLowerCase()} could not be found.`,
    ogType: 'website',
    status: 404,
    robots: 'noindex, nofollow',
  }
}

/** A page heading names the page, not the site: "Contact Us | AssetHive3D" becomes "Contact Us". */
export function pageHeadingFromTitle(title: string): string {
  const suffix = ` | ${SITE_NAME}`
  return title.endsWith(suffix) ? title.slice(0, -suffix.length) : title
}

function metaTag(attribute: 'name' | 'property', key: string, content: string): string {
  return `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`
}

// The static loading skeleton in index.html. Pages the Worker renders in full drop it, so their
// content is on screen from the first paint. (It holds no nested section.)
const STATIC_PRELOADER = /<section\b[^>]*\bclass="site-preloader\b[^"]*"[^>]*>[\s\S]*?<\/section>\s*/i

function breadcrumbsHtml(items: readonly BreadcrumbLink[]): string {
  const last = items.length - 1
  return `<nav class="site-page-summary__breadcrumbs" aria-label="Breadcrumb"><ol>${items.map((item, index) =>
    index === last
      ? `<li><a href="${escapeHtml(item.path)}" aria-current="page">${escapeHtml(item.name)}</a></li>`
      : `<li><a href="${escapeHtml(item.path)}">${escapeHtml(item.name)}</a></li>`).join('')}</ol></nav>`
}

/** A useful first response for every visitor, including clients without JavaScript.
 * React replaces this summary when the application loads; no bot-specific content is served.
 * It carries the site's own header and footer (siteChrome.ts), so it looks like the site while
 * the app loads underneath; their links are the marketplace pages a crawler should follow.
 */
function renderPageSummary(html: string, seo: PageSeo, path: string, origin: string): string {
  // The home page shows its models in the app's own rail (homeRails.ts) instead of this list.
  const models = seo.models?.length && path !== '/' ? modelCardsHtml(seo.models, origin, seo.modelsHeading ?? '3D models') : ''
  const pagination = seo.pagination ? `<nav aria-label="Catalog pagination">${seo.pagination.previous ? `<a href="${escapeHtml(seo.pagination.previous)}">Previous page</a>` : ''}${seo.pagination.next ? `<a href="${escapeHtml(seo.pagination.next)}">Next page</a>` : ''}</nav>` : ''
  const heading = path === '/' ? HOME_HEADING : seo.heading ?? pageHeadingFromTitle(seo.title)
  const crumbs = seo.breadcrumbs?.length ? breadcrumbsHtml(seo.breadcrumbs) : ''
  const body = seo.content ?? `<p>${escapeHtml(seo.intro ?? seo.description)}</p>`
  const marker = seo.serverRendered ? ' data-ssr=""' : ''
  // The home page opens with the app's hero (homeHero.ts), which holds the page's h1.
  const home = path === '/'
  const title = home ? '' : `<h1 id="page-summary-title">${escapeHtml(heading)}</h1>`
  // The home page opens with the app's own top sections, in the app's page wrapper, so the home
  // page's stylesheets (linked below) draw them exactly as the app does.
  const homeTop = home
    ? `<div class="products-browse-page products-browse-page--hub">${homeHeroHtml()}${homeServicesHtml(seo.homePlugins?.length === 0)}${homeCategoriesHtml(seo.homeCategories ?? [])}` +
      `${homeModelsRailHtml(seo.models ?? [])}${homePluginsRailHtml(seo.homePlugins ?? [])}${homeOffersHtml()}</div>`
    : ''
  // The app's own page sits in .app-shell, at least a screen tall; so does this copy
  // (preloader.css), or a short page's footer would start higher and move at the handover.
  const main = seo.appPage
    ? `<div class="site-page-summary__app">${seo.appPage.html}</div>`
    : `<div class="site-page-summary__content">${crumbs}${title}${body}${models}${pagination}${seo.extraContent ?? ''}</div>`
  const content = `<main id="page-summary" class="site-page-summary${home ? ' site-page-summary--home' : ''}" aria-labelledby="${escapeHtml(seo.appPage?.titleId ?? 'page-summary-title')}"${marker}>` +
    siteHeaderHtml(path) + homeTop + main +
    `${siteBenefitsHtml()}${siteFooterHtml()}</main>`
  let page = html
  // Marks <html> as signed in before the header is drawn (src/lib/sessionHint.ts). It goes first
  // in the head, before any stylesheet: a script after one makes the browser stop reading the
  // page until every stylesheet has arrived, which held back the content on slow phones.
  page = page.replace(/<meta charset="[^"]*"\s*\/?>/i, (tag) => `${tag}\n  <script>${SESSION_HINT_SCRIPT}</script>`)
  // index.html lists the stylesheets of the pages the Worker draws in the app's own markup
  // (scripts/pageStyles.ts); each page links its own and drops the rest.
  const styles: PageStyles | undefined = home ? 'home' : seo.appPage?.styles
  page = page.replace(/<meta name="([a-z-]+)-styles" content="([^"]*)"\s*\/?>/g, (_tag, name: string, files: string) => name === styles
    ? files.split(' ').filter(Boolean).map((file) => `<link rel="stylesheet" crossorigin href="${escapeHtml(file)}">`).join('')
    : '')
  if (seo.serverRendered) {
    page = page.replace(STATIC_PRELOADER, '')
  }
  if (seo.seoOverride) {
    page = page.replace(/<\/body>/i, () => `<script id="${SEO_OVERRIDE_SCRIPT_ID}" type="application/json">${scriptJson(seo.seoOverride)}</script>\n</body>`)
  }
  if (seo.initialData !== undefined) {
    // Outside #root, so it is still there when a lazily loaded page reads it.
    page = page.replace(/<\/body>/i, () => `<script id="initial-data" type="application/json">${scriptJson(seo.initialData)}</script>\n</body>`)
  }
  // The static shell also contains the preloader. Replace only our summary slot,
  // so page content never depends on #root being otherwise empty.
  const summarySlot = /<main\b[^>]*\bid=["']page-summary["'][^>]*>[\s\S]*?<\/main>/i
  if (summarySlot.test(page)) {
    return page.replace(summarySlot, () => content)
  }
  // Older/empty shells still work, while unrelated rendered app content is preserved.
  return page.replace(/(<div\s+id=["']root["']\s*>)\s*(<\/div>)/i, (_match, open: string, close: string) => `${open}${content}${close}`)
}

/**
 * Replaces the SEO head tags in the app shell with ones for this page. Returns the
 * shell unchanged when it has no </head>, so an unexpected response is never corrupted.
 */
export function renderSeoHead(
  html: string,
  seo: PageSeo,
  page: { origin: string; path: string },
): string {
  let shell = html
  for (const pattern of HEAD_TAGS_TO_REPLACE) {
    shell = shell.replace(pattern, '')
  }

  const headEnd = shell.search(/<\/head>/i)
  if (headEnd === -1) {
    return html
  }

  const canonical = new URL(seo.canonicalPath ?? page.path, `${page.origin}/`).toString()
  const image = new URL(seo.image ?? DEFAULT_SOCIAL_IMAGE, `${page.origin}/`).toString()
  const tags = [
    `<title>${escapeHtml(seo.title)}</title>`,
    metaTag('name', 'title', seo.title),
    metaTag('name', 'description', seo.description),
    ...(seo.robots ? [metaTag('name', 'robots', seo.robots)] : []),
    ...(seo.keywords?.length ? [metaTag('name', 'keywords', seo.keywords.join(', '))] : []),
    metaTag('property', 'og:site_name', SITE_NAME),
    metaTag('property', 'og:type', seo.ogType),
    metaTag('property', 'og:title', seo.ogTitle ?? seo.title),
    metaTag('property', 'og:description', seo.ogDescription ?? seo.description),
    metaTag('property', 'og:url', canonical),
    metaTag('property', 'og:locale', 'en_US'),
    metaTag('property', 'og:image', image),
    metaTag('property', 'og:image:alt', seo.image ? seo.imageAlt ?? seo.title : DEFAULT_SOCIAL_IMAGE_ALT),
    ...(!seo.image ? [metaTag('property', 'og:image:width', '1200'), metaTag('property', 'og:image:height', '630')] : []),
    ...(seo.productPrice && seo.productCurrency
      ? [metaTag('property', 'product:price:amount', seo.productPrice), metaTag('property', 'product:price:currency', seo.productCurrency)]
      : []),
    ...(seo.article ? [
      metaTag('property', 'article:published_time', seo.article.published),
      metaTag('property', 'article:modified_time', seo.article.modified),
      ...(seo.article.section ? [metaTag('property', 'article:section', seo.article.section)] : []),
    ] : []),
    metaTag('name', 'twitter:card', 'summary_large_image'),
    metaTag('name', 'twitter:title', seo.title),
    metaTag('name', 'twitter:description', seo.description),
    metaTag('name', 'twitter:image', image),
    metaTag('name', 'twitter:image:alt', seo.image ? seo.imageAlt ?? seo.title : DEFAULT_SOCIAL_IMAGE_ALT),
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
  ]

  if (seo.structuredData) {
    // A @graph wraps several entities; a url beside it belongs to none of them, so it is left out.
    const json = scriptJson({
      '@context': 'https://schema.org',
      ...('@graph' in seo.structuredData ? {} : { url: canonical }),
      ...seo.structuredData,
    })
    tags.push(
      `<script type="application/ld+json" id="seo-structured-data" data-seo-ssr>${json}</script>`,
    )
  }

  const indented = tags.map((tag) => `    ${tag}`).join('\n')
  return renderPageSummary(`${shell.slice(0, headEnd)}${indented}\n  ${shell.slice(headEnd)}`, seo, page.path, page.origin)
}

/** The app shell for a page meant for one visitor (login, cart, dashboard): marked noindex in
 * the HTML too, and without the shell's canonical link, which names the home page. */
export function renderPrivateHead(html: string): string {
  return html
    .replace(/<link rel="canonical"[^>]*>\s*/gi, '')
    .replace(/<meta name="robots"[^>]*>\s*/gi, '')
    .replace(/<\/head>/i, '  <meta name="robots" content="noindex, nofollow" />\n  </head>')
}

/** Adds the absolute sitemap location to robots.txt, which must use a full URL. */
export function appendSitemapLine(robots: string, origin: string): string {
  const base = robots.trimEnd()
  if (/^sitemap:/im.test(base)) {
    return `${base}\n`
  }
  // The blog's own sitemap is built here from src/lib/blog.ts (worker/blogPages.ts); the
  // catalog's comes from the backend.
  return `${base}\n\nSitemap: ${new URL(BLOG_SITEMAP_PATH, `${origin}/`).toString()}\n` +
    `Sitemap: ${new URL('/sitemap.xml', `${origin}/`).toString()}\n`
}
