// Renders the text pages (src/lib/textPages.ts) from their components, for the Worker's first
// HTML. Run by the build (scripts/textPagesPlugin.ts) and by the tests.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import { TEXT_PAGES, type RenderedTextPage, type TextPagePath } from '../src/lib/textPages'
import { AboutPage } from '../src/pages/About/AboutPage'
import { ContactPage } from '../src/pages/Contact/ContactPage'
import { CustomProjectsLandingPage } from '../src/pages/CustomProjects/CustomProjectsLandingPage'
import { FaqPage } from '../src/pages/Faq/FaqPage'
import { CookiePolicyPage, PrivacyPage, TermsPage } from '../src/pages/Legal/LegalDocumentPage'
import { LicensePage } from '../src/pages/Legal/LicensePage'
import { RefundPolicyPage } from '../src/pages/Legal/RefundPolicyPage'

const COMPONENTS: Record<TextPagePath, ComponentType> = {
  '/about': AboutPage,
  '/terms': TermsPage,
  '/privacy': PrivacyPage,
  '/cookies': CookiePolicyPage,
  '/refunds': RefundPolicyPage,
  '/license': LicensePage,
  '/faq': FaqPage,
  '/contact': ContactPage,
  '/custom-projects': CustomProjectsLandingPage,
}

/** The Contact page's email card. Its address is not confirmed by the company yet, so it is
 * left out of the HTML that search engines read; the app still shows the card. */
const EMAIL_CARD = /<div class="enquiry-contact-card">(?:(?!<div class="enquiry-contact-card">)[\s\S])*?href="mailto:[^"]*"[^>]*>[^<]*<\/a><\/div><\/div>/g

function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/ ([.,;:?!])/g, '$1').trim()
}

export function renderTextPage(path: TextPagePath): RenderedTextPage {
  const Page = COMPONENTS[path]
  let html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <StaticRouter location={path}>
        <Page />
      </StaticRouter>
    </QueryClientProvider>,
  )
    // The Worker's copy sits inside its own <main>.
    .replace(/<main\b/, '<div')
    .replace(/<\/main>(?![\s\S]*<\/main>)/, '</div>')
    .replace(EMAIL_CARD, '')
    // Nothing handles a form before the app takes over: submitting one would put what was typed
    // into the address. The app's own copy replaces this one in a moment.
    .replace(/<form\b/g, '<form inert=""')
    // Without scripts a browser picks the first choice it may: show the list's "Choose..." line,
    // as the app does.
    .replace(/<option value="" disabled="">/g, '<option value="" disabled="" selected="">')
    // React adds preload hints for images; the head has its own.
    .replace(/<link rel="preload"[^>]*>/g, '')

  let titleId = /<h1\b[^>]*\bid="([^"]+)"/.exec(html)?.[1]
  if (!titleId) {
    titleId = 'page-summary-title'
    html = html.replace(/<h1\b/, `<h1 id="${titleId}"`)
  }

  const questions = path === '/faq'
    ? Array.from(html.matchAll(/<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g), ([, question, answer]) => ({
        question: plainText(question),
        answer: plainText(answer),
      }))
    : undefined

  return { html, titleId, ...(questions ? { questions } : {}) }
}

export function renderTextPages(): Array<[TextPagePath, RenderedTextPage]> {
  return (Object.keys(TEXT_PAGES) as TextPagePath[]).map((path) => [path, renderTextPage(path)])
}
