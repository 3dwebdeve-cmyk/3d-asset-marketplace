import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { HOME_HEADING } from '../src/lib/homeContent'
import type { PublicProductDetail } from '../src/types/product'
import worker, { type WorkerEnv } from './index'
import { getProductPageSeo, getStaticPageSeo, renderSeoHead } from './seo'

// Use the actual app shell: an empty-root fixture missed the preloader regression.
const shell = readFileSync(join(process.cwd(), 'index.html'), 'utf8')
const origin = 'https://assethive3d.com'
const product = {
  id: 'product-1', name: 'Studio Desk Lamp', slug: 'studio-desk-lamp',
  short_description: 'A detailed lamp for interior visualization.', description: '',
  thumbnail: '/images/lamp.webp', images: [], price: '19.00', discount_price: null,
  currency: 'USD', average_rating: '0', review_count: 0,
  category: { id: 'lighting-1', name: 'Lighting', slug: 'lighting' },
} as unknown as PublicProductDetail

function parse(html: string) {
  return new DOMParser().parseFromString(html, 'text/html')
}

function env(): WorkerEnv {
  return {
    BACKEND_ORIGIN: 'https://api.example.test',
    ASSETS: {
      fetch: vi.fn(async () => new Response(shell, { headers: { 'Content-Type': 'text/html' } })),
    },
  }
}

/** preloader: whether the page keeps the startup animation. Pages the Worker renders in full
 * (products, collections, the homepage with models) leave it out, so their content shows at once. */
function expectReadableSummary(doc: Document, { preloader = true } = {}) {
  const summary = doc.querySelector('main#page-summary')
  expect(summary).not.toBeNull()
  expect(doc.querySelectorAll('main#page-summary')).toHaveLength(1)
  expect(summary!.closest('[hidden], [aria-hidden="true"], [inert]')).toBeNull()
  expect(summary!.querySelector('p')?.textContent?.trim()).toBeTruthy()
  expect(summary!.querySelector('a[href="/3d-models"]')).not.toBeNull()
  expect(summary!.querySelector('a[href="/categories"]')).not.toBeNull()
  expect(summary!.querySelector('a[href="/plugins"]')).not.toBeNull()
  expect(doc.querySelectorAll('.site-preloader')).toHaveLength(preloader ? 1 : 0)
  expect(summary!.querySelector('.site-preloader')).toBeNull()
  expect(summary!.hasAttribute('data-ssr')).toBe(!preloader)
  return summary!
}

afterEach(() => vi.unstubAllGlobals())

