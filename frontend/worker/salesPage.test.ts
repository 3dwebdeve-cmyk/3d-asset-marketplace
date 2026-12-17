import { describe, expect, it } from 'vitest'

import { resolveSalesSeo } from './salesPage'

const ORIGIN = 'https://shop.test'
const BACKEND = new URL('https://api.shop.test')

const SALE = { id: '6f1c2d3e-0000-4000-8000-000000000001', name: 'Winter <sale>', percent: 25, ends_at: '2026-12-31T18:00:00Z', models: 1 }
const MODELS = { count: 1, next: null, previous: null, results: [{ id: 'm1', name: 'Oak chair', slug: 'oak-chair', price: '10.00', thumbnail: '' }] }

function backend(answers: Record<string, unknown>) {
  const asked: string[] = []
  return {
    asked,
    fetchJson: async (url: URL) => {
      asked.push(url.pathname + url.search)
      return answers[url.pathname]
    },
  }
}

describe('resolveSalesSeo', () => {
  it('gives /sales its own title and address', async () => {
    const seo = await resolveSalesSeo(undefined, ORIGIN, async () => undefined)

    expect(seo.title).toBe('Models on sale | AssetHive3D')
    expect(seo.canonicalPath).toBe('/sales')
    expect(seo.status).toBe(200)
  })

  it('keeps the page out of search and asks for its empty state when no sale runs', async () => {
    const source = backend({ '/api/v1/sales/': { results: [] } })

    const seo = await resolveSalesSeo(BACKEND, ORIGIN, source.fetchJson)

    expect(seo.robots).toBe('noindex, follow')
    expect(seo.catalogEmpty).toBe(true)
    expect(source.asked).toEqual(['/api/v1/sales/'])
  })

  it('lists each running sale with its models, escaped', async () => {
    const source = backend({
      '/api/v1/sales/': { results: [SALE] },
      [`/api/v1/sales/${SALE.id}/models/`]: MODELS,
    })

    const seo = await resolveSalesSeo(BACKEND, ORIGIN, source.fetchJson)

    expect(seo.robots).toBeUndefined()
    expect(seo.serverRendered).toBe(true)
    expect(seo.content).toContain('<h2 id="sale-6f1c2d3e-0000-4000-8000-000000000001">Winter &lt;sale&gt;</h2>')
    expect(seo.content).toContain('<strong>25% off</strong>')
    expect(seo.content).toContain('<time datetime="2026-12-31T18:00:00Z">31 Dec 2026</time>')
    expect(seo.content).toContain('href="/products/oak-chair"')
    expect(source.asked).toContain(`/api/v1/sales/${SALE.id}/models/?page=1&page_size=24`)
  })

  it('stays indexable with its heading when the backend does not answer', async () => {
    const seo = await resolveSalesSeo(BACKEND, ORIGIN, async () => undefined)

    expect(seo.robots).toBeUndefined()
    expect(seo.catalogEmpty).toBeUndefined()
    expect(seo.serverRendered).toBeUndefined()
    expect(seo.heading).toBe('Models on sale')
  })

  it('ignores a sale whose id could not be part of an address', async () => {
    const source = backend({ '/api/v1/sales/': { results: [{ ...SALE, id: '../admin' }] } })

    const seo = await resolveSalesSeo(BACKEND, ORIGIN, source.fetchJson)

    expect(seo.catalogEmpty).toBe(true)
    expect(source.asked).toEqual(['/api/v1/sales/'])
  })
})
