import { buildCategoryTitle, getCategorySeo } from './categorySeo'
import { STATIC_PAGE_SEO } from './seoPages'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PublicProductDetail } from '../types/product'
import {
  HOME_DESCRIPTION,
  HOME_TITLE,
  absoluteUrl,
  buildBreadcrumbJsonLd,
  buildItemListJsonLd,
  buildOrganizationJsonLd,
  buildPageTitle,
  buildProductDescription,
  buildProductJsonLd,
  buildProductTitle,
  getSiteUrl,
  plainText,
  truncateText,
} from './seo'

afterEach(() => {
  vi.unstubAllEnvs()
})

const product: PublicProductDetail = {
  id: 'p1',
  name: 'Oak Dining Chair',
  slug: 'oak-dining-chair',
  description: '<p>Solid oak <strong>dining</strong> chair.</p>',
  short_description: '',
  price: '29.99',
  currency: 'USD',
  discount_price: '19.99',
  thumbnail: '/thumb.jpg',
  preview_model: '',
  preview_video: '',
  polygon_count: 12000,
  vertex_count: 8000,
  software_used: 'Blender',
  pbr_ready: true,
  license_type: 'standard',
  average_rating: '4.50',
  review_count: 8,
  total_downloads: 0,
  category: { id: 'c1', name: 'Furniture', slug: 'furniture' },
  images: [
    { id: 'i1', image_url: '/thumb.jpg', display_order: 0, is_primary: true, created_at: '' },
    { id: 'i2', image_url: 'https://cdn.example.com/b.jpg', display_order: 1, is_primary: false, created_at: '' },
  ],
  files: [],
  packages: [],
  bundle: { eligible: false, reason: '', kinds: [], subtotal: '0.00', price: '0.00', discount_percent: '25' },
  created_at: '',
  updated_at: '',
}

describe('site address', () => {
  it('uses VITE_SITE_URL when it is set, without a trailing slash', () => {
    vi.stubEnv('VITE_SITE_URL', 'https://assethive3d.com/')
    expect(getSiteUrl()).toBe('https://assethive3d.com')
    expect(absoluteUrl('/3d-models/furniture')).toBe('https://assethive3d.com/3d-models/furniture')
    expect(absoluteUrl('3d-models')).toBe('https://assethive3d.com/3d-models')
  })

  it('falls back to the address the page is served from', () => {
    vi.stubEnv('VITE_SITE_URL', '')
    expect(getSiteUrl()).toBe(window.location.origin)
  })

  it('leaves a full address untouched', () => {
    expect(absoluteUrl('https://cdn.example.com/a.jpg')).toBe('https://cdn.example.com/a.jpg')
  })
})

describe('text helpers', () => {
  it('cuts at a word boundary without adding an ellipsis', () => {
    const text = 'Furniture models for interior design and visualization scenes'
    const cut = truncateText(text, 30)
    expect(cut).toBe('Furniture models for interior')
    expect(cut).not.toContain('…')
    // A word that ends exactly at the limit is kept whole.
    expect(truncateText(text, 36)).toBe('Furniture models for interior design')
    expect(truncateText('One, two, three four', 9)).toBe('One, two')
  })

  it('leaves short text alone and collapses spacing', () => {
    expect(truncateText('  a   short   line ', 50)).toBe('a short line')
  })

  it('strips markup from descriptions', () => {
    expect(plainText('<p>Solid <b>oak</b> chair</p>')).toBe('Solid oak chair')
  })
})

