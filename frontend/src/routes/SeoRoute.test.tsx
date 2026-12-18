import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as authApi from '../api/authApi'
import { useAuthStore } from '../store/authStore'
import { createTestQueryClient, resetAuthStore, testUser } from '../test/test-utils'
import { AdminRoute } from './AdminRoute'
import { SeoRoute } from './SeoRoute'

vi.mock('../api/authApi', async () => {
  const actual = await vi.importActual<typeof import('../api/authApi')>('../api/authApi')
  return {
    ...actual,
    getAdminCurrentUser: vi.fn(),
    getSeoCurrentUser: vi.fn(),
    logoutUser: vi.fn().mockResolvedValue(undefined),
  }
})

const seoUser = { ...testUser, role: 'SEO Editor', email: 'seo@example.com', full_name: 'Sam Seo' }
const adminUser = { ...testUser, role: 'Administrator', email: 'admin@example.com' }

function renderConsoles(initialEntry: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/console/login" element={<div>Admin Login Page</div>} />
          <Route path="/console/seo/login" element={<div>SEO Login Page</div>} />
          <Route path="/dashboard" element={<div>Customer Dashboard</div>} />
          <Route element={<SeoRoute />}>
            <Route path="/console/seo" element={<div>SEO Home</div>} />
          </Route>
          <Route element={<AdminRoute />}>
            <Route path="/console" element={<div>Admin Dashboard</div>} />
            <Route path="/console/orders" element={<div>Admin Orders</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function signInAs(user: typeof testUser) {
  useAuthStore.setState({ accessToken: 'access-token', user, isAuthenticated: true })
}

beforeEach(() => {
  resetAuthStore()
  vi.clearAllMocks()
  vi.mocked(authApi.getSeoCurrentUser).mockResolvedValue(seoUser)
  vi.mocked(authApi.getAdminCurrentUser).mockResolvedValue(adminUser)
})

describe('SeoRoute', () => {
  it('sends visitors to the SEO sign-in', () => {
    renderConsoles('/console/seo')

    expect(screen.getByText('SEO Login Page')).toBeInTheDocument()
  })

  it('sends customers to their dashboard', () => {
    signInAs(testUser)

    renderConsoles('/console/seo')

    expect(screen.getByText('Customer Dashboard')).toBeInTheDocument()
  })

  it('opens the SEO console for an SEO Editor, with no admin link', async () => {
    signInAs(seoUser)

    renderConsoles('/console/seo')

    expect(await screen.findByText('SEO Home')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: /seo console sections/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /admin console/i })).not.toBeInTheDocument()
    expect(document.body.textContent?.toLowerCase()).not.toContain('admin')
  })

  it('opens the SEO console for an administrator, with a way back to admin', async () => {
    signInAs(adminUser)
    vi.mocked(authApi.getSeoCurrentUser).mockResolvedValue(adminUser)

    renderConsoles('/console/seo')

    expect(await screen.findByText('SEO Home')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /admin console/i })).toHaveAttribute('href', '/console')
  })

  it('explains the office network and keeps the session when the lock answers 403', async () => {
    signInAs(seoUser)
    const error = new AxiosError('Forbidden')
    error.response = { status: 403, data: '', statusText: '', headers: {}, config: {} } as AxiosResponse
    vi.mocked(authApi.getSeoCurrentUser).mockRejectedValue(error)

    renderConsoles('/console/seo')

    expect(
      await screen.findByText(/the seo console works from the office network/i),
    ).toBeInTheDocument()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })
})

describe('AdminRoute for an SEO Editor', () => {
  it.each(['/console', '/console/orders'])('sends %s back to the SEO console', async (path) => {
    signInAs(seoUser)

    renderConsoles(path)

    expect(await screen.findByText('SEO Home')).toBeInTheDocument()
    expect(screen.queryByText(/admin (dashboard|orders)/i)).not.toBeInTheDocument()
    expect(authApi.getAdminCurrentUser).not.toHaveBeenCalled()
  })
})
