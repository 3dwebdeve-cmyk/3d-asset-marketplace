import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetSeoOverrideStoreForTests } from '../lib/seoOverrideStore'
import { useDocumentSeo } from './useDocumentSeo'

const meta = (selector: string) => document.head.querySelector(selector)

function serve(path: string, values: unknown) {
  const script = document.createElement('script')
  script.id = 'seo-override'
  script.type = 'application/json'
  script.textContent = JSON.stringify({ path, values })
  document.body.appendChild(script)
}

beforeEach(() => {
  vi.stubEnv('VITE_SITE_URL', 'https://assethive3d.com')
  document.head.innerHTML = '<meta name="description" content="Default description" />'
  document.body.innerHTML = ''
  resetSeoOverrideStoreForTests()
  window.history.replaceState(null, '', '/about')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('useDocumentSeo with tags saved in the SEO console', () => {
  it('uses the served page tags at once, without a request', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    serve('/about', { title: 'Saved title | AssetHive3D', description: 'Saved description.', noindex: true, canonical_path: '/faq' })

    renderHook(() => useDocumentSeo({ title: 'Built-in | AssetHive3D', description: 'Built-in description.' }))

    expect(document.title).toBe('Saved title | AssetHive3D')
    expect(meta('meta[name="description"]')).toHaveAttribute('content', 'Saved description.')
    expect(meta('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow')
    expect(meta('link[rel="canonical"]')).toHaveAttribute('href', 'https://assethive3d.com/faq')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('keeps the built-in tags when the served page has none saved', () => {
    vi.stubGlobal('fetch', vi.fn())
    serve('/about', null)
    renderHook(() => useDocumentSeo({ title: 'Built-in | AssetHive3D', description: 'Built-in description.' }))
    expect(document.title).toBe('Built-in | AssetHive3D')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reads the public list once for another page, then applies its tags', async () => {
    serve('/', null)
    const fetchSpy = vi.fn(async () => Response.json({ pages: { '/about': { title: 'From the list | AssetHive3D' } } }))
    vi.stubGlobal('fetch', fetchSpy)

    renderHook(() => useDocumentSeo({ title: 'Built-in | AssetHive3D' }))
    expect(document.title).toBe('Built-in | AssetHive3D')
    await waitFor(() => expect(document.title).toBe('From the list | AssetHive3D'))
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String((fetchSpy.mock.calls[0] as unknown[])[0])).toContain('/api/v1/page-seo/')

    await act(async () => {
      renderHook(() => useDocumentSeo({ title: 'Another | AssetHive3D' }))
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('leaves a later catalog page on its own tags', () => {
    vi.stubGlobal('fetch', vi.fn())
    window.history.replaceState(null, '', '/3d-models?page=2')
    serve('/3d-models', { title: 'Saved | AssetHive3D' })
    renderHook(() => useDocumentSeo({ title: '3D Models - Page 2 | AssetHive3D' }))
    expect(document.title).toBe('3D Models - Page 2 | AssetHive3D')
  })
})
