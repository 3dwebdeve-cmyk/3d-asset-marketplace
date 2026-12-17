import { describe, expect, it } from 'vitest'

import { GUIDES, guidePath } from '../src/lib/guides'
import { TEXT_PAGES } from '../src/lib/textPages'
import { renderTextPage } from './textPages'

function parse(html: string): Document {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
}

const FULL_PAGES = Array.from(TEXT_PAGES).filter(([, page]) => !page.whenEmpty).map(([path]) => path)
const EMPTY_PAGES = Array.from(TEXT_PAGES).filter(([, page]) => page.whenEmpty).map(([path]) => path)

describe('text pages rendered for the first HTML', () => {
  it('covers the guides and the pages with an empty state', () => {
    expect(FULL_PAGES).toEqual(expect.arrayContaining(['/about', '/faq', '/guides', ...GUIDES.map((guide) => guidePath(guide.slug))]))
    expect(EMPTY_PAGES).toEqual(['/plugins', '/sales'])
  })

  it.each(FULL_PAGES)('%s has its whole content, named by its heading', (path) => {
    const { html, titleId } = renderTextPage(path)
    const doc = parse(html)

    // A blog category is a list of its posts: thin until it has a few, and kept out of search
    // until then (isBlogCategoryIndexable).
    expect(doc.body.textContent!.split(/\s+/).length).toBeGreaterThan(path.startsWith('/blog/category/') ? 30 : 150)
    expect(doc.getElementById(titleId)?.tagName).toBe('H1')
    // It sits inside the Worker's own <main>.
    expect(doc.querySelector('main')).toBeNull()
    // Nothing handles a form before the app takes over.
    expect(Array.from(doc.querySelectorAll('form')).filter((form) => !form.hasAttribute('inert'))).toEqual([])
  })

  it('renders each guide article, not the not-found page', () => {
    for (const guide of GUIDES) {
      const doc = parse(renderTextPage(guidePath(guide.slug)).html)
      expect(doc.querySelector('h1')?.textContent).toBe(guide.h1)
      expect(doc.querySelector('.guide-page__intro')?.textContent).toBe(guide.intro)
    }
  })

  it.each([
    ['/plugins', 'Plugins are coming soon'],
    ['/sales', 'No sales right now'],
  ])('%s has its empty state, with no loading placeholders', (path, text) => {
    const { html, titleId } = renderTextPage(path)
    const doc = parse(html)

    expect(doc.getElementById(titleId)?.tagName).toBe('H1')
    expect(doc.body.textContent).toContain(text)
    expect(doc.querySelector('[class*="skeleton"]')).toBeNull()
    expect(doc.querySelector('main')).toBeNull()
  })

  it('keeps the unconfirmed support address out of the Contact page, with its form left in', () => {
    const { html } = renderTextPage('/contact')

    expect(html).not.toContain('mailto:')
    expect(html).not.toContain('3dhub')
    const doc = parse(html)
    expect(doc.querySelector('form textarea')).not.toBeNull()
    expect(doc.querySelector('select option[selected]')?.textContent).toBe('Choose a topic')
    expect(doc.body.textContent).toContain('Working Hours')
  })

  it('gives the FAQ its questions and answers as plain text', () => {
    const { questions } = renderTextPage('/faq')

    expect(questions).toHaveLength(23)
    expect(questions![0]).toEqual({
      question: 'Do I need an account to purchase 3D models?',
      answer: expect.stringMatching(/^Yes\. Create an AssetHive3D account/),
    })
    // A list answer reads as sentences: each item's label keeps its colon.
    expect(questions!.find(({ question }) => question.startsWith('What is the difference'))!.answer)
      .toMatch(/^Standard License: personal and commercial projects.*visualization\. Extended License: everything/)
    for (const { question, answer } of questions!) {
      expect(question).not.toBe('')
      expect(answer.length).toBeGreaterThan(20)
      expect(`${question}${answer}`).not.toMatch(/<|&[a-z#0-9]+;/i)
    }
  })
})
