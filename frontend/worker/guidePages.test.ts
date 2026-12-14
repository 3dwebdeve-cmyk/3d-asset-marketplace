import { describe, expect, it } from 'vitest'

import { GUIDES } from '../src/lib/guides'
import { resolveGuideSeo } from './guidePages'

const origin = 'https://assethive3d.com'

describe('guide pages from the Worker', () => {
  it('put the whole article in the first HTML, escaped, with one structured-data graph', () => {
    const guide = GUIDES[0]
    const page = resolveGuideSeo(`/guides/${guide.slug}`, origin)!
    expect(page.status).toBe(200)
    expect(page.heading).toBe(guide.h1)
    expect(page.canonicalPath).toBe(`/guides/${guide.slug}`)
    for (const section of guide.sections) expect(page.content).toContain(`<h2>${section.heading}</h2>`)
    expect(page.content).toContain(guide.intro)
    expect(page.breadcrumbs?.map((crumb) => crumb.path)).toEqual(['/', '/guides', `/guides/${guide.slug}`])
    expect(JSON.stringify(page.structuredData)).toContain('"Article"')
  })

  it('list every guide on the hub with a link to each', () => {
    const page = resolveGuideSeo('/guides', origin)!
    expect(page.status).toBe(200)
    for (const guide of GUIDES) expect(page.content).toContain(`href="/guides/${guide.slug}"`)
  })

  it('answer 404 for a guide that does not exist or is spelled another way, and ignore other paths', () => {
    expect(resolveGuideSeo('/guides/nothing-here', origin)?.status).toBe(404)
    expect(resolveGuideSeo(`/guides/${GUIDES[0].slug.toUpperCase()}`, origin)?.status).toBe(404)
    expect(resolveGuideSeo('/faq', origin)).toBeUndefined()
    expect(resolveGuideSeo('/guides/a/b', origin)).toBeUndefined()
  })
})
