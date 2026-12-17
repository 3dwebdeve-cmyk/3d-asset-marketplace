import { ABOUT_SEO, FAQ_BREADCRUMB, FAQ_SEO, PLUGINS_SEO } from './seoPages'
import { absoluteUrl, buildBreadcrumbJsonLd, buildOrganizationJsonLd, getSiteUrl, organizationId } from './seo'

/** An entity inside a @graph: the page adds the @context once for the whole graph. */
function entity(data: Record<string, unknown>): Record<string, unknown> {
  const { '@context': _context, ...rest } = data
  return rest
}

/**
 * The About page's structured data: an AboutPage that points at the organization. The
 * description is the page's own meta description, in full. The Worker and the page build it
 * with this one function, so the page's data does not change when the app takes over.
 */
export function buildAboutPageGraph(origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl('/about', origin)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'AboutPage', '@id': `${url}#webpage`, url,
        name: ABOUT_SEO.title,
        description: ABOUT_SEO.description,
        inLanguage: 'en',
        isPartOf: { '@id': `${origin}/#website` },
        about: { '@id': organizationId(origin) },
        breadcrumb: { '@id': `${url}#breadcrumbs` },
      },
      {
        ...entity(buildBreadcrumbJsonLd([{ name: 'Home', path: '/' }, { name: 'About', path: '/about' }], origin)),
        '@id': `${url}#breadcrumbs`,
      },
    ],
  }
}

export interface FaqQuestion {
  question: string
  answer: string
}

/**
 * The FAQ page's structured data: an FAQPage with every question on the page, as plain text
 * (scripts/textPages.tsx reads them from the rendered page, so the data always matches what
 * visitors see), and the page's breadcrumbs. Without the questions it is a plain WebPage.
 */
export function buildFaqPageGraph(questions: readonly FaqQuestion[] = [], origin = getSiteUrl()): Record<string, unknown> {
  // FAQ_PATH (src/lib/legalDocuments.ts) loads the browser API client, which the Worker leaves out.
  const url = absoluteUrl('/faq', origin)
  return {
    '@graph': [
      {
        '@type': questions.length ? 'FAQPage' : 'WebPage', '@id': `${url}#webpage`, url,
        name: FAQ_SEO.title,
        description: FAQ_SEO.description,
        inLanguage: 'en',
        isPartOf: { '@id': `${origin}/#website` },
        breadcrumb: { '@id': `${url}#breadcrumbs` },
        ...(questions.length ? {
          mainEntity: questions.map(({ question, answer }) => ({
            '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer },
          })),
        } : {}),
      },
      {
        ...entity(buildBreadcrumbJsonLd([{ name: 'Home', path: '/' }, { name: FAQ_BREADCRUMB, path: '/faq' }], origin)),
        '@id': `${url}#breadcrumbs`,
      },
    ],
  }
}

export interface PluginListItem {
  name: string
  slug: string
}

/**
 * The plugin hub's structured data: a CollectionPage (the page's full meta description), its
 * breadcrumbs, and the plugins it lists, in order. With no plugins the list is left out.
 */
export function buildPluginsPageGraph(plugins: readonly PluginListItem[] = [], origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl('/plugins', origin)
  return {
    '@graph': [
      {
        '@type': 'CollectionPage', '@id': `${url}#webpage`, url,
        name: 'Blender & Unreal Plugins and Tools',
        description: PLUGINS_SEO.description,
        inLanguage: 'en',
        isPartOf: { '@id': `${origin}/#website` },
        publisher: { '@id': organizationId(origin) },
        breadcrumb: { '@id': `${url}#breadcrumbs` },
      },
      {
        ...entity(buildBreadcrumbJsonLd([{ name: 'Home', path: '/' }, { name: 'Plugins', path: '/plugins' }], origin)),
        '@id': `${url}#breadcrumbs`,
      },
      ...(plugins.length ? [{
        '@type': 'ItemList', name: 'Plugins',
        itemListElement: plugins.map((plugin, index) => ({
          '@type': 'ListItem', position: index + 1,
          name: plugin.name, url: absoluteUrl(`/plugins/${encodeURIComponent(plugin.slug)}`, origin),
        })),
      }] : []),
    ],
  }
}