describe('page content in the real preloader shell', () => {
  it('exposes both free and paid model links in the unified catalog before JavaScript loads', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ results: [
      { name: 'Free Chair', slug: 'free-chair', price: '0.00' },
      { name: 'Paid Chair', slug: 'paid-chair', price: '12.00' },
    ] })))
    const response = await worker.fetch(new Request(`${origin}/3d-models`), env())
    const doc = parse(await response.text())
    expect(response.status).toBe(200)
    expect(doc.querySelector('a[href="/products/free-chair"]')?.textContent).toBe('Free Chair')
    expect(doc.querySelector('a[href="/products/paid-chair"]')?.textContent).toBe('Paid Chair')
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${origin}/3d-models`)
  })

  it('keeps an empty model catalog out of search results', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ results: [] })))
    const response = await worker.fetch(new Request(`${origin}/3d-models`), env())
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, follow')
  })

  it('includes a useful static fallback and releases visitors without JavaScript from the loader', () => {
    const doc = parse(shell)
    const summary = expectReadableSummary(doc)
    expect(summary.querySelector('h1')?.textContent).toBe(HOME_HEADING)
    const noScriptStyles = Array.from(doc.querySelectorAll('noscript style'), style => style.textContent).join('\n')
    expect(noScriptStyles).toMatch(/\.site-preloader\s*\{[^}]*display:\s*none/)
  })

  it.each(['/', '/about'])('serves readable %s page content and the preloader in the Worker response', async path => {
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    const response = await worker.fetch(new Request(`${origin}${path}`), env())
    const summary = expectReadableSummary(parse(await response.text()))
    const seo = getStaticPageSeo(path)!
    expect(response.status).toBe(200)
    // A heading names the page, not the site: no "| AssetHive3D" from the title.
    expect(summary.querySelector('h1')?.textContent).toBe(path === '/' ? HOME_HEADING : 'About the Studio')
    expect(seo.title).toBe(path === '/' ? seo.title : 'About the Studio | AssetHive3D')
    expect(summary.querySelector('p')?.textContent).toBe(seo.description)
    // The homepage asks for the newest models and the categories.
    expect(upstream).toHaveBeenCalledTimes(path === '/' ? 2 : 0)
    // The home page opens with the app's hero, which holds its only h1.
    expect(summary.querySelectorAll('h1')).toHaveLength(1)
    expect(summary.classList.contains('site-page-summary--home')).toBe(path === '/')
    expect(summary.querySelector('.home-marketplace-hero h1')?.id).toBe(path === '/' ? 'page-summary-title' : undefined)
  })

  it('links the home hero to the catalog, so it works before the app loads', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const response = await worker.fetch(new Request(`${origin}/`), env())
    const hero = parse(await response.text()).querySelector('.home-marketplace-hero')!
    const form = hero.querySelector('form')!
    expect(form.getAttribute('action')).toBe('/3d-models')
    expect(form.querySelector('input[name="search"]')).not.toBeNull()
    expect(Array.from(hero.querySelectorAll('a'), (a) => a.getAttribute('href'))).toEqual([
      '/3d-models', '/3d-models?search=Furniture', '/3d-models?search=Interior', '/3d-models?search=Lighting',
      '/3d-models?search=Plants', '/3d-models?ordering=-created_at', '/3d-models?ordering=-total_downloads',
      '/3d-models?ordering=-review_count',
    ])
  })

  it('replaces the fallback with the public product content before any client script runs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(product)))
    const response = await worker.fetch(new Request(`${origin}/products/${product.slug}`), env())
    const summary = expectReadableSummary(parse(await response.text()), { preloader: false })
    expect(response.status).toBe(200)
    // Same heading the product page renders: the name alone.
    expect(summary.querySelector('h1')?.textContent).toBe(product.name)
    expect(summary.querySelector('.site-page-summary__description')?.textContent).toBe(product.short_description)
    expect(summary.textContent).not.toContain(HOME_HEADING)
  })

  it('returns a crawlable error summary with the existing 404 and noindex semantics', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })))
    const response = await worker.fetch(new Request(`${origin}/products/missing`), env())
    const doc = parse(await response.text())
    const summary = expectReadableSummary(doc)
    expect(response.status).toBe(404)
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow')
    expect(summary.querySelector('h1')?.textContent).toBe('Product not found')
    expect(summary.textContent).not.toContain(HOME_HEADING)
  })

  it('replaces its own summary on subsequent rendering without duplicating the content or loader', () => {
    const first = renderSeoHead(shell, getStaticPageSeo('/')!, { origin, path: '/' })
    const second = renderSeoHead(first, getStaticPageSeo('/about')!, { origin, path: '/about' })
    const summary = expectReadableSummary(parse(second))
    expect(summary.querySelectorAll('h1')).toHaveLength(1)
    expect(summary.querySelector('h1')?.textContent).toBe('About the Studio')
    expect(summary.textContent).not.toContain(HOME_HEADING)
  })

  it('escapes untrusted catalog text when replacing the summary slot', () => {
    const seo = {
      ...getProductPageSeo(product, origin),
      title: 'Lamp </main><script>alert(1)</script>',
      description: '<img src=x onerror=alert(1)> A & B $&',
    }
    const doc = parse(renderSeoHead(shell, seo, { origin, path: `/products/${product.slug}` }))
    const summary = expectReadableSummary(doc, { preloader: false })
    expect(summary.querySelector('h1')?.textContent).toBe(seo.heading ?? seo.title)
    expect(summary.querySelector('script, [onerror]')).toBeNull()
    expect(doc.querySelector('script:not([src]):not([type="application/ld+json"]):not([type="application/json"])')).toBeNull()
  })
})
