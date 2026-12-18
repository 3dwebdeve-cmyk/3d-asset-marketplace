import { describe, expect, it } from 'vitest'

import { applySeoOverride, overrideAppliesTo, overridePath, parseOverrideMap, sanitizeOverride } from './seoOverrides'

const ORIGIN = 'https://assethive3d.com'

describe('saved page tags', () => {
  it('keep only fields of the right type and refuse unsafe addresses', () => {
    expect(sanitizeOverride({
      title: '  Saved  ', description: 7, keywords: ['a', '', 3, ' b '], noindex: 'yes',
      og_image: 'javascript:alert(1)', canonical_path: '//evil.example/x', og_image_alt: 'Alt',
    })).toEqual({ title: 'Saved', keywords: ['a', 'b'], og_image_alt: 'Alt' })
    expect(sanitizeOverride({ og_image: '/images/a.webp', canonical_path: '/about', noindex: true }))
      .toEqual({ og_image: '/images/a.webp', canonical_path: '/about', noindex: true })
    expect(sanitizeOverride({})).toBeUndefined()
    expect(sanitizeOverride(null)).toBeUndefined()
  })

  it('read the public list, dropping anything malformed', () => {
    expect(parseOverrideMap({ pages: { '/about': { title: 'T' }, 'about': { title: 'X' }, '/faq': {} } }))
      .toEqual({ '/about': { title: 'T' } })
    expect(parseOverrideMap({ pages: [] })).toEqual({})
    expect(parseOverrideMap('nope')).toEqual({})
  })

  it('apply to the clean address only', () => {
    expect(overridePath('/about/')).toBe('/about')
    expect(overridePath('/')).toBe('/')
    expect(overrideAppliesTo(new URLSearchParams(''))).toBe(true)
    expect(overrideAppliesTo(new URLSearchParams('utm_source=x'))).toBe(true)
    expect(overrideAppliesTo(new URLSearchParams('page=2'))).toBe(false)
    expect(overrideAppliesTo(new URLSearchParams('search=chair'))).toBe(false)
  })

  it('lay the saved values over the built-in ones', () => {
    const seo = { title: 'Built-in', description: 'Built-in text', image: '/og.jpg', imageAlt: 'Old picture', robots: undefined as string | undefined }
    expect(applySeoOverride(seo, undefined, ORIGIN)).toBe(seo)
    expect(applySeoOverride(seo, { title: 'Saved', og_image: '/new.jpg', noindex: true, canonical_path: '/x' }, ORIGIN)).toEqual({
      title: 'Saved', description: 'Built-in text', image: '/new.jpg', imageAlt: undefined, robots: 'noindex, follow', canonicalPath: '/x',
    })
    expect(applySeoOverride(seo, { og_image_alt: 'New alt' }, ORIGIN).imageAlt).toBe('New alt')
  })

  it('keep a stricter robots rule the page already has', () => {
    expect(applySeoOverride({ robots: 'noindex, nofollow' }, { noindex: true }, ORIGIN).robots).toBe('noindex, nofollow')
  })

  it('update the page entities of the structured data, and leave the rest', () => {
    const structuredData = {
      '@graph': [
        { '@type': 'CollectionPage', name: 'Old', description: 'Old', url: `${ORIGIN}/3d-models` },
        { '@type': 'Product', name: 'Oak Chair', description: 'Old' },
        { '@type': 'BreadcrumbList', itemListElement: [] },
        { '@type': 'Organization', name: 'AssetHive3D', url: ORIGIN },
      ],
    }
    const result = applySeoOverride({ structuredData }, { title: 'New name | AssetHive3D', description: 'New', canonical_path: '/3d-models/furniture' }, ORIGIN)
    expect(result.structuredData).toEqual({
      '@graph': [
        { '@type': 'CollectionPage', name: 'New name', description: 'New', url: `${ORIGIN}/3d-models/furniture` },
        { '@type': 'Product', name: 'Oak Chair', description: 'New', url: `${ORIGIN}/3d-models/furniture` },
        { '@type': 'BreadcrumbList', itemListElement: [] },
        { '@type': 'Organization', name: 'AssetHive3D', url: ORIGIN, description: 'New' },
      ],
    })
  })
})
