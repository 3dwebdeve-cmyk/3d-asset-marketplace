/**
 * The pages that are mostly text. The build renders each one from its React component into
 * dist/server-pages/<name>.json (scripts/textPages.tsx), and the Worker puts that into the first
 * HTML (worker/textPages.ts), so the whole text is there without JavaScript and is written once.
 */
export const TEXT_PAGES = {
  '/about': 'about',
  '/terms': 'terms',
  '/privacy': 'privacy',
  '/cookies': 'cookies',
  '/refunds': 'refunds',
  '/license': 'license',
  '/faq': 'faq',
  '/contact': 'contact',
  '/custom-projects': 'custom-projects',
} as const

export type TextPagePath = keyof typeof TEXT_PAGES

export interface RenderedTextPage {
  html: string
  /** The id of the page's h1, which names the server copy's <main>. */
  titleId: string
  /** The questions and answers, on the page that has them (FAQPage structured data). */
  questions?: { question: string; answer: string }[]
}

export function textPageFile(path: TextPagePath): string {
  return `server-pages/${TEXT_PAGES[path]}.json`
}
