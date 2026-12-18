import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { pictureCopy, pictureSrcSet, STAGE_SIZES, STAGE_WIDTHS, THUMBNAIL_WIDTH } from '../src/lib/pictureCopies'
import type { PublicProductDetail } from '../src/types/product'
import worker, { type WorkerEnv } from './index'

const origin = 'https://assethive3d.com'
const shell = readFileSync('index.html', 'utf8')
const media = 'https://media.assethive3d.com/models/LIG-000024'

// Shaped like the live answer of /api/v1/products/chrome-glass-bubble-chandelier/.
const chandelier = {
  id: 'a7cf3cdc-e01c-420b-889a-81e9a09cf9a3',
  name: 'Chrome Glass Bubble Chandelier',
  slug: 'chrome-glass-bubble-chandelier',
  sku: 'LIG-000024',
  description: 'This chrome-look glass bubble chandelier is a modern ceiling light fixture with a spherical cluster design.\n\nIt resembles a molecular structure or floral bloom, often called a pendant light.',
  short_description: '',
  price: '1.00',
  currency: 'USD',
  discount_price: null,
  discount_ends_at: null,
  sale: null,
  is_free: false,
  thumbnail: `${media}/previewthumb_LIG-000024.jpg?v=1`,
  preview_model: '',
  preview_video: '',
  spin_images: [],
  polygon_count: null,
  vertex_count: null,
  software_used: '3ds max',
  pbr_ready: false,
  license_type: 'standard',
  average_rating: '0.00',
  review_count: 0,
  total_downloads: 0,
  category: { id: 'cat-lights', name: 'Lights', slug: 'lights' },
  images: [
    { id: 'i2', image_url: `${media}/render_02.jpg`, display_order: 1, is_primary: false, aspect_ratio: 1.5, edge_colors: null, created_at: '' },
    { id: 'i1', image_url: `${media}/render_01.jpg`, display_order: 0, is_primary: true, aspect_ratio: 1.9056, edge_colors: null, created_at: '' },
  ],
  files: [
    { id: 'f1', file_name: 'LIG-000024_3ds_max.zip', file_format: 'zip', file_size: 1, version: '1.0', is_preview: false },
  ],
  formats: ['fbx', 'max'],
  packages: [
    { kind: '3ds_max', label: '3ds Max', description: 'The 3ds Max scene files with the FBX, renders and textures.', file_size: 1, price: '2.00', discount_price: null, effective_price: '2.00', sale_ends_at: null,
      contents: { models: { MAX: 1, FBX: 1 }, textures: 12, texture_formats: ['PNG'], renders: 4 } },
    { kind: 'whole', label: 'Whole File', description: 'The complete model in one download.', file_size: 1, price: '1.00', discount_price: null, effective_price: '1.00', sale_ends_at: null },
  ],
  bundle: { eligible: false, reason: '', kinds: [], subtotal: '2.00', price: '2.00', discount_percent: '20' },
  created_at: '2026-12-07T13:12:23Z',
  updated_at: '2026-12-08T07:58:12Z',
} as unknown as PublicProductDetail

const related = {
  count: 3, next: null, previous: null,
  results: [
    { id: chandelier.id, name: chandelier.name, slug: chandelier.slug, price: '1.00', discount_price: null, thumbnail: chandelier.thumbnail },
    { id: 'p2', name: 'Brass Wall Sconce', slug: 'brass-wall-sconce', price: '3.00', discount_price: null, price_from: '2.50', thumbnail: `${media}/sconce.jpg` },
    { id: 'p3', name: 'Paper Lantern', slug: 'paper-lantern', price: '0.00', discount_price: null, is_free: true, thumbnail: '' },
  ],
}

function env(): WorkerEnv {
  return {
    BACKEND_ORIGIN: 'https://api.example.test',
    ASSETS: { fetch: vi.fn(async () => new Response(shell, { headers: { 'Content-Type': 'text/html' } })) },
  }
}

