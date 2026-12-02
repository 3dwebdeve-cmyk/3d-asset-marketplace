import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as authApi from '../api/authApi'
import { useAuthStore } from '../store/authStore'
import { useToastStore } from '../store/toastStore'
import { createTestQueryClient, resetAuthStore, resetToastStore, testUser } from '../test/test-utils'
import { useSignOut } from './useSignOut'

vi.mock('../api/authApi', async () => {
  const actual = await vi.importActual<typeof import('../api/authApi')>('../api/authApi')
  return { ...actual, logoutUser: vi.fn() }
})

function renderSignOut() {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(['admin', 'orders'], ['private order'])
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  )
  return { queryClient, ...renderHook(() => useSignOut('/console/login'), { wrapper }) }
}

beforeEach(() => {
  resetAuthStore()
  resetToastStore()
  useAuthStore.getState().setSession({ access: 'access-token', user: testUser })
})

afterEach(() => {
  vi.mocked(authApi.logoutUser).mockReset()
})

describe('useSignOut', () => {
  it('clears this browser before the server answers', () => {
    // The server never answers, as when the tab is closed straight after the click.
    vi.mocked(authApi.logoutUser).mockReturnValue(new Promise(() => {}))
    const { result, queryClient } = renderSignOut()

    act(() => result.current())

    const state = useAuthStore.getState()
    expect(state.isAuthenticated).toBe(false)
    expect(state.accessToken).toBeNull()
    // The next visit must not quietly restore the session from the cookie.
    expect(state.sessionHint).toBe(false)
    expect(JSON.parse(localStorage.getItem('auth-storage') ?? '{}').state.sessionHint).toBe(false)
    expect(queryClient.getQueryData(['admin', 'orders'])).toBeUndefined()
    // The server still learns which session to end.
    expect(authApi.logoutUser).toHaveBeenCalledWith('access-token')
  })

  it('says so when the server did not confirm, but stays signed out here', async () => {
    vi.mocked(authApi.logoutUser).mockRejectedValue(new Error('offline'))
    const { result } = renderSignOut()

    act(() => result.current())

    await waitFor(() => {
      expect(
        useToastStore.getState().toasts.some((toast) => /did not confirm/i.test(String(toast.message))),
      ).toBe(true)
    })
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })
})
