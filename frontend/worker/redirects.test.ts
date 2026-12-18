import { afterEach, describe, expect, it, vi } from 'vitest'

import { blogIndexFixture } from '../src/test/blogFixture'
import worker, { type WorkerContext, type WorkerEnv } from './index'

const BACKEND_ORIGIN = 'https://api.example.test'
const SHELL = '<!doctype html><html><head><title>AssetHive3D</title></head><body><div id="root"></div></body></html>'

function env(extra: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    BACKEND_ORIGIN,
    SITE_URL: 'https://shop.example',
    ASSETS: { fetch: vi.fn(async () => new Response(SHELL, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })) },
    ...extra,
  }
}

function backend(redirects: Record<string, unknown>) {
  const upstream = vi.fn(async (url: URL | string, _init?: RequestInit) => String(url).includes('/api/v1/page-seo/redirect-hit/')
    ? new Response(null, { status: 204 })
    : String(url).includes('/api/v1/page-seo/')
      ? Response.json({ pages: {}, redirects })
      : new URL(String(url)).pathname === '/api/v1/blog/'
        ? Response.json(blogIndexFixture())
        : new Response('down', { status: 503 }))
  vi.stubGlobal('fetch', upstream)
  return upstream
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SEO console redirects at the edge', () => {
  it('answer 301 to the new address, keeping the query', async () => {
    backend({ '/test-old': '/faq' })
    const response = await worker.fetch(new Request('https://shop.example/test-old/?utm_source=mail'), env())
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe('https://shop.example/faq?utm_source=mail')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('answer HEAD the same way', async () => {
    backend({ '/test-old': '/faq' })
    const response = await worker.fetch(new Request('https://shop.example/test-old', { method: 'HEAD' }), env())
    expect(response.status).toBe(301)
  })

  it('send a page that works today on, before drawing it', async () => {
    backend({ '/contact': '/faq' })
    const response = await worker.fetch(new Request('https://shop.example/contact'), env())
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe('https://shop.example/faq')
  })

  it('leave other addresses alone, and answer 404 once the rule is gone', async () => {
    backend({})
    expect((await worker.fetch(new Request('https://shop.example/test-old'), env())).status).toBe(404)
    expect((await worker.fetch(new Request('https://shop.example/about'), env())).status).toBe(200)
  })

  it('never apply to private pages, even if a rule names one', async () => {
    const upstream = backend({ '/cart': '/faq' })
    const response = await worker.fetch(new Request('https://shop.example/cart'), env())
    expect(response.status).toBe(200)
    expect(upstream).not.toHaveBeenCalled()
  })

  it('ignore rules that leave the site', async () => {
    backend({ '/test-old': '//evil.example/x', '/other': 'https://evil.example/' })
    expect((await worker.fetch(new Request('https://shop.example/test-old'), env())).status).toBe(404)
    expect((await worker.fetch(new Request('https://shop.example/other'), env())).status).toBe(404)
  })

  it('report a followed rule to the backend, signed, without making the visitor wait', async () => {
    const upstream = backend({ '/test-old': '/faq' })
    const waits: Promise<unknown>[] = []
    const ctx: WorkerContext = { waitUntil: (promise) => { waits.push(promise) } }
    const response = await worker.fetch(new Request('https://shop.example/test-old'), env({ EDGE_SHARED_SECRET: 'edge-secret' }), ctx)
    expect(response.status).toBe(301)
    await Promise.all(waits)
    const hit = upstream.mock.calls.find(([url]) => String(url).includes('/redirect-hit/'))
    expect(hit).toBeDefined()
    const init = hit![1] as RequestInit
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>)['X-Edge-Secret']).toBe('edge-secret')
    expect(JSON.parse(String(init.body))).toEqual({ from_path: '/test-old' })
  })

  it('send no report without the edge secret', async () => {
    const upstream = backend({ '/test-old': '/faq' })
    await worker.fetch(new Request('https://shop.example/test-old'), env(), { waitUntil: () => undefined })
    expect(upstream.mock.calls.some(([url]) => String(url).includes('/redirect-hit/'))).toBe(false)
  })

  it('keep redirected blog pages out of the blog sitemap', async () => {
    backend({ '/blog/what-is-assethive3d': '/about' })
    const response = await worker.fetch(new Request('https://shop.example/blog-sitemap.xml'), env())
    expect(response.status).toBe(200)
    const xml = await response.text()
    expect(xml).not.toContain('/blog/what-is-assethive3d<')
    expect(xml).toContain('/blog/how-to-buy-and-download-3d-models<')
  })
})
