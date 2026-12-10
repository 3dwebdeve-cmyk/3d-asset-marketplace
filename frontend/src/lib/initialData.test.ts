import { afterEach, describe, expect, it } from 'vitest'

import { initialDataTime, initialProduct, initialRelated, resetInitialData } from './initialData'

function serve(json: string) {
  const script = document.createElement('script')
  script.id = 'initial-data'
  script.type = 'application/json'
  script.textContent = json
  document.body.appendChild(script)
}

afterEach(() => {
  document.getElementById('initial-data')?.remove()
  resetInitialData()
})

describe('data served with the page', () => {
  it('gives the product only to the page it was served for', () => {
    serve(JSON.stringify({ product: { id: 'p1', slug: 'oak-chair' }, related: { results: [] } }))
    expect(initialProduct('oak-chair')?.id).toBe('p1')
    expect(initialProduct('pine-chair')).toBeUndefined()
    expect(initialRelated('p1')).toEqual({ results: [] })
    expect(initialRelated('p2')).toBeUndefined()
    expect(initialDataTime()).toBeGreaterThan(0)
  })

  it('gives nothing when the page came without data or with broken data', () => {
    expect(initialProduct('oak-chair')).toBeUndefined()
    resetInitialData()
    serve('{not json')
    expect(initialProduct('oak-chair')).toBeUndefined()
  })
})
