import { afterEach, describe, expect, it, vi } from 'vitest'

import { HOME_DESCRIPTION, buildOrganizationJsonLd, buildWebSiteJsonLd } from './seo'
import { ABOUT_SEO, PLUGINS_SEO } from './seoPages'
import { buildAboutPageGraph, buildPluginsPageGraph } from './sitePagesSeo'

const ORIGIN = 'https://assethive3d.com'

type Entity = Record<string, any>
const graph = (data: Record<string, unknown>) => data['@graph'] as Entity[]
const byType = (data: Record<string, unknown>, type: string) => graph(data).find((item) => item['@type'] === type)

describe('structured data of the About and Plugins pages', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('describes the About page with its full meta description and points at the organization', () => {
    const data = buildAboutPageGraph(ORIGIN)
    const about = byType(data, 'AboutPage')!
    expect(about.description).toBe(ABOUT_SEO.description)
    expect(about.about).toEqual({ '@id': `${ORIGIN}/#organization` })
    expect(about.breadcrumb).toEqual({ '@id': `${ORIGIN}/about#breadcrumbs` })
    expect(byType(data, 'Organization')!['@id']).toBe(`${ORIGIN}/#organization`)
    const crumbs = byType(data, 'BreadcrumbList')!
    expect(crumbs['@id']).toBe(`${ORIGIN}/about#breadcrumbs`)
    expect(crumbs.itemListElement.map((item: Entity) => item.name)).toEqual(['Home', 'About'])
    // The page adds @context once; no entity carries its own.
    expect(graph(data).some((item) => '@context' in item)).toBe(false)
  })

  it('lists the plugins in order and leaves the list out when there are none', () => {
    const empty = buildPluginsPageGraph([], ORIGIN)
    expect(byType(empty, 'ItemList')).toBeUndefined()
    expect(byType(empty, 'CollectionPage')!.description).toBe(PLUGINS_SEO.description)

    const list = byType(buildPluginsPageGraph([{ name: 'UV Tools', slug: 'uv-tools' }, { name: 'Light Rig', slug: 'light rig' }], ORIGIN), 'ItemList')!
    expect(list.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'UV Tools', url: `${ORIGIN}/plugins/uv-tools` },
      { '@type': 'ListItem', position: 2, name: 'Light Rig', url: `${ORIGIN}/plugins/light%20rig` },
    ])
  })

  it('gives the home page entities the whole description and links the site to its publisher', () => {
    const organization = buildOrganizationJsonLd(ORIGIN)
    const site = buildWebSiteJsonLd(ORIGIN)
    expect(organization.description).toBe(HOME_DESCRIPTION)
    expect(site.description).toBe(HOME_DESCRIPTION)
    expect(site.publisher).toEqual({ '@id': organization['@id'] })
    expect(site.potentialAction).toMatchObject({
      '@type': 'SearchAction',
      target: { urlTemplate: `${ORIGIN}/3d-models?search={search_term_string}` },
    })
  })
})
