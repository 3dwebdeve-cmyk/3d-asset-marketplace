import { MODEL_PAGE_SIZE, catalogPagePath, hasCatalogFilters, readCatalogPage } from '../src/lib/modelCatalogSeo'
import { buildCollectionPageJsonLd } from '../src/lib/seo'
import type { CategoryPublic } from '../src/types/category'
import { modelsBrowseHtml } from './modelsBrowse'
import { getNotFoundPageSeo, modelSummaries, type PageSeo } from './seo'

export { modelSummaries } from './seo'

export function catalogApiUrl(backend: URL, params: URLSearchParams, categoryId?: string): URL {
  const url = new URL('/api/v1/products/', backend)
  url.searchParams.set('ordering', '-created_at')
  url.searchParams.set('page_size', String(MODEL_PAGE_SIZE))
  url.searchParams.set('page', String(readCatalogPage(params)))
  if (categoryId) url.searchParams.set('category_id', categoryId)
  return url
}

function withoutContext(entity: Record<string, unknown>): Record<string, unknown> {
  const { '@context': _context, ...rest } = entity
  return rest
}

/** What a catalog page needs besides its models: its category, and the categories the app's
 * filter lists (the API's first page of them, as the app asks for it). */
export interface CatalogContext {
  category?: CategoryPublic
  categoriesPage?: unknown
}

function listedCategories(page: unknown): CategoryPublic[] {
  const results = (page as { results?: unknown } | null)?.results
  return Array.isArray(results) ? (results as CategoryPublic[]).filter((item) =>
    typeof item?.id === 'string' && typeof item.name === 'string' && typeof item.slug === 'string') : []
}

/** A collection page (all models or one category): drawn in the app's own markup
 * (worker/modelsBrowse.ts) with its models as crawlable cards, page links with a
 * self-referencing canonical, and CollectionPage + ItemList + BreadcrumbList data. */
export function applyCatalogSeo(seo: PageSeo, body: unknown, path: string, params: URLSearchParams, origin: string, context: CatalogContext = {}): PageSeo {
  const page = readCatalogPage(params)
  const filtered = hasCatalogFilters(params)
  const canonicalPath = filtered ? path : catalogPagePath(path, page)
  // Filtered views use the client-side facets. Do not describe a different selection in initial HTML.
  if (filtered) return { ...seo, canonicalPath, robots: 'noindex, follow' }
  const listing = body as { results?: unknown[]; next?: unknown; count?: number } | null
  if (!listing || !Array.isArray(listing.results)) return { ...seo, canonicalPath }
  if (page > 1 && listing.results.length === 0) return getNotFoundPageSeo('Page')
  const models = modelSummaries(body)
  const previous = page > 1 ? catalogPagePath(path, page - 1) : undefined
  const next = listing.next ? catalogPagePath(path, page + 1) : undefined
  // Page one with no next page holds every model: the app's whole catalog, so it starts from it.
  const complete = page === 1 && !listing.next
  const total = typeof listing.count === 'number' ? listing.count : (page - 1) * MODEL_PAGE_SIZE + listing.results.length
  const categoriesPage = listedCategories(context.categoriesPage).length ? context.categoriesPage : undefined
  const graph = seo.structuredData?.['@graph'] as object[] | undefined
  const name = seo.heading ?? seo.title.split(' | ')[0]
  return {
    ...seo, canonicalPath, models,
    title: page > 1 ? `${name} - Page ${page} | AssetHive3D` : seo.title,
    robots: !listing.results.length ? 'noindex, follow' : seo.robots,
    serverRendered: true,
    pagination: { current: page, previous, next },
    appPage: {
      html: modelsBrowseHtml({
        category: context.category, categories: listedCategories(categoriesPage), products: models,
        total, page, complete, pagination: { previous, next },
      }),
      styles: 'models',
    },
    // The same answers the app asks for (src/lib/initialData.ts), so it shows these cards at once.
    initialData: {
      categories: categoriesPage,
      catalog: complete ? { categoryId: context.category?.id ?? '', products: body } : undefined,
    },
    structuredData: {
      '@graph': [
        withoutContext(buildCollectionPageJsonLd(name, seo.intro ?? seo.description, canonicalPath, origin)),
        ...(graph ?? (seo.structuredData ? [seo.structuredData] : [])),
        ...(models.length ? [{
          '@type': 'ItemList', name,
          itemListElement: models.map((model, index) => ({
            '@type': 'ListItem', position: (page - 1) * MODEL_PAGE_SIZE + index + 1,
            name: model.name, url: `${origin}/products/${encodeURIComponent(model.slug)}`,
          })),
        }] : []),
      ],
    },
  }
}
