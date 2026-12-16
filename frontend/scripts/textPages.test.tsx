import { describe, expect, it } from 'vitest'

import { TEXT_PAGES, type TextPagePath } from '../src/lib/textPages'
import { renderTextPage } from './textPages'

function parse(html: string): Document {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
}

describe('text pages rendered for the first HTML', () => {
  it.each(Object.keys(TEXT_PAGES) as TextPagePath[])('%s has its whole content, named by its heading', (path) => {
    const { html, titleId } = renderTextPage(path)
    const doc = parse(html)

    expect(doc.body.textContent!.split(/\s+/).length).toBeGreaterThan(150)
    expect(doc.getElementById(titleId)?.tagName).toBe('H1')
    // It sits inside the Worker's own <main>.
    expect(doc.querySelector('main')).toBeNull()
    // Nothing handles a form before the app takes over.
    expect(Array.from(doc.querySelectorAll('form')).filter((form) => !form.hasAttribute('inert'))).toEqual([])
  })

  it('keeps the unconfirmed support address out of the Contact page, with its form left in', () => {
    const { html } = renderTextPage('/contact')

    expect(html).not.toContain('mailto:')
    expect(html).not.toContain('3dhub')
    const doc = parse(html)
    expect(doc.querySelector('form textarea')).not.toBeNull()
    expect(doc.querySelector('select option[selected]')?.textContent).toBe('Choose an enquiry type')
    expect(doc.body.textContent).toContain('Working Hours')
  })

  it('gives the FAQ its questions and answers as plain text', () => {
    const { questions } = renderTextPage('/faq')

    expect(questions!.length).toBeGreaterThan(10)
    for (const { question, answer } of questions!) {
      expect(question).not.toBe('')
      expect(answer.length).toBeGreaterThan(20)
      expect(`${question}${answer}`).not.toMatch(/<|&[a-z#0-9]+;/i)
    }
  })
})