describe('titles', () => {
  it('uses the requested homepage title and description', () => {
    expect(HOME_TITLE).toBe('AssetHive3D | Buy & Download 3D Models and Blender Plugins')
    expect(HOME_DESCRIPTION).toBe('Furniture and interior 3D models for visualization, architecture and games, plus Blender and Unreal plugins. Secure checkout and instant download.')
  })

  it('adds the brand and never runs far past a result-friendly length', () => {
    expect(buildPageTitle('About the Studio')).toBe('About the Studio | AssetHive3D')
    expect(buildPageTitle('x'.repeat(200)).length).toBeLessThanOrEqual(66)
    expect(buildPageTitle('x'.repeat(200)).endsWith('| AssetHive3D')).toBe(true)
  })

  it('puts the category in a product title only when it still fits', () => {
    expect(buildProductTitle('Oak Chair', 'Furniture')).toBe('Oak Chair – Furniture 3D Model | AssetHive3D')
    // A long name is never cut: the category goes first, then the brand.
    expect(buildProductTitle('Black Storage Cabinet with Three Doors', 'Household'))
      .toBe('Black Storage Cabinet with Three Doors 3D Model')
    const long = 'A very long product name that keeps going and going and going on'
    expect(buildProductTitle(long, 'Furniture')).toBe(`${long} 3D Model`)
    expect(buildProductTitle('Oak Chair')).toBe('Oak Chair 3D Model | AssetHive3D')
  })

  it('names the formats in a product title while it fits', () => {
    expect(buildProductTitle('Oak Chair', 'Furniture', ['FBX', 'MAX'])).toBe('Oak Chair – Furniture 3D Model (FBX, MAX) | AssetHive3D')
    // Too long with the formats: the title drops them, keeping the whole name and the category.
    expect(buildProductTitle('White Modern Grill', 'Assets / Props', ['FBX', 'MAX']))
      .toBe('White Modern Grill – Assets / Props 3D Model | AssetHive3D')
    expect(buildProductTitle('Chrome Glass Bubble Chandelier', 'Lights', ['FBX', 'MAX']))
      .toBe('Chrome Glass Bubble Chandelier 3D Model | AssetHive3D')
  })

  it('keeps every fixed page title within what search audits allow', () => {
    // They count bytes, so a dash or an accent weighs more than one letter.
    const slugs = [
      'furniture', 'interior-3d-models', 'household', 'lights', 'plants-vegetation', 'lifestyle-visualisation',
      'products', 'architectural-3d-models', 'interactive-webar', 'electronics', 'food-drink', 'toys',
      'character', 'assets-props', 'cloth-items', '3d-printing', 'industrial',
    ]
    const titles = [
      ...Object.values(STATIC_PAGE_SEO).map((page) => page.title),
      ...slugs.map((slug) => buildCategoryTitle(getCategorySeo(slug, slug))),
    ]
    for (const title of titles) expect(new TextEncoder().encode(title).length, title).toBeLessThanOrEqual(60)
  })
})

describe('product description', () => {
  const chandelier = {
    name: 'Chrome Glass Bubble Chandelier',
    description: 'This chrome-look glass bubble chandelier is a modern ceiling light fixture with a spherical cluster design. It resembles a molecular structure.',
    software_used: '3ds max',
    formats: ['FBX', 'MAX'],
    pbr_ready: false,
    polygon_count: null,
    license_type: 'standard',
    isFree: false,
    price: '1.00',
    currency: 'USD',
    isFrom: true,
  }

  it('adds only whole written sentences, 155 characters at most', () => {
    const long = buildProductDescription(chandelier)
    expect(long).toBe('Chrome Glass Bubble Chandelier 3D model for 3ds max. Formats: FBX, MAX. Standard license, from $1.00. Secure checkout and instant download.')
    const short = buildProductDescription({ ...chandelier, description: 'A modern ceiling light. ' + chandelier.description })
    expect(short).toBe('Chrome Glass Bubble Chandelier 3D model for 3ds max. Formats: FBX, MAX. Standard license, from $1.00. A modern ceiling light.')
    expect(short.length).toBeLessThanOrEqual(155)
  })

  it('names only the facts the product has', () => {
    expect(buildProductDescription({
      ...chandelier, description: '', pbr_ready: true, polygon_count: 12000, isFrom: false, price: '19.99',
    })).toBe('Chrome Glass Bubble Chandelier 3D model for 3ds max. Formats: FBX, MAX. PBR materials, 12,000 polygons. Standard license, $19.99.')
    expect(buildProductDescription({
      ...chandelier, description: '', software_used: '', formats: [], isFree: true, price: '0.00',
    })).toBe('Chrome Glass Bubble Chandelier 3D model. Standard license, free download.')
  })

  it('does not repeat "3D" when the name already ends with it', () => {
    expect(buildProductDescription({ ...chandelier, name: 'Cyberpunk Drone 3D', description: '', formats: [] }))
      .toBe('Cyberpunk Drone 3D for 3ds max. Standard license, from $1.00. Secure checkout and instant download.')
  })

  it('prefers a hand-written short description and strips markup', () => {
    const text = buildProductDescription({ ...chandelier, short_description: '<p>Hand <b>written</b> copy</p>' })
    expect(text).toBe('Chrome Glass Bubble Chandelier 3D model for 3ds max. Formats: FBX, MAX. Standard license, from $1.00. Hand written copy')
  })
})

