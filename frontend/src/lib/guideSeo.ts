import { GUIDES, GUIDES_PATH, GUIDES_SEO, guidePath, type Guide } from './guides'
import {
  absoluteUrl,
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  buildPageTitle,
  getSiteUrl,
  organizationId,
  SITE_NAME,
} from './seo'

/** An entity inside a @graph: the page adds the @context once for the whole graph. */
function entity(data: Record<string, unknown>): Record<string, unknown> {
  const { '@context': _context, ...rest } = data
  return rest
}

export function guideCrumbs(guide?: Guide) {
  const trail = [{ name: 'Home', path: '/' }, { name: 'Guides', path: GUIDES_PATH }]
  return guide ? [...trail, { name: guide.h1, path: guidePath(guide.slug) }] : trail
}

export function guideMeta(guide: Guide) {
  return { title: buildPageTitle(guide.title), description: guide.description, canonicalPath: guidePath(guide.slug) }
}

export function guidesIndexMeta() {
  return { title: buildPageTitle(GUIDES_SEO.title), description: GUIDES_SEO.description, canonicalPath: GUIDES_PATH }
}

/**
 * An Article for one guide. The headline, description and dates are the page's own; the author
 * and publisher are the site's organization. The Worker and the page build it with this one
 * function, so the data does not change when the app takes over.
 */
export function buildGuideGraph(guide: Guide, origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl(guidePath(guide.slug), origin)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'Article', '@id': `${url}#article`, mainEntityOfPage: url, url,
        headline: guide.h1,
        description: guide.description,
        datePublished: guide.published,
        dateModified: guide.updated,
        inLanguage: 'en',
        author: { '@id': organizationId(origin) },
        publisher: { '@id': organizationId(origin) },
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: origin },
      },
      { ...entity(buildBreadcrumbJsonLd(guideCrumbs(guide), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}

/** The guides hub: a CollectionPage that lists every guide. */
export function buildGuidesIndexGraph(origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl(GUIDES_PATH, origin)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'CollectionPage', '@id': `${url}#webpage`, url,
        name: GUIDES_SEO.h1, description: GUIDES_SEO.description, inLanguage: 'en',
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: origin },
        breadcrumb: { '@id': `${url}#breadcrumbs` },
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: GUIDES.map((guide, index) => ({
            '@type': 'ListItem', position: index + 1, name: guide.h1, url: absoluteUrl(guidePath(guide.slug), origin),
          })),
        },
      },
      { ...entity(buildBreadcrumbJsonLd(guideCrumbs(), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}
