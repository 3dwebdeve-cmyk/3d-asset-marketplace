import { describe, expect, it } from 'vitest'

import type { PublicProductDetail } from '../src/types/product'
import { HOME_HEADING } from '../src/lib/homeContent'
import { STATIC_PAGE_SEO } from '../src/lib/seoPages'
import {
  appendSitemapLine,
  escapeHtml,
  getNotFoundPageSeo,
  getProductPageSeo,
  getStaticPageSeo,
  isLikelyAssetPath,
  normalizePath,
  renderSeoHead,
} from './seo'

const SHELL = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Furniture &amp; Interior 3D Models | AssetHive3D</title>
  <meta name="description" content="Default description" />
  <meta name="robots" content="index, follow" />
  <meta property="og:title" content="Default title" />
  <link rel="canonical" href="https://old.example/" />
  <script type="application/ld+json">{"@type":"WebSite"}</script>
</head>
<body><div id="root"></div></body>
</html>`

const product = {
  id: 'prod-1',
  name: 'Desk "Lamp" <Pro>',
  slug: 'desk-lamp',
  short_description: 'A desk lamp.',
  description: '',
  price: '20.00',
  currency: 'USD',
  discount_price: null,
  thumbnail: '/media/desk-lamp.jpg',
  average_rating: '4.0',
  review_count: 3,
  category: { id: 'cat-1', name: 'Furniture', slug: 'furniture' },
} as unknown as PublicProductDetail

describe('renderSeoHead', () => {
  it('serves the homepage without the buying guide', () => {
    const html = renderSeoHead(SHELL, getStaticPageSeo('/')!, { origin: 'https://shop.example', path: '/' })
    const body = html.slice(html.indexOf('<body>'))
    expect(body.match(/<h1\b/g)).toHaveLength(1)
    expect(body).toContain(escapeHtml(HOME_HEADING))
    expect(body).not.toContain('home-buying-guide')
    expect(body).not.toContain('Questions about buying 3D assets')
  })
  it('includes readable content and crawlable links without requiring JavaScript', () => {
    const html = renderSeoHead(SHELL, getStaticPageSeo('/about')!, { origin: 'https://shop.example', path: '/about' })
    const body = html.slice(html.indexOf('<body>'))
    expect(body).toContain('<h1 id="page-summary-title">About the Studio</h1>')
    // Search and filter addresses answer noindex, so the summary links only indexable pages.
    expect(body).not.toContain('?search=')
    expect(body).toContain('About AssetHive3D: a marketplace')
    // The site's header and footer, with the marketplace pages as plain links.
    expect(body).toContain('<a class="navbar__link" href="/3d-models">3D Models</a>')
    expect(body).toContain('<a class="navbar__link navbar__link--active" href="/about" aria-current="page">About</a>')
    expect(body).toContain('<a class="site-footer__link" href="/custom-projects">Custom Projects</a>')
    expect(body).toContain('<a class="navbar__link" href="/login">Login</a>')
  })

  it('escapes page content and preserves any existing app markup in the root', () => {
    const seo = { ...getStaticPageSeo('/about')!, title: '<script>alert(1)</script>', description: 'A & B' }
    const html = renderSeoHead(SHELL, seo, { origin: 'https://shop.example', path: '/about' })
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;</h1>')
    expect(html).toContain('<p>A &amp; B</p>')
    const populated = SHELL.replace('<div id="root"></div>', '<div id="root"><main>Existing content</main></div>')
    const result = renderSeoHead(populated, seo, { origin: 'https://shop.example', path: '/about' })
    expect(result).toContain('<div id="root"><main>Existing content</main></div>')
    expect(result).not.toContain('id="page-summary-title"')
  })
  it('removes stale default image attributes for a product thumbnail', () => {
    const html = renderSeoHead(SHELL.replace('</head>', '<meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta property="og:image:alt" content="Default furniture" /></head>'), getProductPageSeo(product, 'https://shop.example'), { origin: 'https://shop.example', path: '/products/desk-lamp' })
    expect(html).not.toContain('og:image:width')
    expect(html).not.toContain('og:image:height')
    expect(html).not.toContain('Default furniture')
    expect(html.match(/property="og:image:alt"/g)).toHaveLength(1)
    expect(html).toContain('property="og:image:alt" content="Desk &quot;Lamp&quot; &lt;Pro&gt;"')
  })
  it('puts the About and Plugins structured data in the first HTML, with the whole description', () => {
    for (const path of ['/about', '/plugins']) {
      const html = renderSeoHead(SHELL, getStaticPageSeo(path, 'https://shop.example')!, { origin: 'https://shop.example', path })
      const json = /<script type="application\/ld\+json" id="seo-structured-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)![1]
      const data = JSON.parse(json)
      expect(data['@context']).toBe('https://schema.org')
      const types = data['@graph'].map((item: { '@type': string }) => item['@type'])
      expect(types).toContain('BreadcrumbList')
      expect(types).toContain(path === '/about' ? 'AboutPage' : 'CollectionPage')
      const page = data['@graph'].find((item: { '@type': string }) => item['@type'] === (path === '/about' ? 'AboutPage' : 'CollectionPage'))
      expect(page.description).toBe(STATIC_PAGE_SEO[path].description)
    }
  })

  it('replaces the shell tags with the page tags', () => {
    const html = renderSeoHead(SHELL, getStaticPageSeo('/about')!, {
      origin: 'https://shop.example',
      path: '/about',
    })

    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.match(/name="description"/g)).toHaveLength(1)
    expect(html.match(/property="og:title"/g)).toHaveLength(1)
    expect(html.match(/rel="canonical"/g)).toHaveLength(1)
    expect(html).toContain('<title>About the Studio | AssetHive3D</title>')
    expect(html).toContain('href="https://shop.example/about"')
    expect(html).not.toContain('Default description')
    expect(html).not.toContain('old.example')
  })

  it('keeps unrelated head tags such as the charset and the site-wide schema', () => {
    const html = renderSeoHead(SHELL, getStaticPageSeo('/')!, {
      origin: 'https://shop.example',
      path: '/',
    })

    expect(html).toContain('<meta charset="UTF-8" />')
    expect(html).toContain('{"@type":"WebSite"}')
    expect(html).toContain('<div id="root"><main')
  })

  it('escapes product names inside attributes and the title', () => {
    const seo = getProductPageSeo(product, 'https://shop.example')
    const html = renderSeoHead(SHELL, seo, {
      origin: 'https://shop.example',
      path: '/products/desk-lamp',
    })

    expect(html).toContain('Desk &quot;Lamp&quot; &lt;Pro&gt; – Furniture 3D Model | AssetHive3D')
    expect(html).not.toContain('<Pro>')
  })

  it('adds product structured data with the canonical url and no raw "<"', () => {
    const seo = getProductPageSeo(
      { ...product, name: 'Lamp </script><script>alert(1)</script>' },
      'https://shop.example',
    )
    const html = renderSeoHead(SHELL, seo, {
      origin: 'https://shop.example',
      path: '/products/desk-lamp',
    })

    const match = html.match(
      /<script type="application\/ld\+json" id="seo-structured-data" data-seo-ssr>([\s\S]*?)<\/script>/,
    )
    expect(match).not.toBeNull()
    const data = JSON.parse(match![1])['@graph'].find((item: Record<string, unknown>) => item['@type'] === 'Product')
    expect(data['@type']).toBe('Product')
    expect(data.url).toBe('https://shop.example/products/desk-lamp')
    expect(data.name).toBe('Lamp </script><script>alert(1)</script>')
    expect(html).not.toContain('</script><script>alert')
    // A url beside @graph belongs to no entity; each entity carries its own.
    expect(JSON.parse(match![1])).not.toHaveProperty('url')
  })

  it('keeps the page url on structured data that is a single entity', () => {
    const html = renderSeoHead(SHELL, { title: 'T', description: 'D', ogType: 'website', status: 200, structuredData: { '@type': 'BreadcrumbList', itemListElement: [] } }, {
      origin: 'https://shop.example',
      path: '/3d-models/lights',
    })
    const data = JSON.parse(html.match(/id="seo-structured-data" data-seo-ssr>([\s\S]*?)<\/script>/)![1])
    expect(data.url).toBe('https://shop.example/3d-models/lights')
  })

  it('describes a product from its full description when it has no short one', () => {
    const seo = getProductPageSeo(
      { ...product, short_description: '', description: '<p>A brass desk lamp   with a linen shade.</p>' },
      'https://shop.example',
    )
    expect(seo.description).toBe('Desk "Lamp" <Pro> 3D model. Standard license, $20.00. A brass desk lamp with a linen shade.')
    expect(seo.heading).toBe(product.name)
  })

  it('uses an absolute image URL for product thumbnails', () => {
    const seo = getProductPageSeo(product, 'https://shop.example')

    expect(seo.image).toBe('https://shop.example/media/desk-lamp.jpg')
  })

  it('returns the shell unchanged when it has no closing head tag', () => {
    expect(
      renderSeoHead('not a document', getStaticPageSeo('/')!, {
        origin: 'https://shop.example',
        path: '/',
      }),
    ).toBe('not a document')
  })

  it('marks not-found pages with status 404', () => {
    expect(getNotFoundPageSeo('Product')).toMatchObject({
      status: 404,
      title: 'Product not found | AssetHive3D',
    })
  })
})

describe('path helpers', () => {
  it('normalizes trailing slashes but keeps the root', () => {
    expect(normalizePath('/plugins/uv-tools/')).toBe('/plugins/uv-tools')
    expect(normalizePath('/')).toBe('/')
    expect(normalizePath('///')).toBe('/')
  })

  it('treats paths with a file extension as assets', () => {
    expect(isLikelyAssetPath('/assets/index-abc.js')).toBe(true)
    expect(isLikelyAssetPath('/products/desk-lamp')).toBe(false)
  })

  it('has no head content for unknown static paths', () => {
    expect(getStaticPageSeo('/cart')).toBeUndefined()
    expect(getStaticPageSeo('constructor')).toBeUndefined()
  })
})

describe('sitemap and robots', () => {
  it('adds the Sitemap lines to robots.txt once: the blog sitemap and the catalog sitemap', () => {
    const robots = appendSitemapLine('User-agent: *\nAllow: /\n', 'https://shop.example')

    expect(robots).toContain('Sitemap: https://shop.example/blog-sitemap.xml')
    expect(robots).toContain('Sitemap: https://shop.example/sitemap.xml')
    expect(appendSitemapLine(robots, 'https://shop.example').match(/Sitemap:/g)).toHaveLength(2)
  })

  it('escapes HTML-significant characters', () => {
    expect(escapeHtml(`a & b <c> "d" 'e'`)).toBe('a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39;')
  })
})