describe('structured data', () => {
  it('describes a product with its real sale price, currency, images and rating', () => {
    vi.stubEnv('VITE_SITE_URL', 'https://assethive3d.com')
    const data = buildProductJsonLd(product, '/products/oak-dining-chair') as Record<string, any>

    expect(data['@type']).toBe('Product')
    expect(data.url).toBe('https://assethive3d.com/products/oak-dining-chair')
    expect(data.offers).toEqual({
      '@type': 'Offer',
      url: 'https://assethive3d.com/products/oak-dining-chair',
      priceCurrency: 'USD',
      price: '19.99',
      availability: 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: 'AssetHive3D', url: 'https://assethive3d.com' },
    })
    expect(data.sku).toBe('p1')
    expect(data.aggregateRating).toEqual({ '@type': 'AggregateRating', ratingValue: 4.5, ratingCount: 8, bestRating: 5, worstRating: 1 })
    // Images are full addresses in gallery order, and the repeated thumbnail appears once.
    expect(data.image).toEqual(['https://assethive3d.com/thumb.jpg', 'https://cdn.example.com/b.jpg'])
    // The description is plain text taken from the page's own copy.
    expect(data.description).toBe('Solid oak dining chair.')
  })

  it('gives the range of package prices as an AggregateOffer, with the Model ID as sku', () => {
    vi.stubEnv('VITE_SITE_URL', 'https://assethive3d.com')
    const pkg = (kind: string, price: string) => ({
      kind, label: kind, description: '', file_size: 1, price, discount_price: null, effective_price: price, sale_ends_at: null,
    })
    const data = buildProductJsonLd({
      ...product, sku: 'LIG-000024', price: '1.00', discount_price: null,
      packages: [pkg('3ds_max', '2.00'), pkg('whole', '1.00')],
    } as PublicProductDetail, '/products/x') as Record<string, any>
    expect(data.sku).toBe('LIG-000024')
    expect(data.offers).toMatchObject({
      '@type': 'AggregateOffer', lowPrice: '1.00', highPrice: '2.00', offerCount: 2, priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    })
  })

  it('describes the model as a 3DModel with its real formats and the license page', () => {
    vi.stubEnv('VITE_SITE_URL', 'https://assethive3d.com')
    const data = buildProductJsonLd(
      { ...product, formats: ['fbx', 'glb', 'zip'] } as PublicProductDetail,
      '/products/oak-dining-chair',
    ) as Record<string, any>
    expect(data.subjectOf).toEqual({
      '@type': '3DModel',
      name: 'Oak Dining Chair 3D model',
      url: 'https://assethive3d.com/products/oak-dining-chair',
      license: 'https://assethive3d.com/license',
      creator: { '@type': 'Organization', name: 'AssetHive3D', url: 'https://assethive3d.com' },
      // Archives say nothing about the model, so ZIP is left out.
      encodingFormat: ['FBX', 'GLB'],
      image: 'https://assethive3d.com/thumb.jpg',
    })
  })

  it('lists only the technical facts the page shows, with counts as numbers', () => {
    const data = buildProductJsonLd(product, '/products/x') as Record<string, any>
    expect(data.additionalProperty).toEqual([
      { '@type': 'PropertyValue', name: 'Software', value: 'Blender' },
      { '@type': 'PropertyValue', name: 'Polygons', value: 12000 },
      { '@type': 'PropertyValue', name: 'Vertices', value: 8000 },
      { '@type': 'PropertyValue', name: 'PBR materials', value: 'Yes' },
    ])
    const bare = buildProductJsonLd(
      { ...product, software_used: '', polygon_count: null, vertex_count: null, pbr_ready: false } as PublicProductDetail,
      '/products/x',
    ) as Record<string, any>
    expect(bare).not.toHaveProperty('additionalProperty')
    // Without formats the 3DModel still exists but claims none.
    expect(bare.subjectOf).not.toHaveProperty('encodingFormat')
  })

  it('leaves out the rating when nobody has reviewed the product', () => {
    const data = buildProductJsonLd({ ...product, review_count: 0, average_rating: '0.00' }, '/products/x')
    expect(data).not.toHaveProperty('aggregateRating')
  })

  it('numbers breadcrumbs from one and uses full addresses', () => {
    vi.stubEnv('VITE_SITE_URL', 'https://assethive3d.com')
    const data = buildBreadcrumbJsonLd([
      { name: 'Home', path: '/' },
      { name: '3D Models', path: '/3d-models' },
    ]) as Record<string, any>
    expect(data.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://assethive3d.com/' },
      { '@type': 'ListItem', position: 2, name: '3D Models', item: 'https://assethive3d.com/3d-models' },
    ])
  })

  it('lists items and names the organisation with its logo', () => {
    vi.stubEnv('VITE_SITE_URL', 'https://assethive3d.com')
    const list = buildItemListJsonLd('Furniture 3D Models', [{ name: 'Oak Chair', path: '/products/oak-chair' }]) as Record<string, any>
    expect(list.itemListElement[0]).toMatchObject({ position: 1, url: 'https://assethive3d.com/products/oak-chair' })
    expect(buildOrganizationJsonLd()).toMatchObject({
      '@type': 'Organization',
      name: 'AssetHive3D',
      logo: 'https://assethive3d.com/images/AssetHive%203D.svg',
    })
  })
})
