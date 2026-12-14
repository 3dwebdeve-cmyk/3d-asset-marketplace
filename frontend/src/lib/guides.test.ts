import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { GUIDES, GUIDES_SEO, getGuide, guidePath } from './guides'
import { buildGuideGraph, buildGuidesIndexGraph, guideMeta, guidesIndexMeta } from './guideSeo'
import { APP_ROUTE_PATTERNS } from '../../worker/routes'

describe('guides', () => {
  it('have unique lower-case slugs and unique copy', () => {
    const slugs = GUIDES.map((guide) => guide.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    expect(new Set(GUIDES.map((guide) => guide.description)).size).toBe(GUIDES.length)
    expect(new Set(GUIDES.map((guide) => guide.title)).size).toBe(GUIDES.length)
  })

  it('keep titles and descriptions inside what a result shows', () => {
    for (const guide of GUIDES) {
      expect(guide.title.length, guide.slug).toBeLessThanOrEqual(52)
      expect(guide.description.length, guide.slug).toBeLessThanOrEqual(165)
      expect(guide.description.length, guide.slug).toBeGreaterThanOrEqual(90)
      expect(guideMeta(guide).title).toMatch(/ \| AssetHive3D$/)
    }
    expect(GUIDES_SEO.description.length).toBeLessThanOrEqual(190)
    expect(guidesIndexMeta().canonicalPath).toBe('/guides')
  })

  it('make no ranking or superlative claims', () => {
    const text = JSON.stringify(GUIDES).toLowerCase()
    for (const banned of ['#1', 'cheapest', 'unlimited', 'guaranteed', 'the best ']) {
      expect(text).not.toContain(banned)
    }
  })

  it('link only to pages the app has', () => {
    const known = new Set(APP_ROUTE_PATTERNS)
    for (const guide of GUIDES) {
      expect(guide.related.length, guide.slug).toBeGreaterThan(0)
      for (const link of guide.related) {
        const path = link.path
        const isGuide = path.startsWith('/guides/')
        const ok = isGuide ? Boolean(getGuide(path.slice('/guides/'.length))) : known.has(path) || known.has(path.replace(/\/[^/]+$/, '/:categorySlug'))
        expect(ok, `${guide.slug} -> ${path}`).toBe(true)
      }
    }
  })

  it('are all listed in the backend sitemap', () => {
    const source = readFileSync('../backend/config/sitemap.py', 'utf-8')
    const listed = [...(/GUIDE_SLUGS = \(([\s\S]*?)\)/.exec(source)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1])
    expect(listed.sort()).toEqual(GUIDES.map((guide) => guide.slug).sort())
  })

  it('describe an Article per guide and a list on the hub', () => {
    const guide = GUIDES[0]
    const article = (buildGuideGraph(guide, 'https://assethive3d.com')['@graph'] as Record<string, any>[])
      .find((item) => item['@type'] === 'Article')!
    expect(article).toMatchObject({
      headline: guide.h1,
      datePublished: guide.published,
      url: `https://assethive3d.com${guidePath(guide.slug)}`,
    })
    const hub = (buildGuidesIndexGraph('https://assethive3d.com')['@graph'] as Record<string, any>[])
      .find((item) => item['@type'] === 'CollectionPage')!
    expect(hub.mainEntity.itemListElement).toHaveLength(GUIDES.length)
  })
})
