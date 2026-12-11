import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, type AxiosResponse } from 'axios'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getCurrentUser, refreshAccessToken } from '../api/authApi'
import { toast } from '../lib/toast'
import { useAuthStore } from '../store/authStore'
import {
  createTestQueryClient,
  resetAuthStore,
  resetToastStore,
  testUser,
} from '../test/test-utils'
import { useSessionBootstrap } from './useSessionBootstrap'

vi.mock('../api/authApi', () => ({
  getCurrentUser: vi.fn(),
  refreshAccessToken: vi.fn(),
}))

vi.mock('../lib/toast', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
    clear: vi.fn(),
  },
}))

const mockedGetCurrentUser = vi.mocked(getCurrentUser)
const mockedRefreshAccessToken = vi.mocked(refreshAccessToken)
const mockedToastError = vi.mocked(toast.error)

function createWrapper() {
  const queryClient = createTestQueryClient()
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

beforeEach(() => {
  resetAuthStore()
  resetToastStore()
  vi.clearAllMocks()
  mockedRefreshAccessToken.mockRejectedValue(new Error('no cookie'))
  // These tests are about a browser where someone signed in before.
  useAuthStore.setState({ sessionHint: true })
})

describe('useSessionBootstrap', () => {
  it('is ready as guest when silent refresh finds no cookie', async () => {
    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))
    expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(1)
    expect(mockedGetCurrentUser).not.toHaveBeenCalled()
  })

  it('skips the refresh request when nobody has signed in on this browser', async () => {
    useAuthStore.setState({ sessionHint: false })

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    // A guest never had a refresh cookie, so asking would only be a failing request.
    await waitFor(() => expect(result.current).toBe(true))
    expect(mockedRefreshAccessToken).not.toHaveBeenCalled()
    expect(mockedGetCurrentUser).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('forgets the hint when the refresh finds no session, so the next visit does not ask', async () => {
    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))
    expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().sessionHint).toBe(false)
    expect(JSON.parse(localStorage.getItem('auth-storage') ?? '{}').state.sessionHint).toBe(false)
  })

  it('keeps the hint when the refresh fails because the network is down', async () => {
    mockedRefreshAccessToken.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'))

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    // The cookie may still be valid, so the next visit must try again.
    expect(useAuthStore.getState().sessionHint).toBe(true)
  })

  it('keeps the hint when the refresh fails with a server error', async () => {
    mockedRefreshAccessToken.mockRejectedValue(
      new AxiosError('Bad Gateway', 'ERR_BAD_RESPONSE', undefined, undefined, {
        status: 502,
      } as AxiosResponse),
    )

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))
    expect(useAuthStore.getState().sessionHint).toBe(true)
  })

  it('forgets the hint when the server rejects the refresh cookie', async () => {
    mockedRefreshAccessToken.mockRejectedValue(
      new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 401,
      } as AxiosResponse),
    )

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))
    expect(useAuthStore.getState().sessionHint).toBe(false)
  })

  describe('when the refresh limit answers 429', () => {
    function rateLimited(retryAfter?: string) {
      return new AxiosError('Too Many Requests', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 429,
        headers: retryAfter ? { 'retry-after': retryAfter } : {},
      } as AxiosResponse)
    }

    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('waits as long as Retry-After asks, then restores the session', async () => {
      mockedRefreshAccessToken
        .mockRejectedValueOnce(rateLimited('2'))
        .mockResolvedValueOnce({ access: 'after-limit' })
      mockedGetCurrentUser.mockResolvedValue(testUser)

      const { result } = renderHook(() => useSessionBootstrap(), { wrapper: createWrapper() })

      await act(async () => { await vi.advanceTimersByTimeAsync(1999) })
      expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(2)
      await act(async () => { await vi.advanceTimersByTimeAsync(100) })
      expect(result.current).toBe(true)
      // A rate-limited refresh is not a signed-out visitor (the e2e admin was sent to the login page).
      expect(useAuthStore.getState().accessToken).toBe('after-limit')
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
    })

    it('waits 5 seconds when the browser cannot read Retry-After (API on another address)', async () => {
      mockedRefreshAccessToken
        .mockRejectedValueOnce(rateLimited())
        .mockResolvedValueOnce({ access: 'after-limit' })
      mockedGetCurrentUser.mockResolvedValue(testUser)

      renderHook(() => useSessionBootstrap(), { wrapper: createWrapper() })

      await act(async () => { await vi.advanceTimersByTimeAsync(4999) })
      expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(2)
    })

    it('keeps the hint when the limit lasts, so the next page tries again', async () => {
      mockedRefreshAccessToken.mockRejectedValue(rateLimited('600'))

      const { result } = renderHook(() => useSessionBootstrap(), { wrapper: createWrapper() })

      // Each wait is cut to 15 seconds; three waits, then the page stops asking.
      await act(async () => { await vi.advanceTimersByTimeAsync(3 * 15_000 + 100) })
      expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(4)
      expect(result.current).toBe(true)
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().sessionHint).toBe(true)
    })
  })

  it('retries once when a parallel rotation already consumed the refresh cookie', async () => {
    mockedRefreshAccessToken
      .mockRejectedValueOnce({ response: { data: { code: 'token_not_valid' } } })
      .mockResolvedValueOnce({ access: 'rotated-access' })
    mockedGetCurrentUser.mockResolvedValue(testUser)

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))
    expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(2)
    expect(useAuthStore.getState().accessToken).toBe('rotated-access')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('restores access from the refresh cookie then loads /me/', async () => {
    mockedRefreshAccessToken.mockResolvedValue({ access: 'cookie-access' })
    mockedGetCurrentUser.mockResolvedValue(testUser)

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    expect(result.current).toBe(false)

    await waitFor(() => expect(result.current).toBe(true))

    expect(mockedRefreshAccessToken).toHaveBeenCalled()
    expect(mockedGetCurrentUser).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().accessToken).toBe('cookie-access')
    expect(useAuthStore.getState().user).toEqual(testUser)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('stays ready when a token appears after a logged-out bootstrap (login flow)', async () => {
    mockedGetCurrentUser.mockResolvedValue(testUser)

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))

    act(() => {
      useAuthStore.getState().setSession({
        access: 'fresh-access',
        user: testUser,
      })
    })

    // Must not remount the app / flip back to not-ready, or login navigation breaks.
    expect(result.current).toBe(true)

    await waitFor(() => expect(mockedGetCurrentUser).toHaveBeenCalled())
    expect(result.current).toBe(true)
  })

  it('hydrates the store with the fresh user when an in-memory token is already present', async () => {
    useAuthStore.setState({
      accessToken: 'access-token',
      user: null,
      isAuthenticated: true,
    })
    mockedGetCurrentUser.mockResolvedValue(testUser)

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    expect(result.current).toBe(false)

    await waitFor(() => expect(result.current).toBe(true))

    expect(mockedRefreshAccessToken).not.toHaveBeenCalled()
    expect(mockedGetCurrentUser).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().user).toEqual(testUser)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('clears the session and shows a session-expired toast when token validation fails', async () => {
    useAuthStore.setState({
      accessToken: 'stale-token',
      user: testUser,
      isAuthenticated: true,
    })
    mockedGetCurrentUser.mockRejectedValue(
      new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 401,
      } as AxiosResponse),
    )

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(useAuthStore.getState().isAuthenticated).toBe(false))

    expect(result.current).toBe(true)
    expect(useAuthStore.getState().user).toBeNull()
    expect(useAuthStore.getState().accessToken).toBeNull()
    expect(mockedToastError).toHaveBeenCalledWith(
      'Your session has expired. Please sign in again.',
      { id: 'session-expired' },
    )
  })

  it('keeps the session when the check fails for a network or server reason', async () => {
    useAuthStore.setState({
      accessToken: 'valid-token',
      user: testUser,
      isAuthenticated: true,
    })
    mockedGetCurrentUser.mockRejectedValue(
      new AxiosError('Network Error', 'ERR_NETWORK'),
    )

    const { result } = renderHook(() => useSessionBootstrap(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current).toBe(true))

    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(useAuthStore.getState().user).toEqual(testUser)
    expect(mockedToastError).not.toHaveBeenCalledWith(
      'Your session has expired. Please sign in again.',
      expect.anything(),
    )
  })
})
