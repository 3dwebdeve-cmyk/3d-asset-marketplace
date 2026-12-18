import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as authApi from '../../api/authApi'
import { useAuthStore } from '../../store/authStore'
import { createTestQueryClient, resetAuthStore, resetToastStore, testUser } from '../../test/test-utils'
import { SeoLoginPage } from './SeoLoginPage'

vi.mock('../../api/authApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/authApi')>('../../api/authApi')
  return {
    ...actual,
    adminLoginUser: vi.fn(),
    adminMfaSetup: vi.fn(),
    adminMfaConfirm: vi.fn(),
    adminMfaVerify: vi.fn(),
  }
})

const seoUser = { ...testUser, role: 'SEO Editor', email: 'seo@example.com' }

function renderSeoLogin() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/console/seo/login']}>
        <Routes>
          <Route path="/console/seo/login" element={<SeoLoginPage />} />
          <Route path="/console/seo" element={<div>SEO Home</div>} />
          <Route path="/dashboard" element={<div>Customer Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function submitPassword(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/email address/i), 'seo@example.com')
  await user.type(screen.getByLabelText(/^password$/i), 'StrongPass123!')
  await user.click(screen.getByRole('button', { name: /sign in/i }))
}

function apiError(status: number, data: unknown): AxiosError {
  const error = new AxiosError('Request failed')
  error.response = { status, data, statusText: '', headers: {}, config: {} } as AxiosResponse
  return error
}

beforeEach(() => {
  resetAuthStore()
  resetToastStore()
  vi.clearAllMocks()
})

describe('SeoLoginPage', () => {
  it('speaks of the SEO console only', () => {
    renderSeoLogin()

    expect(screen.getByText('SEO console')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /^sign in$/i })).toBeInTheDocument()
    expect(document.body.textContent?.toLowerCase()).not.toContain('admin')
  })

  it('signs in through the SEO endpoints with the authenticator code', async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.adminLoginUser).mockResolvedValue({
      mfa_required: true,
      setup_required: false,
      mfa_token: 'mfa-token',
    })
    vi.mocked(authApi.adminMfaVerify).mockResolvedValue({ access: 'access-token', user: seoUser })

    renderSeoLogin()
    await submitPassword(user)

    expect(vi.mocked(authApi.adminLoginUser).mock.calls[0]?.[1]).toBe('seo')
    expect(await screen.findByRole('heading', { name: /two-factor sign-in/i })).toBeInTheDocument()
    expect(document.body.textContent?.toLowerCase()).not.toContain('administrator')

    await user.type(screen.getByLabelText(/6-digit code/i), '123456')
    await user.click(screen.getByRole('button', { name: /^verify$/i }))

    await waitFor(() => expect(screen.getByText('SEO Home')).toBeInTheDocument())
    expect(authApi.adminMfaVerify).toHaveBeenCalledWith(
      { mfa_token: 'mfa-token', remember_me: false, code: '123456' },
      'seo',
    )
    expect(useAuthStore.getState().user?.role).toBe('SEO Editor')
  })

  it('first sign-in sets up the authenticator through the SEO endpoints', async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.adminLoginUser).mockResolvedValue({
      mfa_required: true,
      setup_required: true,
      mfa_token: 'mfa-token',
    })
    vi.mocked(authApi.adminMfaSetup).mockResolvedValue({
      secret: 'JBSWY3DPEHPK3PXP',
      otpauth_uri: 'otpauth://totp/x',
    })

    renderSeoLogin()
    await submitPassword(user)

    expect(await screen.findByText(/we sent a setup code to your email address/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/setup code from your email/i), 'ABCD2345')
    await user.click(screen.getByRole('button', { name: /continue/i }))

    expect(authApi.adminMfaSetup).toHaveBeenCalledWith('mfa-token', 'ABCD2345', 'seo')
    expect(await screen.findByText(/SEO console accounts need a code/i)).toBeInTheDocument()
  })

  it('explains the office network when the lock refuses the sign-in', async () => {
    const user = userEvent.setup()
    vi.mocked(authApi.adminLoginUser).mockRejectedValue(apiError(403, '<h1>403 Forbidden</h1>'))

    renderSeoLogin()
    await submitPassword(user)

    expect(
      await screen.findByText(/the seo console works from the office network/i),
    ).toBeInTheDocument()
  })

  it('sends a signed-in SEO Editor straight to the SEO console', () => {
    useAuthStore.setState({ accessToken: 'access-token', user: seoUser, isAuthenticated: true })

    renderSeoLogin()

    expect(screen.getByText('SEO Home')).toBeInTheDocument()
  })

  it('sends a signed-in customer to their dashboard', () => {
    useAuthStore.setState({ accessToken: 'access-token', user: testUser, isAuthenticated: true })

    renderSeoLogin()

    expect(screen.getByText('Customer Dashboard')).toBeInTheDocument()
  })
})
