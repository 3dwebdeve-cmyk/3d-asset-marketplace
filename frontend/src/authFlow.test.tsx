/** Where each sign-up, sign-in and reset path leaves the visitor, on the real routes. */
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import { apiClient } from './api/client'
import { loadAuthPanels } from './components/auth/loadAuthPanels'
import { rememberSignupReturn } from './lib/signupReturn'
import { useAuthStore } from './store/authStore'
import { useAuthUiStore } from './store/authUiStore'
import {
  createTestQueryClient,
  resetAuthStore,
  resetAuthUiStore,
  resetToastStore,
  testUser,
} from './test/test-utils'

vi.mock('./components/auth/GoogleSignInButton', () => ({
  GoogleSignInButton: ({ onCredential }: { onCredential: (token: string) => void }) => (
    <button type="button" onClick={() => onCredential('google-token')}>
      Continue with Google
    </button>
  ),
}))

const wait = { timeout: 15000 }
const slow = { timeout: 60000 }
let linkSignsIn = false

beforeAll(async () => {
  await loadAuthPanels()
  apiClient.defaults.adapter = async (config) => {
    const url = config.url ?? ''
    const reply = (data: unknown, status = 200) => ({
      data,
      status,
      statusText: 'OK',
      headers: {},
      config,
    })
    const session = { access: 'token', user: testUser }
    if (url.endsWith('/auth/login/') || url.endsWith('/auth/google/')) return reply(session)
    if (url.endsWith('/auth/me/')) return reply(testUser)
    if (url.endsWith('/email-verification/confirm/')) {
      return reply(linkSignsIn ? { detail: 'ok', ...session } : { detail: 'ok' })
    }
    if (url.includes('password-reset')) return reply({ detail: 'Password has been reset.' })
    if (url.endsWith('/auth/change-password/')) return reply('', 204)
    if (url.endsWith('/auth/profile/')) return reply({ ...testUser, avatar: '' })
    // Page content is not under test.
    throw new AxiosError('not mocked', 'ERR_BAD_REQUEST', config, {}, reply({}, 404))
  }
})

beforeEach(() => {
  cleanup()
  resetAuthStore()
  resetAuthUiStore()
  resetToastStore()
  linkSignsIn = false
})

function open(path: string) {
  window.history.pushState({}, '', path)
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <App />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const popup = () => screen.findByTestId('customer-auth-dialog', {}, wait)

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await popup()
  await user.type(within(dialog).getByLabelText('Email ID'), 'test@example.com')
  await user.type(within(dialog).getByLabelText('Password'), 'StrongPass123!')
  await user.click(within(dialog).getByRole('button', { name: /sign in to assethive3d/i }))
}

async function landsOn(path: string) {
  await waitFor(() => {
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(screen.queryByTestId('customer-auth-dialog')).not.toBeInTheDocument()
    expect(window.location.pathname).toBe(path)
  }, wait)
}

describe('signing in', () => {
  it.each(['/about', '/forgot-password'])('header Login on %s goes home', slow, async (path) => {
    const user = open(path)
    await user.click(await screen.findByTestId('customer-login-trigger', {}, wait))
    await signIn(user)
    await landsOn('/')
  })

  it.each(['/forgot-password', '/verify-email/resend'])(
    'Back to sign in on %s goes home',
    slow,
    async (path) => {
      const user = open(path)
      await user.click(await screen.findByRole('button', { name: 'Back to sign in' }, wait))
      await signIn(user)
      await landsOn('/')
    },
  )

  it('typing /login goes home', slow, async () => {
    const user = open('/login')
    await signIn(user)
    await landsOn('/')
  })

  it('Google from the header goes home', slow, async () => {
    const user = open('/about')
    await user.click(await screen.findByTestId('customer-login-trigger', {}, wait))
    await user.click(within(await popup()).getByRole('button', { name: 'Continue with Google' }))
    await landsOn('/')
  })

  it('a page that needs an account is kept', slow, async () => {
    const user = open('/dashboard/orders')
    await signIn(user)
    await landsOn('/dashboard/orders')
  })

  it('signing in to buy keeps the model page', slow, async () => {
    const user = open('/about')
    await screen.findByTestId('customer-login-trigger', {}, wait)
    // What Add to cart, wishlist and reviews do: ask to come back.
    useAuthUiStore.getState().open({ mode: 'login', returnTo: '/about' })
    await signIn(user)
    await landsOn('/about')
  })
})

describe('the email verification link', () => {
  it('signs in and goes home', slow, async () => {
    linkSignsIn = true
    open('/verify-email/abc/def')
    await landsOn('/')
  })

  it('goes back to the model someone signed up to buy', slow, async () => {
    linkSignsIn = true
    rememberSignupReturn('/about')
    open('/verify-email/abc/def')
    await landsOn('/about')
  })

  it('on another device goes home with the sign-in popup', slow, async () => {
    const user = open('/verify-email/abc/def')
    await popup()
    expect(window.location.pathname).toBe('/')
    await signIn(user)
    await landsOn('/')
  })
})

describe('changing the password on the profile page', () => {
  it('signs out, goes home with the sign-in popup, then home', slow, async () => {
    useAuthStore.setState({ accessToken: 'token', user: testUser, isAuthenticated: true })
    const user = open('/profile')
    await user.type(await screen.findByLabelText(/current password/i, {}, wait), 'OldPass123!')
    await user.type(screen.getByLabelText(/^new password$/i), 'NewPass123!')
    await user.type(screen.getByLabelText(/^confirm password$/i), 'NewPass123!')
    await user.click(screen.getByRole('button', { name: /update password/i }))

    await popup()
    expect(window.location.pathname).toBe('/')
    expect(useAuthStore.getState().isAuthenticated).toBe(false)

    await signIn(user)
    await landsOn('/')
  })
})

describe('the password reset link', () => {
  it.each(['/reset-password/abc/def', '/reset-password/abc/def?setup=1'])(
    'goes home with the sign-in popup, then home: %s',
    slow,
    async (path) => {
      const user = open(path)
      await user.type(await screen.findByLabelText('New password', {}, wait), 'StrongPass123!')
      await user.type(screen.getByLabelText('Confirm new password'), 'StrongPass123!')
      await user.click(screen.getByRole('button', { name: /^(reset password|verify and set password)$/i }))
      await popup()
      expect(window.location.pathname).toBe('/')
      await signIn(user)
      await landsOn('/')
    },
  )
})