function backend(routes: (url: URL) => Response) {
  const fetcher = vi.fn(async (input: URL | Request) => routes(new URL(input instanceof Request ? input.url : input)))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

const catalog = (url: URL) =>
  url.pathname === '/api/v1/products/' ? Response.json(related) : Response.json(chandelier)

async function page(path = `/products/${chandelier.slug}`, init?: RequestInit) {
  const response = await worker.fetch(new Request(`${origin}${path}`, init), env())
  const html = await response.text()
  return { response, html, doc: new DOMParser().parseFromString(html, 'text/html') }
}

afterEach(() => vi.unstubAllGlobals())

describe('product page in the first HTML response', () => {
  it('carries the heading, full description, specs, price, gallery, breadcrumbs and similar models', async () => {
    backend(catalog)
    const { response, doc } = await page()
    const main = doc.querySelector('main#page-summary')!
    expect(response.status).toBe(200)
    expect(doc.querySelectorAll('h1')).toHaveLength(1)
    expect(main.querySelector('h1')?.textContent).toBe('Chrome Glass Bubble Chandelier')
    // The whole description, never cut.
    expect(main.textContent).toContain('often called a pendant light.')
    const specs = Object.fromEntries(Array.from(main.querySelectorAll('dl div'), (row) =>
      [row.querySelector('dt')!.textContent, row.querySelector('dd')!.textContent]))
    expect(specs).toMatchObject({
      Category: 'Lights', Software: '3ds max', Formats: 'FBX, MAX',
      License: 'Standard', Viewer: 'Image preview',
    })
    // The Model ID is for the team: the buyer does not see it.
    expect(specs).not.toHaveProperty('Model ID')
    // A "No" is never shown: the model has no PBR materials, so there is no PBR row.
    expect(specs).not.toHaveProperty('PBR materials')
    // The page is drawn in the app's own markup (worker/productDetail.ts).
    expect(main.querySelector('.product-hub-detail .product-hub-detail__title')?.textContent).toBe('Chrome Glass Bubble Chandelier')
    expect(main.querySelector('.product-detail-purchase__price')?.textContent).toBe('From$1.00')
    // The packages wait in the closed packages box, as in the app; a crawler still reads them.
    const packages = main.querySelector('dialog.product-purchase-dialog')!
    expect(packages.hasAttribute('open')).toBe(false)
    const rows = Array.from(packages.querySelectorAll('.package-options__row'), (row) => row.textContent)
    expect(rows[0]).toContain('3ds Max')
    expect(rows[0]).toContain('$2.00')
    expect(rows[0]).toContain('In the zip: 1 MAX file · 1 FBX file · 12 textures (PNG) · 4 renders')
    expect(rows[1]).toContain('Whole File')
    expect(main.querySelector('a[href="/license#standard"]')?.textContent).toBe('Standard License')

    const crumbs = Array.from(main.querySelectorAll('nav[aria-label="Breadcrumb"] ol li'), (item) =>
      [item.textContent, item.querySelector('a')?.getAttribute('href') ?? null])
    // The trail is inside the gallery with the title, so both start at the same left edge.
    expect(main.querySelector('.product-detail-gallery > nav[aria-label="Breadcrumb"] + header h1')).not.toBeNull()
    expect(crumbs).toEqual([
      ['Home', '/'], ['3D Models', '/3d-models'], ['Lights', '/3d-models/lights'],
      ['Chrome Glass Bubble Chandelier', null],
    ])

    // The stage shows the first render as the app does, in a copy sized for the screen, fetched
    // first. The stored 20 MB renders are never asked for.
    const stage = main.querySelector('.product-detail-stage__image')!
    expect(stage.getAttribute('srcset')).toBe(pictureSrcSet(`${media}/render_01.jpg`, STAGE_WIDTHS))
    expect(stage.getAttribute('sizes')).toBe(STAGE_SIZES)
    expect(stage.getAttribute('src')).toBe(pictureCopy(`${media}/render_01.jpg`, 1920))
    expect(stage.getAttribute('alt')).toBe('Chrome Glass Bubble Chandelier 3D model, image 1')
    expect(stage.getAttribute('fetchpriority')).toBe('high')
    expect(stage.hasAttribute('loading')).toBe(false)
    // The thumbnails are small copies, loaded once in view.
    const thumbs = Array.from(main.querySelectorAll('.product-detail-gallery__thumbs img'))
    expect(thumbs.map((image) => image.getAttribute('src'))).toEqual(
      ['render_01.jpg', 'render_02.jpg', 'render_01.jpg'].map((file) => pictureCopy(`${media}/${file}`, THUMBNAIL_WIDTH)),
    )
    expect(thumbs.every((image) => image.getAttribute('loading') === 'lazy')).toBe(true)
    // Search audits read every picture's alt text and size.
    for (const image of [stage, ...thumbs]) {
      expect(image.getAttribute('alt')).toBeTruthy()
      expect(image.hasAttribute('width') && image.hasAttribute('height')).toBe(true)
    }
    expect(main.querySelector('.product-detail-gallery')?.getAttribute('style')).toBe('--stage-ratio: 1.9056')

    // Similar models are real links, without the product itself.
    const similar = main.querySelector('section[aria-label="Similar products"]')!
    expect(similar.querySelector('.product-card__title-link[href="/products/brass-wall-sconce"]')?.textContent).toBe('Brass Wall Sconce')
    expect(similar.querySelector('a[href="/products/brass-wall-sconce"] img')?.getAttribute('alt')).toBe('Brass Wall Sconce 3D model preview')
    expect(similar.textContent).toContain('$ 2.50')
    expect(similar.querySelector('a[href="/products/chrome-glass-bubble-chandelier"]')).toBeNull()
  })

  it('shows the first picture on the stage, whether the thumbnail or the renders are missing', async () => {
    const gallery = async (product: PublicProductDetail) => {
      backend((url) => url.pathname === '/api/v1/products/' ? Response.json(related) : Response.json(product))
      const { doc } = await page()
      return {
        stage: doc.querySelector('.product-detail-stage__image')?.getAttribute('src') ?? null,
        thumbs: Array.from(doc.querySelectorAll('.product-detail-gallery__thumbs img'), (image) => image.getAttribute('src')),
      }
    }
    // Only a thumbnail: it is the one picture (the customise card shows it too).
    const small = pictureCopy(chandelier.thumbnail, THUMBNAIL_WIDTH)
    expect(await gallery({ ...chandelier, images: [] })).toEqual({
      stage: pictureCopy(chandelier.thumbnail, 1920), thumbs: [small, small],
    })
    // A picture stored elsewhere has no copies: the render on a wide screen, the preview
    // thumbnail on a narrow one until the app takes over.
    const elsewhere = 'https://files.example.com/render.jpg'
    backend((url) => url.pathname === '/api/v1/products/' ? Response.json(related)
      : Response.json({ ...chandelier, images: [{ ...chandelier.images![0], image_url: elsewhere }] }))
    const { doc: other } = await page()
    const stage = other.querySelector('.product-detail-stage__image')!
    expect(stage.closest('picture')!.querySelector('source')?.getAttribute('srcset')).toBe(elsewhere)
    expect(stage.getAttribute('src')).toBe(chandelier.thumbnail)
    // No pictures at all: the app's empty stage.
    const { doc } = (backend((url) => url.pathname === '/api/v1/products/' ? Response.json(related) : Response.json({ ...chandelier, thumbnail: '', images: [] })), await page())
    expect(doc.querySelector('.product-detail-stage__empty-title')?.textContent).toBe('No preview image')
  })

  it('shows the content at once: no startup animation and no preload for it', async () => {
    backend(catalog)
    const { doc, html } = await page()
    expect(doc.querySelector('.site-preloader')).toBeNull()
    expect(html).not.toContain('assethive-preloader.webp')
    expect(doc.querySelector('main#page-summary')?.hasAttribute('data-ssr')).toBe(true)
    expect(doc.querySelector('main#page-summary')?.closest('[hidden], [inert], [aria-hidden="true"]')).toBeNull()
  })

  it('sets the head from the same data: title, description, canonical and product price', async () => {
    backend(catalog)
    const { doc } = await page()
    expect(doc.title).toBe('Chrome Glass Bubble Chandelier 3D Model | AssetHive3D')
    const description = doc.querySelector('meta[name="description"]')!.getAttribute('content')!
    expect(description.startsWith('Chrome Glass Bubble Chandelier 3D model for 3ds max. Formats: FBX, MAX. Standard license, from $1.00. Secure checkout and instant download.')).toBe(true)
    expect(description.length).toBeLessThanOrEqual(155)
    expect(description).not.toContain('…')
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${origin}/products/chrome-glass-bubble-chandelier`)
    expect(doc.querySelector('meta[property="og:type"]')?.getAttribute('content')).toBe('product')
    expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(chandelier.thumbnail)
    expect(doc.querySelector('meta[property="product:price:amount"]')?.getAttribute('content')).toBe('1.00')
    expect(doc.querySelector('meta[property="product:price:currency"]')?.getAttribute('content')).toBe('USD')
  })

  it('describes the product in JSON-LD that matches the visible page', async () => {
    backend(catalog)
    const { doc } = await page()
    const data = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent!)
    const product = data['@graph'].find((item: { '@type': string }) => item['@type'] === 'Product')
    const breadcrumbs = data['@graph'].find((item: { '@type': string }) => item['@type'] === 'BreadcrumbList')
    expect(product).toMatchObject({
      name: 'Chrome Glass Bubble Chandelier',
      sku: 'LIG-000024',
      category: 'Lights',
      brand: { '@type': 'Brand', name: 'AssetHive3D' },
      offers: {
        '@type': 'AggregateOffer', lowPrice: '1.00', highPrice: '2.00', offerCount: 2, priceCurrency: 'USD',
        availability: 'https://schema.org/InStock', url: `${origin}/products/chrome-glass-bubble-chandelier`,
      },
    })
    expect(product.description).toBe(chandelier.description.replace(/\s+/g, ' '))
    expect(product.image).toEqual([`${media}/render_01.jpg`, `${media}/render_02.jpg`, chandelier.thumbnail])
    // No rating without reviews.
    expect(product).not.toHaveProperty('aggregateRating')
    expect(breadcrumbs.itemListElement.map((item: { name: string; item: string }) => [item.name, item.item])).toEqual([
      ['Home', `${origin}/`], ['3D Models', `${origin}/3d-models`], ['Lights', `${origin}/3d-models/lights`],
      ['Chrome Glass Bubble Chandelier', `${origin}/products/chrome-glass-bubble-chandelier`],
    ])
  })

  it('serves the public API answers the page starts from, safely escaped', async () => {
    backend((url) => url.pathname === '/api/v1/products/'
      ? Response.json(related)
      : Response.json({ ...chandelier, description: 'Ends here </script><script>alert(1)</script>' }))
    const { doc, html } = await page()
    expect(html).not.toContain('</script><script>alert(1)')
    const data = JSON.parse(doc.getElementById('initial-data')!.textContent!)
    expect(data.product.slug).toBe('chrome-glass-bubble-chandelier')
    expect(data.product.description).toBe('Ends here </script><script>alert(1)</script>')
    expect(data.related.results).toHaveLength(3)
    // Outside #root, which React empties.
    expect(doc.getElementById('initial-data')?.closest('#root')).toBeNull()
  })

  it('asks for the similar models exactly as the page does', async () => {
    const fetcher = backend(catalog)
    await page()
    const request = fetcher.mock.calls.map(([url]) => new URL(url instanceof Request ? url.url : url))
      .find((url) => url.pathname === '/api/v1/products/')!
    expect(Object.fromEntries(request.searchParams)).toEqual({
      category_id: 'cat-lights', page: '1', page_size: '13', ordering: '-created_at',
    })
  })

  it('still renders the product when the similar models cannot be loaded', async () => {
    backend((url) => url.pathname === '/api/v1/products/' ? new Response('{}', { status: 503 }) : Response.json(chandelier))
    const { response, doc } = await page()
    expect(response.status).toBe(200)
    expect(doc.querySelector('h1')?.textContent).toBe('Chrome Glass Bubble Chandelier')
    expect(doc.querySelector('section[aria-label="Similar products"]')).toBeNull()
  })

  it('answers 301 from an old product address to the current one', async () => {
    const fetcher = backend(() => new Response(JSON.stringify({ slug: chandelier.slug }), {
      status: 301, headers: { Location: `/api/v1/products/${chandelier.slug}/`, 'Content-Type': 'application/json' },
    }))
    for (const method of ['GET', 'HEAD']) {
      const response = await worker.fetch(new Request(`${origin}/products/sb_968?ref=old`, { method }), env())
      expect(response.status).toBe(301)
      expect(response.headers.get('Location')).toBe(`${origin}/products/chrome-glass-bubble-chandelier?ref=old`)
    }
    // The move is read, never followed.
    expect(((fetcher.mock.calls[0] as unknown[])[1] as RequestInit).redirect).toBe('manual')
  })

  it('ignores a move to an address no product could have', async () => {
    backend(() => new Response('{}', { status: 301, headers: { Location: 'https://evil.example/x' } }))
    const response = await worker.fetch(new Request(`${origin}/products/old-slug`), env())
    expect(response.status).toBe(200)
    expect(response.headers.get('Location')).toBeNull()
  })

  it('answers 404 for an unknown product', async () => {
    backend(() => new Response('{}', { status: 404 }))
    const response = await worker.fetch(new Request(`${origin}/products/no-such-model`, { method: 'HEAD' }), env())
    expect(response.status).toBe(404)
  })

  it.each(['/cart', '/checkout/success', '/dashboard/orders', '/login', '/profile'])(
    'keeps the private page %s out of search results', async (path) => {
      backend(() => new Response('{}', { status: 500 }))
      const response = await worker.fetch(new Request(`${origin}${path}`), env())
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    },
  )
})

describe('alt text from the SEO console', () => {
  const withAlt = {
    ...chandelier,
    images: [
      { ...chandelier.images[0], alt_text: '' },
      { ...chandelier.images[1], alt_text: 'Chrome bubble chandelier lit, seen from below' },
    ],
  }
  const routes = (url: URL) =>
    url.pathname === '/api/v1/products/' ? Response.json(related) : Response.json(withAlt)

  it('uses the saved alt text in the gallery and for the share image, and the built-in text otherwise', async () => {
    backend(routes)
    const { doc } = await page()
    const alts = Array.from(doc.querySelectorAll('main#page-summary img'), (img) => img.getAttribute('alt'))
    // The primary picture (render_01) comes first and carries the saved text.
    expect(alts).toContain('Chrome bubble chandelier lit, seen from below')
    expect(alts).toContain('Chrome Glass Bubble Chandelier 3D model, image 2 thumbnail')
    expect(doc.querySelector('meta[property="og:image:alt"]')?.getAttribute('content')).toBe('Chrome bubble chandelier lit, seen from below')
  })

  it('keeps the model name for the share image when the main picture has none', async () => {
    backend(catalog)
    const { doc } = await page()
    expect(doc.querySelector('meta[property="og:image:alt"]')?.getAttribute('content')).toBe('Chrome Glass Bubble Chandelier')
  })
})
