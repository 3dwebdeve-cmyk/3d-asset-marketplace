import { describe, expect, it } from 'vitest'

import { getStaticPageSeo, renderPrivateHead, renderSeoHead } from './seo'
import { withTextPage } from './textPages'

const ORIGIN = 'https://shop.test'
const SHELL = '<!doctype html><html><head><meta charset="UTF-8" /><title>x</title>' +
  '<meta name="faq-styles" content="/assets/FaqPage.css" /><meta name="about-styles" content="/assets/About.css" />' +
  '</head><body><div id="root"><main id="page-summary">shell</main></div></body></html>'

const PAGE = { html: '<div class="faq-page"><h1 id="page-summary-title">Frequently asked questions</h1></div>', titleId: 'page-summary-title', questions: [{ question: 'Is it safe?', answer: 'Yes.' }] }

function assets(body: string, status = 200) {
  const asked: string[] = []
  return {
    asked,
    fetch: async (request: Request) => {
      asked.push(request.url)
      return new Response(body, { status })
    },
  }
}

describe('renderPrivateHead', () => {
  it('marks a private page noindex and drops the home page canonical link', () => {
    const html = renderPrivateHead('<html><head><link rel="canonical" href="https://shop.test/" /></head><body></body></html>')

    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />')
    expect(html).not.toContain('canonical')
  })
})

describe('withTextPage', () => {
  const seo = getStaticPageSeo('/faq', ORIGIN)!

  it('puts the page, its stylesheets and its questions into the first HTML', async () => {
    const source = assets(JSON.stringify(PAGE))

    const full = await withTextPage(seo, '/faq', source, ORIGIN)
    const html = renderSeoHead(SHELL, full, { origin: ORIGIN, path: '/faq' })

    expect(source.asked).toEqual([`${ORIGIN}/server-pages/faq.json`])
    expect(html).toContain(PAGE.html)
    expect(html).toContain('data-ssr=""')
    expect(html).toContain('<link rel="stylesheet" crossorigin href="/assets/FaqPage.css">')
    expect(html).not.toContain('/assets/About.css')
    expect(html).toContain('"@type":"FAQPage"')
    expect(html).toContain('"acceptedAnswer":{"@type":"Answer","text":"Yes."}')
    expect(html).toContain('"@type":"BreadcrumbList"')
    expect(html).toContain('"name":"Help & FAQ"')
  })

  it('keeps the breadcrumbs, as a plain web page, when the questions cannot be read', () => {
    const data = JSON.stringify(seo.structuredData)

    expect(data).toContain('"@type":"WebPage"')
    expect(data).not.toContain('FAQPage')
    expect(data).toContain('"@type":"BreadcrumbList"')
  })

  it.each([
    ['the file is missing and the app shell comes back', assets(SHELL)],
    ['the request fails', assets('', 500)],
  ])('keeps the heading and intro when %s', async (_name, source) => {
    expect(await withTextPage(seo, '/faq', source, ORIGIN)).toBe(seo)
  })

  it('puts a guide article in, from its own file', async () => {
    const source = assets(JSON.stringify(PAGE))
    const guide = { ...seo, title: 'Guide' }

    const full = await withTextPage(guide, '/guides/glb-vs-fbx-vs-obj', source, ORIGIN)

    expect(source.asked).toEqual([`${ORIGIN}/server-pages/guide-glb-vs-fbx-vs-obj.json`])
    expect(full.appPage?.styles).toBe('guide')
    expect(full.serverRendered).toBe(true)
  })

  it('uses the plugin hub and /sales empty states only when their list is empty', async () => {
    const plugins = getStaticPageSeo('/plugins', ORIGIN)!
    const source = assets(JSON.stringify(PAGE))

    expect(await withTextPage(plugins, '/plugins', source, ORIGIN)).toBe(plugins)
    expect(source.asked).toEqual([])

    const empty = await withTextPage({ ...plugins, catalogEmpty: true }, '/plugins', source, ORIGIN)
    expect(source.asked).toEqual([`${ORIGIN}/server-pages/plugins-empty.json`])
    expect(empty.appPage?.styles).toBe('plugins')
    expect(empty.serverRendered).toBe(true)
  })

  it('reads nothing for any other page', async () => {
    const source = assets(JSON.stringify(PAGE))
    const home = getStaticPageSeo('/', ORIGIN)!

    expect(await withTextPage(home, '/', source, ORIGIN)).toBe(home)
    expect(source.asked).toEqual([])
  })
})
