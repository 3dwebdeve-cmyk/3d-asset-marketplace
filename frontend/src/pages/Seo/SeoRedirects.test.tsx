import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as seoApi from '../../api/seoApi'
import { useToastStore } from '../../store/toastStore'
import { createTestQueryClient, resetToastStore } from '../../test/test-utils'
import type { SeoRedirect, SeoRedirectVersion } from '../../types/seo'
import { SeoRedirectsPage } from './SeoRedirectsPage'

vi.mock('../../api/seoApi', () => ({
  listSeoRedirects: vi.fn(),
  createSeoRedirect: vi.fn(),
  updateSeoRedirect: vi.fn(),
  deleteSeoRedirect: vi.fn(),
  listSeoRedirectHistory: vi.fn(),
  restoreSeoRedirectVersion: vi.fn(),
}))

function rule(overrides: Partial<SeoRedirect> = {}): SeoRedirect {
  return {
    id: 'r1', from_path: '/old-page', to_path: '/faq', is_active: true,
    created_at: '2026-12-18T10:00:00Z', created_by_name: 'Rae Redirect',
    updated_at: '2026-12-18T10:00:00Z', updated_by_name: 'Rae Redirect',
    last_used_at: null, live_page: false,
    ...overrides,
  }
}

const VERSION: SeoRedirectVersion = {
  id: 'v1', redirect_id: 'r1', action: 'delete',
  values: { from_path: '/gone', to_path: '/about', is_active: true },
  saved_by_name: 'Rae Redirect', created_at: '2026-12-18T09:00:00Z',
}

function apiError(status: number, data: unknown): AxiosError {
  const error = new AxiosError('Request failed')
  error.response = { status, data, statusText: '', headers: {}, config: {} } as AxiosResponse
  return error
}

const toasted = (text: string) => useToastStore.getState().toasts.some((toast) => toast.message === text)

function renderPage() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/console/seo/redirects']}>
        <Routes>
          <Route path="/console/seo/redirects" element={<SeoRedirectsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  resetToastStore()
  vi.mocked(seoApi.listSeoRedirects).mockResolvedValue({ count: 1, results: [rule()], active_count: 1 })
  vi.mocked(seoApi.listSeoRedirectHistory).mockResolvedValue({ count: 1, results: [VERSION] })
})

describe('SeoRedirectsPage', () => {
  it('lists the rules and their history', async () => {
    renderPage()
    expect(await screen.findByText('/old-page')).toBeInTheDocument()
    expect(screen.getByText('Never')).toBeInTheDocument()
    expect(screen.getByText('1 rules · 1 on')).toBeInTheDocument()
    expect(await screen.findByText('Deleted: /gone → /about')).toBeInTheDocument()
  })

  it('adds a rule', async () => {
    vi.mocked(seoApi.createSeoRedirect).mockResolvedValue(rule({ id: 'r2', from_path: '/test-old' }))
    renderPage()
    await userEvent.type(screen.getByLabelText('From (old address)'), '/test-old')
    await userEvent.type(screen.getByLabelText('To (new address)'), '/faq')
    await userEvent.click(screen.getByRole('button', { name: 'Add redirect' }))
    await waitFor(() => expect(seoApi.createSeoRedirect).toHaveBeenCalledWith({ from_path: '/test-old', to_path: '/faq', is_active: true }))
    await waitFor(() => expect(toasted('Saved. The redirect works within a few seconds.')).toBe(true))
  })

  it('shows field errors from the server', async () => {
    vi.mocked(seoApi.createSeoRedirect).mockRejectedValue(apiError(400, { code: 'loop', errors: { to_path: 'This would send visitors in a circle back to where they started.' } }))
    renderPage()
    await userEvent.type(screen.getByLabelText('From (old address)'), '/a')
    await userEvent.type(screen.getByLabelText('To (new address)'), '/b')
    await userEvent.click(screen.getByRole('button', { name: 'Add redirect' }))
    expect(await screen.findByText('This would send visitors in a circle back to where they started.')).toBeInTheDocument()
  })

  it('asks once more before redirecting a page that works today', async () => {
    vi.mocked(seoApi.createSeoRedirect)
      .mockRejectedValueOnce(apiError(400, { code: 'live_page', errors: { from_path: 'This page works today.' } }))
      .mockResolvedValueOnce(rule({ from_path: '/contact', live_page: true }))
    renderPage()
    await userEvent.type(screen.getByLabelText('From (old address)'), '/contact')
    await userEvent.type(screen.getByLabelText('To (new address)'), '/faq')
    await userEvent.click(screen.getByRole('button', { name: 'Add redirect' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Save anyway' }))
    await waitFor(() => expect(seoApi.createSeoRedirect).toHaveBeenLastCalledWith({ from_path: '/contact', to_path: '/faq', is_active: true, confirm_live_page: true }))
  })

  it('switches a rule off and deletes it after confirming', async () => {
    vi.mocked(seoApi.updateSeoRedirect).mockResolvedValue(rule({ is_active: false }))
    vi.mocked(seoApi.deleteSeoRedirect).mockResolvedValue()
    renderPage()
    const row = (await screen.findByText('/old-page')).closest('tr') as HTMLElement
    await userEvent.click(within(row).getByRole('button', { name: 'Switch off' }))
    await waitFor(() => expect(seoApi.updateSeoRedirect).toHaveBeenCalledWith('r1', { is_active: false, confirm_live_page: true }))
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(row).getByRole('button', { name: 'Confirm delete' }))
    await waitFor(() => expect(seoApi.deleteSeoRedirect).toHaveBeenCalledWith('r1'))
  })

  it('edits a rule in the form', async () => {
    vi.mocked(seoApi.updateSeoRedirect).mockResolvedValue(rule({ to_path: '/about' }))
    renderPage()
    const row = (await screen.findByText('/old-page')).closest('tr') as HTMLElement
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    const to = screen.getByLabelText('To (new address)')
    await userEvent.clear(to)
    await userEvent.type(to, '/about')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(seoApi.updateSeoRedirect).toHaveBeenCalledWith('r1', { from_path: '/old-page', to_path: '/about', is_active: true }))
  })

  it('restores a deleted rule from the history after confirming', async () => {
    vi.mocked(seoApi.restoreSeoRedirectVersion).mockResolvedValue(rule({ from_path: '/gone', to_path: '/about' }))
    renderPage()
    const item = (await screen.findByText('Deleted: /gone → /about')).closest('li') as HTMLElement
    await userEvent.click(within(item).getByRole('button', { name: 'Restore' }))
    await userEvent.click(within(item).getByRole('button', { name: 'Confirm restore' }))
    await waitFor(() => expect(seoApi.restoreSeoRedirectVersion).toHaveBeenCalledWith('v1', false))
    await waitFor(() => expect(toasted('Restored. The redirect works within a few seconds.')).toBe(true))
  })
})
