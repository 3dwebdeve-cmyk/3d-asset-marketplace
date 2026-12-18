import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as seoApi from '../../api/seoApi'
import { useToastStore } from '../../store/toastStore'
import { createTestQueryClient, resetToastStore } from '../../test/test-utils'
import type { SeoPageDetail, SeoPageList, SeoPageVersion, SeoTagValues } from '../../types/seo'
import { SeoPageEditPage } from './SeoPageEditPage'
import { SeoPagesPage } from './SeoPagesPage'

vi.mock('../../api/seoApi', () => ({
  listSeoPages: vi.fn(),
  getSeoPage: vi.fn(),
  saveSeoPage: vi.fn(),
  getSeoPageHistory: vi.fn(),
  restoreSeoPageVersion: vi.fn(),
}))

const EMPTY: SeoTagValues = {
  title: '', description: '', keywords: [], og_title: '', og_description: '', og_image: '', og_image_alt: '',
  noindex: false, canonical_path: '',
}

function detail(path: string, override: Partial<SeoTagValues> | null = null, keyPage = false): SeoPageDetail {
  return {
    page: { path, name: path === '/' ? 'Home' : 'About', group: 'Site pages' },
    key_page: keyPage,
    site_origin: 'https://assethive3d.com',
    override: override ? { ...EMPTY, ...override, updated_at: '2026-12-18T10:00:00Z', updated_by_name: 'Sam Seo' } : null,
  }
}

function apiError(status: number, data: unknown): AxiosError {
  const error = new AxiosError('Request failed')
  error.response = { status, data, statusText: '', headers: {}, config: {} } as AxiosResponse
  return error
}

const toasted = (text: string) => useToastStore.getState().toasts.some((toast) => toast.message === text)

function renderAt(entry: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/console/seo/pages" element={<SeoPagesPage />} />
          <Route path="/console/seo/pages/edit" element={<SeoPageEditPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  resetToastStore()
  vi.mocked(seoApi.getSeoPageHistory).mockResolvedValue([])
})

describe('SEO page list', () => {
  it('lists pages with their status and links each to its editor', async () => {
    const list: SeoPageList = {
      count: 2,
      groups: ['Site pages', 'Guides', 'Blog', 'Categories', '3D models', 'Plugins'],
      noindex_count: 1,
      results: [
        { path: '/about', name: 'About', group: 'Site pages', edited: true, noindex: true, canonical_path: '', redirected: false, updated_at: '2026-12-18T10:00:00Z', updated_by_name: 'Sam Seo' },
        { path: '/contact', name: 'Contact', group: 'Site pages', edited: false, noindex: false, canonical_path: '', redirected: false, updated_at: null, updated_by_name: '' },
      ],
    }
    vi.mocked(seoApi.listSeoPages).mockResolvedValue(list)
    renderAt('/console/seo/pages')

    const about = await screen.findByRole('link', { name: 'About' })
    expect(about).toHaveAttribute('href', '/console/seo/pages/edit?path=%2Fabout')
    const row = about.closest('tr')!
    expect(within(row).getByText('Edited')).toBeInTheDocument()
    expect(within(row).getByText('Noindex')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Noindex pages (1)' })).toBeInTheDocument()
  })

  it('asks the server for the chosen filter', async () => {
    vi.mocked(seoApi.listSeoPages).mockResolvedValue({ count: 0, results: [], groups: [], noindex_count: 0 })
    const user = userEvent.setup()
    renderAt('/console/seo/pages')
    await screen.findByText('No pages match.')
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'noindex')
    await waitFor(() => expect(seoApi.listSeoPages).toHaveBeenLastCalledWith(expect.objectContaining({ filter: 'noindex', page: 1 })))
  })
})

