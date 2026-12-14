/**
 * The guide pages as the Worker sends them: the whole article in the first HTML, so a crawler
 * reads the same words a visitor does (src/lib/guides.ts). Every value is escaped here.
 */
import { buildGuideGraph, buildGuidesIndexGraph, guideCrumbs, guideMeta, guidesIndexMeta } from '../src/lib/guideSeo'
import { GUIDES, GUIDES_PATH, GUIDES_SEO, getGuide, guidePath, type Guide, type GuideLink } from '../src/lib/guides'
import { escapeHtml } from './html'
import { getNotFoundPageSeo, type PageSeo } from './seo'

function linksHtml(links: readonly GuideLink[]): string {
  return `<ul>${links.map((link) => `<li><a href="${escapeHtml(link.path)}">${escapeHtml(link.label)}</a></li>`).join('')}</ul>`
}

function guideBodyHtml(guide: Guide): string {
  const sections = guide.sections.map((section) =>
    `<section><h2>${escapeHtml(section.heading)}</h2>` +
    (section.paragraphs ?? []).map((text) => `<p>${escapeHtml(text)}</p>`).join('') +
    (section.list ? `<ul>${section.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '') +
    (section.steps ? `<ol>${section.steps.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ol>` : '') +
    '</section>').join('')
  return `<p>${escapeHtml(guide.intro)}</p>${sections}<section><h2>Keep reading</h2>${linksHtml(guide.related)}</section>`
}

/** Head and body for /guides and /guides/<slug>, or undefined for any other path. */
export function resolveGuideSeo(path: string, origin: string): PageSeo | undefined {
  if (path === GUIDES_PATH) {
    const meta = guidesIndexMeta()
    return {
      ...meta,
      ogType: 'website',
      status: 200,
      heading: GUIDES_SEO.h1,
      breadcrumbs: guideCrumbs(),
      content: `<p>${escapeHtml(GUIDES_SEO.intro)}</p>` +
        `<ul>${GUIDES.map((guide) =>
          `<li><h2><a href="${escapeHtml(guidePath(guide.slug))}">${escapeHtml(guide.h1)}</a></h2><p>${escapeHtml(guide.description)}</p></li>`).join('')}</ul>`,
      structuredData: buildGuidesIndexGraph(origin),
    }
  }
  const match = /^\/guides\/([^/]+)$/i.exec(path)
  if (!match) return undefined
  const guide = getGuide(match[1])
  // The address is lower case only; another spelling is not a second copy of the page.
  if (!guide || match[1] !== guide.slug) return getNotFoundPageSeo('Page')
  return {
    ...guideMeta(guide),
    ogType: 'website',
    status: 200,
    heading: guide.h1,
    breadcrumbs: guideCrumbs(guide),
    content: guideBodyHtml(guide),
    structuredData: buildGuideGraph(guide, origin),
  }
}
