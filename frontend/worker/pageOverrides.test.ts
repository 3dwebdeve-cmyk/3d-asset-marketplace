import { afterEach, describe, expect, it, vi } from 'vitest'

import { BLOG_SITEMAP_PATH, blogPostPath } from '../src/lib/blog'
import { SEED_POSTS, blogIndexFixture } from '../src/test/blogFixture'
import worker, { type WorkerEnv } from './index'

const BACKEND_ORIGIN = 'https://api.example.test'
const SHELL = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>AssetHive3D</title>
  <meta name="description" content="Default" />
</head>
<body><div id="root"></div></body>
</html>`

function env(): WorkerEnv {
  return {
    BACKEND_ORIGIN,
    SITE_URL: 'https://shop.example',
    ASSETS: { fetch: vi.fn(async () => new Response(SHELL, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })) },
  }
}

/** The backend: the saved tags list answers ``pages`` and the blog index the posts the blog starts
 * with; every other call fails, so pages fall back. */
function backend(pages: Record<string, unknown>) {
  const upstream = vi.fn(async (url: URL | string) => String(url).includes('/api/v1/page-seo/')
    ? Response.json({ pages })
    : new URL(String(url)).pathname === '/api/v1/blog/'
      ? Response.json(blogIndexFixture())
      : new Response('down', { status: 503 }))
  vi.stubGlobal('fetch', upstream)
  return upstream
}

async function page(path: string) {
  const response = await worker.fetch(new Request(`https://shop.example${path}`), env())
  return { response, html: await response.text() }
}

function jsonLd(html: string): Record<string, any> {
  return JSON.parse(/<script type="application\/ld\+json" id="seo-structured-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)![1])
}

function savedScript(html: string): unknown {
  const match = /<script id="seo-override" type="application\/json">([\s\S]*?)<\/script>/.exec(html)
  return match ? JSON.parse(match[1]) : undefined
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SEO console page tags in the first HTML', () => {
  it('replace the built-in title, description, keywords and sharing tags', async () => {
    backend({
      '/about': {
        title: 'Our studio | AssetHive3D',
        description: 'A saved description.',
        keywords: ['studio', 'furniture'],
        og_title: 'Share me',
        og_description: 'Shared text.',
        og_image: '/images/about-share.webp',
        og_image_alt: 'The studio desk',
      },
    })
    const { response, html } = await page('/about')
    expect(response.status).toBe(200)
    expect(html).toContain('<title>Our studio | AssetHive3D</title>')
    expect(html).toContain('<meta name="description" content="A saved description." />')
    expect(html).toContain('<meta name="keywords" content="studio, furniture" />')
    expect(html).toContain('<meta property="og:title" content="Share me" />')
    expect(html).toContain('<meta property="og:description" content="Shared text." />')
    expect(html).toContain('<meta property="og:image" content="https://shop.example/images/about-share.webp" />')
    expect(html).toContain('<meta property="og:image:alt" content="The studio desk" />')
    expect(html).not.toContain('content="Default"')
  })

  it('put the saved description and name into the structured data', async () => {
    backend({ '/about': { title: 'Our studio | AssetHive3D', description: 'A saved description.' } })
    const graph = jsonLd((await page('/about')).html)['@graph'] as Record<string, any>[]
    const about = graph.find((item) => item['@type'] === 'AboutPage')!
    expect(about.description).toBe('A saved description.')
    expect(about.name).toBe('Our studio')
  })

  it('mark a noindex page in the HTML and the header', async () => {
    backend({ '/faq': { noindex: true } })
    const { response, html } = await page('/faq')
    expect(html).toContain('<meta name="robots" content="noindex, follow" />')
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, follow')
  })

  it('use a saved canonical address for the canonical link and og:url', async () => {
    backend({ '/contact': { canonical_path: '/about' } })
    const { html } = await page('/contact')
    expect(html).toContain('<link rel="canonical" href="https://shop.example/about" />')
    expect(html).toContain('<meta property="og:url" content="https://shop.example/about" />')
  })

  it('hand the page its own tags for the app, and say when none are saved', async () => {
    backend({ '/about': { title: 'Our studio | AssetHive3D' } })
    expect(savedScript((await page('/about')).html)).toEqual({ path: '/about', values: { title: 'Our studio | AssetHive3D' } })
    expect(savedScript((await page('/contact')).html)).toEqual({ path: '/contact', values: null })
  })

  it('leave a later catalog page or a filtered view on its own tags', async () => {
    backend({ '/3d-models': { title: 'Saved models title | AssetHive3D' } })
    expect((await page('/3d-models?page=2')).html).not.toContain('Saved models title')
    expect((await page('/3d-models?search=chair')).html).not.toContain('Saved models title')
  })

  it('never touch private pages', async () => {
    const upstream = backend({ '/dashboard': { title: 'Nope' } })
    const { html } = await page('/dashboard')
    expect(html).not.toContain('Nope')
    expect(upstream).not.toHaveBeenCalled()
  })

  it('keep the built-in tags when the list cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })))
    const { response, html } = await page('/about')
    expect(response.status).toBe(200)
    expect(html).toContain('<title>About the Studio | AssetHive3D</title>')
    expect(savedScript(html)).toBeUndefined()
  })

  it('keep noindex and canonical-elsewhere blog pages out of the blog sitemap', async () => {
    const [hidden, kept] = [blogPostPath(SEED_POSTS[0].slug), blogPostPath(SEED_POSTS[1].slug)]
    backend({ [hidden]: { noindex: true } })
    const response = await worker.fetch(new Request(`https://shop.example${BLOG_SITEMAP_PATH}`), env())
    expect(response.status).toBe(200)
    const xml = await response.text()
    expect(xml).not.toContain(`https://shop.example${hidden}<`)
    expect(xml).toContain(`https://shop.example${kept}<`)
  })
})