describe('SEO page editor', () => {
  it('shows the built-in text as placeholders and saves what was typed', async () => {
    vi.mocked(seoApi.getSeoPage).mockResolvedValue(detail('/about'))
    vi.mocked(seoApi.saveSeoPage).mockResolvedValue({ ...detail('/about', { title: 'Our studio | AssetHive3D' }), changed: true })
    const user = userEvent.setup()
    renderAt('/console/seo/pages/edit?path=%2Fabout')

    const title = await screen.findByLabelText('SEO title')
    await waitFor(() => expect(title).toHaveAttribute('placeholder', 'About the Studio | AssetHive3D'))
    await user.type(title, 'Our studio | AssetHive3D')
    await user.type(screen.getByLabelText('Keywords'), 'studio{Enter}Studio,furniture{Enter}')
    expect(screen.getByText('24 / 60')).toBeInTheDocument()
    expect(within(screen.getByLabelText('Google preview')).getByText('Our studio | AssetHive3D')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(seoApi.saveSeoPage).toHaveBeenCalledWith({
      ...EMPTY, path: '/about', title: 'Our studio | AssetHive3D', keywords: ['studio', 'furniture'],
    }))
    await waitFor(() => expect(toasted('Saved. The live page shows the change within a few seconds.')).toBe(true))
  })

  it('needs the typed word before a key page can be saved as noindex', async () => {
    vi.mocked(seoApi.getSeoPage).mockResolvedValue(detail('/', null, true))
    vi.mocked(seoApi.saveSeoPage).mockResolvedValue({ ...detail('/', { noindex: true }, true), changed: true })
    const user = userEvent.setup()
    renderAt('/console/seo/pages/edit?path=%2F')

    await user.click(await screen.findByRole('checkbox', { name: /noindex/i }))
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(within(screen.getByLabelText('Google preview')).getByText(/Google will not list this page/)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/Type “noindex” to confirm/), 'noindex')
    expect(save).toBeEnabled()
    await user.click(save)
    await waitFor(() => expect(seoApi.saveSeoPage).toHaveBeenCalledWith(expect.objectContaining({ path: '/', noindex: true, confirm_noindex: 'noindex' })))
  })

  it('shows the server message under the field it refused', async () => {
    vi.mocked(seoApi.getSeoPage).mockResolvedValue(detail('/about'))
    vi.mocked(seoApi.saveSeoPage).mockRejectedValue(apiError(400, {
      detail: 'bad', code: 'invalid', errors: { canonical_path: 'The canonical URL must be a public page on this site.' },
    }))
    const user = userEvent.setup()
    renderAt('/console/seo/pages/edit?path=%2Fabout')

    await user.type(await screen.findByLabelText('Canonical URL'), '/nope')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The canonical URL must be a public page on this site.')).toBeInTheDocument()
    expect(screen.getByText('Please check the fields marked below.')).toBeInTheDocument()
  })

  it('lists earlier saves and restores one after a second click', async () => {
    const versions: SeoPageVersion[] = [
      { id: 'v2', action: 'save', values: { ...EMPTY, title: 'Second' }, saved_by_name: 'Sam Seo', created_at: '2026-12-18T10:00:00Z' },
      { id: 'v1', action: 'save', values: { ...EMPTY, title: 'First', noindex: true }, saved_by_name: 'Hana', created_at: '2026-12-17T10:00:00Z' },
    ]
    vi.mocked(seoApi.getSeoPage).mockResolvedValue(detail('/about', { title: 'Second' }))
    vi.mocked(seoApi.getSeoPageHistory).mockResolvedValue(versions)
    vi.mocked(seoApi.restoreSeoPageVersion).mockResolvedValue({ ...detail('/about', { title: 'First', noindex: true }), changed: true })
    const user = userEvent.setup()
    renderAt('/console/seo/pages/edit?path=%2Fabout')

    expect(await screen.findByText('Set: title, noindex')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Restore' })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Restore' }))
    await user.click(screen.getByRole('button', { name: 'Confirm restore' }))
    await waitFor(() => expect(seoApi.restoreSeoPageVersion).toHaveBeenCalledWith('v1', undefined))
    await waitFor(() => expect(toasted('Restored. The live page shows it within a few seconds.')).toBe(true))
  })

  it('asks for a page when none is given', () => {
    renderAt('/console/seo/pages/edit')
    expect(screen.getByText('Choose a page from the list.')).toBeInTheDocument()
  })
})
