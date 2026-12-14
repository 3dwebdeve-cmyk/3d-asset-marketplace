import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import worker from './index'

const origin = 'https://assethive3d.com'
const shell = readFileSync('index.html', 'utf8')
const env = {
  BACKEND_ORIGIN: 'https://backend.example',
  ASSETS: { fetch: async () => new Response(shell, { headers: { 'Content-Type': 'text/html' } }) },
}
const chair = { name: 'Oak Chair', slug: 'oak-chair', price: '0.00', thumbnail: '/images/chair.webp', short_description: 'A wooden chair.' }
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
afterEach(() => vi.unstubAllGlobals())

describe('crawlable model collections', () => {
  it('redirects the retired free collection to the unified catalog', async () => {
    const response = await worker.fetch(new Request(`${origin}/free-3d-models?formats=blend&page=2`), env)
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(`${origin}/3d-models?formats=blend&page=2`)
  })
  it.each(['/3d-models', '/3d-models/furniture'])(
    'renders actual models, images, schema and page links for %s', async (path) => {
      const fetcher = vi.fn(async (url: URL) => Response.json(url.pathname === '/api/v1/categories/'
        ? { results: [{ id: 'cat-1', name: 'Furniture', slug: 'furniture' }], next: null }
        : { results: [chair], next: '/api/v1/products/?page=3', count: 25 }))
      vi.stubGlobal('fetch', fetcher)
      const response = await worker.fetch(new Request(`${origin}${path}?page=2`), env)
      const doc = parse(await response.text())
      expect(response.status).toBe(200)
      // In the app's own markup (modelsBrowse.ts), under the page's banner.
      expect(doc.querySelector('.models-browse .product-card__title-link')?.getAttribute('href')).toBe('/products/oak-chair')
      expect(doc.querySelector('.product-card img[src="/images/chair.webp"]')?.getAttribute('alt')).toContain('Oak Chair')
      expect(doc.querySelector('.plugins-browse-hero__title')?.id).toBe('page-summary-title')
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${origin}${path}?page=2`)
      const pagination = doc.querySelector('nav[aria-label="Catalog pagination"]')!
      expect(pagination.querySelector(`a[href="${path}?page=3"]`)?.textContent).toBe('Next page')
      expect(pagination.querySelector(`a[href="${path}"]`)?.textContent).toBe('Previous page')
      const graph = JSON.parse(doc.querySelector('#seo-structured-data')!.textContent!)['@graph']
      expect(graph.find((item: Record<string, unknown>) => item['@type'] === 'ItemList').itemListElement[0].position).toBe(101)
      const request = fetcher.mock.calls.map(([url]) => url).find((url) => url.pathname === '/api/v1/products/')!
      expect(request.searchParams.get('page_size')).toBe('100')
      expect(request.searchParams.get('page')).toBe('2')
      expect(request.searchParams.has('is_free')).toBe(false)
      if (path.endsWith('/furniture')) expect(request.searchParams.get('category_id')).toBe('cat-1')
    },
  )

  it('returns a genuine 404 for an out-of-range catalog page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })))
    const response = await worker.fetch(new Request(`${origin}/3d-models?page=999`), env)
    expect(response.status).toBe(404)
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
  })

  it('keeps the plugin hub out of search while it has no plugin', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ count: 0, results: [] })))
    const response = await worker.fetch(new Request(`${origin}/plugins`), env)
    expect(response.status).toBe(200)
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, follow')
    expect(await response.text()).toContain('name="robots" content="noindex, follow"')
  })

  it.each([
    ['has a plugin', Response.json({ count: 1, results: [{}] })],
    ['backend cannot answer', new Response('{}', { status: 503 })],
  ])('leaves the plugin hub indexable when the catalog %s', async (_case, upstream) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(upstream))
    const response = await worker.fetch(new Request(`${origin}/plugins`), env)
    expect(response.status).toBe(200)
    expect(response.headers.get('X-Robots-Tag')).toBeNull()
  })

  it('lists the plugins in the plugin hub\'s first HTML structured data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ count: 2, results: [
      { name: 'UV Toolkit', slug: 'uv-toolkit', price: '5.00', thumbnail: '' },
      { name: 'Light Rig', slug: 'light-rig', price: '0.00', thumbnail: '' },
    ] })))
    const doc = parse(await (await worker.fetch(new Request(`${origin}/plugins`), env)).text())
    const data = JSON.parse(doc.querySelector('script#seo-structured-data')!.textContent!)
    const list = data['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'ItemList')
    expect(list.itemListElement.map((item: { url: string }) => item.url)).toEqual([`${origin}/plugins/uv-toolkit`, `${origin}/plugins/light-rig`])
    expect(data['@graph'].some((item: Record<string, unknown>) => item['@type'] === 'CollectionPage')).toBe(true)
  })

  it.each(['/products/oak-chair/customise', '/plugins/uv-toolkit/customise', '/Products/oak-chair/customise/'])(
    'serves the customise page %s and keeps it out of search', async (path) => {
      const fetcher = vi.fn()
      vi.stubGlobal('fetch', fetcher)
      const response = await worker.fetch(new Request(`${origin}${path}`), env)
      expect(response.status).toBe(200)
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
      expect(fetcher).not.toHaveBeenCalled()
    },
  )

  it.each(['/llms.txt', '/sitemap.md', '/images/missing.webp'])(
    'answers 404 for a missing file %s instead of serving the app shell', async (path) => {
      vi.stubGlobal('fetch', vi.fn())
      const response = await worker.fetch(new Request(`${origin}${path}`), env)
      expect(response.status).toBe(404)
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    },
  )

  it('still serves real .html files, such as a search console verification page', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const response = await worker.fetch(new Request(`${origin}/google0123456789abcdef.html`), env)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(shell)
  })

  it('keeps filtered collections out of the index without describing unrelated models', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const response = await worker.fetch(new Request(`${origin}/3d-models?max_price=0&formats=blend&page=2`), env)
    const doc = parse(await response.text())
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, follow')
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${origin}/3d-models`)
    expect(doc.querySelector('a[href="/products/oak-chair"]')).toBeNull()
  })

  it('shows public model previews without a separate free collection on the homepage', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ results: [chair], next: null })))
    const doc = parse(await (await worker.fetch(new Request(`${origin}/`), env)).text())
    // In the app's own "Shop 3D Models" rail (homeRails.ts).
    expect(doc.querySelector('.browse-rail-section--models .product-card__title-link')?.getAttribute('href')).toBe('/products/oak-chair')
    expect(doc.querySelector('section[aria-label="Free 3D Models"]')).toBeNull()
  })

  it('escapes the home rails and leaves out unsafe pictures', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => Response.json(String(url).includes('/categories/trending/')
      ? [{ name: '<b>Odd</b>', slug: 'odd', image: 'javascript:alert(1)' }]
      : { results: [{ ...chair, id: 'x', name: '<script>alert(1)</script>', thumbnail: 'javascript:alert(1)' }], next: null })))
    const doc = parse(await (await worker.fetch(new Request(`${origin}/`), env)).text())
    expect(doc.querySelector('.browse-rail-section--models .product-card__title-link')?.textContent).toBe('<script>alert(1)</script>')
    expect(doc.querySelector('.browse-category-card__name')?.textContent).toBe('<b>Odd</b>')
    expect(doc.querySelector('img[src^="javascript:"]')).toBeNull()
    expect(doc.querySelector('#page-summary script')).toBeNull()
  })

  it('draws a category page with its stylesheets and serves the app the same catalog', async () => {
    // A built index.html lists each drawn page's stylesheets (scripts/pageStyles.ts).
    const built = shell.replace('</head>', '<meta name="models-styles" content="/assets/models-a.css" /><meta name="product-styles" content="/assets/product-a.css" /></head>')
    const builtEnv = { ...env, ASSETS: { fetch: async () => new Response(built, { headers: { 'Content-Type': 'text/html' } }) } }
    const categories = { count: 2, next: null, results: [{ id: 'cat-1', name: 'Furniture', slug: 'furniture' }, { id: 'cat-2', name: 'Toys', slug: 'toys' }] }
    const listing = { count: 1, next: null, results: [{ ...chair, id: 'm-1', formats: ['blend'] }] }
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => Response.json(url.pathname === '/api/v1/categories/' ? categories : listing)))
    const doc = parse(await (await worker.fetch(new Request(`${origin}/3d-models/furniture`), builtEnv)).text())
    expect(doc.querySelector('link[rel="stylesheet"][href="/assets/models-a.css"]')).not.toBeNull()
    expect(doc.querySelector('link[href="/assets/product-a.css"]')).toBeNull()
    expect(doc.querySelector('meta[name="models-styles"]')).toBeNull()
    expect(doc.querySelector('.plugins-browse-hero--furniture .plugins-browse-hero__title')?.textContent).toBeTruthy()
    expect(doc.querySelector('.custom-select-label')?.textContent).toBe('Furniture')
    expect(doc.querySelector('.plugins-filters__option-count')?.textContent).toBe('1')
    const data = JSON.parse(doc.querySelector('#initial-data')!.textContent!)
    expect(data.categories).toEqual(categories)
    expect(data.catalog).toEqual({ categoryId: 'cat-1', products: listing })

    // A catalog on more than one page is not the app's whole list: it loads that itself.
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => Response.json(url.pathname === '/api/v1/categories/'
      ? categories : { ...listing, count: 150, next: '/api/v1/products/?page=2' })))
    const paged = parse(await (await worker.fetch(new Request(`${origin}/3d-models`), builtEnv)).text())
    expect(JSON.parse(paged.querySelector('#initial-data')!.textContent!).catalog).toBeUndefined()
    expect(paged.querySelector('.plugins-browse-hero__title')?.textContent).toBeTruthy()
    expect(paged.querySelector('.models-browse__load-more')).not.toBeNull()
  })

  it('escapes model content and rejects unsafe image URLs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ results: [{
      ...chair, name: '<script>alert(1)</script>', thumbnail: 'javascript:alert(1)', short_description: '<img src=x onerror=alert(1)>',
    }], next: null })))
    const doc = parse(await (await worker.fetch(new Request(`${origin}/3d-models`), env)).text())
    expect(doc.querySelector('.product-card__title-link[href="/products/oak-chair"]')?.textContent).toBe('<script>alert(1)</script>')
    expect(doc.querySelector('img[src^="javascript:"]')).toBeNull()
    expect(doc.querySelector('[onerror]')).toBeNull()
    expect(doc.querySelector('#page-summary script')).toBeNull()
  })
})
