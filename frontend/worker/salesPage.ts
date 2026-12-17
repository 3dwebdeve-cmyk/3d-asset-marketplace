/**
 * /sales as the Worker sends it: its own title and address, then either every running sale with
 * its models, or, with no sale running, the page's empty state (rendered at build time and put in
 * by worker/textPages.ts) kept out of search.
 */
import type { RunningSale } from '../src/api/publicSalesApi'
import { SALES_SEO } from '../src/lib/seoPages'
import { escapeHtml } from './html'
import { modelCardsHtml } from './productPage'
import { modelSummaries, type PageSeo } from './seo'

export const SALES_PATH = '/sales'

/** The first page of each sale's models, as SalesPage.tsx asks for them. */
const SALE_MODELS = 24
const MAX_SALES = 5
const SALE_ID = /^[A-Za-z0-9-]{1,64}$/

/** A catalog answer, or undefined when the backend could not give one. */
export type FetchJson = (url: URL) => Promise<unknown>

function isSale(value: unknown): value is RunningSale {
  const sale = value as Partial<RunningSale> | null
  return typeof sale?.id === 'string' && SALE_ID.test(sale.id) && typeof sale.name === 'string' &&
    typeof sale.percent === 'number' && typeof sale.ends_at === 'string' && !Number.isNaN(Date.parse(sale.ends_at))
}

function endsText(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function saleHtml(sale: RunningSale, models: unknown, origin: string): string {
  const id = `sale-${sale.id}`
  return `<section class="sales-page__sale" aria-labelledby="${escapeHtml(id)}">` +
    `<h2 id="${escapeHtml(id)}">${escapeHtml(sale.name)}</h2>` +
    `<p><strong>${escapeHtml(String(sale.percent))}% off</strong>. Ends <time datetime="${escapeHtml(sale.ends_at)}">${escapeHtml(endsText(sale.ends_at))}</time></p>` +
    `${modelCardsHtml(modelSummaries(models), origin, `Models in ${sale.name}`, 3)}</section>`
}

export async function resolveSalesSeo(backend: URL | undefined, origin: string, fetchJson: FetchJson): Promise<PageSeo> {
  const intro = 'Sale prices are shown on each model and charged at checkout while the sale runs.'
  const seo: PageSeo = {
    title: SALES_SEO.title,
    description: SALES_SEO.description,
    ogType: 'website',
    status: 200,
    canonicalPath: SALES_PATH,
    heading: 'Models on sale',
    intro,
  }
  if (!backend) return seo
  const results = ((await fetchJson(new URL('/api/v1/sales/', backend))) as { results?: unknown } | undefined)?.results
  // The backend did not answer: the heading and intro only, still indexable.
  if (!Array.isArray(results)) return seo
  const sales = results.filter(isSale).slice(0, MAX_SALES)
  if (!sales.length) return { ...seo, robots: 'noindex, follow', catalogEmpty: true }
  const lists = await Promise.all(sales.map((sale) =>
    fetchJson(new URL(`/api/v1/sales/${sale.id}/models/?page=1&page_size=${SALE_MODELS}`, backend))))
  return {
    ...seo,
    content: `<p>${escapeHtml(intro)}</p>${sales.map((sale, index) => saleHtml(sale, lists[index], origin)).join('')}`,
    serverRendered: true,
  }
}
