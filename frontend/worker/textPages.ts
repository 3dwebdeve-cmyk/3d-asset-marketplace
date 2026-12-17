/** Puts a text page's full content, rendered at build time (src/lib/textPages.ts), into its
 * first HTML. */
import { TEXT_PAGES, textPageFile, type RenderedTextPage } from '../src/lib/textPages'
import type { PageSeo } from './seo'

type Assets = { fetch: (request: Request) => Promise<Response> }

async function loadPage(path: string, assets: Assets, origin: string): Promise<RenderedTextPage | undefined> {
  try {
    const response = await assets.fetch(new Request(new URL(`/${textPageFile(path)}`, origin)))
    if (!response.ok) return undefined
    // A missing file gets the app's HTML from the single-page fallback, which is not JSON.
    const page = await response.json() as Partial<RenderedTextPage>
    return typeof page.html === 'string' && typeof page.titleId === 'string' ? page as RenderedTextPage : undefined
  } catch {
    return undefined
  }
}

/** ``seo`` with the page's content, or unchanged (heading and intro only) when there is none.
 * A page that has a list (whenEmpty) is used only when the Worker found the list empty. */
export async function withTextPage(seo: PageSeo, path: string, assets: Assets, origin: string): Promise<PageSeo> {
  const entry = TEXT_PAGES.get(path)
  if (!entry || (entry.whenEmpty && !seo.catalogEmpty) || seo.status !== 200) return seo
  const page = await loadPage(path, assets, origin)
  if (!page) return seo
  const faq = page.questions?.length
    ? {
        '@type': 'FAQPage',
        mainEntity: page.questions.map(({ question, answer }) => ({
          '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer },
        })),
      }
    : undefined
  return {
    ...seo,
    appPage: { html: page.html, styles: entry.styles, titleId: page.titleId },
    serverRendered: true,
    ...(faq ? { structuredData: faq } : {}),
  }
}
