import { beforeEach, describe, expect, it } from 'vitest'

import { resetAuthStore, testUser } from '../test/test-utils'
import { useAuthStore } from './authStore'

beforeEach(() => {
  resetAuthStore()
})

describe('auth store sign-out counter', () => {
  it('goes up on every sign-out, so a refresh that started before it cannot restore the session', () => {
    const before = useAuthStore.getState().sessionEpoch

    useAuthStore.getState().setSession({ access: 'a', user: testUser })
    expect(useAuthStore.getState().sessionEpoch).toBe(before)

    useAuthStore.getState().clearSession()
    expect(useAuthStore.getState().sessionEpoch).toBe(before + 1)
  })

})

describe('auth store session hint', () => {
  it('starts false for a browser that never signed in', () => {
    expect(useAuthStore.getState().sessionHint).toBe(false)
  })

  it('is set by signing in and by restoring a session, and cleared by signing out', () => {
    useAuthStore.getState().setSession({ access: 'a', user: testUser })
    expect(useAuthStore.getState().sessionHint).toBe(true)

    useAuthStore.getState().clearSession()
    expect(useAuthStore.getState().sessionHint).toBe(false)

    useAuthStore.getState().restoreAccess('b')
    expect(useAuthStore.getState().sessionHint).toBe(true)
  })

  it('is saved in the browser, but the access token never is', () => {
    useAuthStore.getState().setSession({ access: 'secret-access-token', user: testUser })

    const saved = localStorage.getItem('auth-storage') ?? ''
    expect(JSON.parse(saved).state.sessionHint).toBe(true)
    expect(saved).not.toContain('secret-access-token')
  })

  it('saves which header to draw: customer or administrator, cleared by signing out', () => {
    useAuthStore.getState().setSession({ access: 'a', user: { ...testUser, role: 'Customer' } })
    expect(JSON.parse(localStorage.getItem('auth-storage') ?? '').state.accountHint).toBe('customer')

    useAuthStore.getState().setUser({ ...testUser, role: 'Administrator' })
    expect(JSON.parse(localStorage.getItem('auth-storage') ?? '').state.accountHint).toBe('admin')

    useAuthStore.getState().clearSession()
    expect(useAuthStore.getState().accountHint).toBeNull()
    expect(JSON.parse(localStorage.getItem('auth-storage') ?? '').state.accountHint).toBeNull()
  })

  it('treats a browser that saved the older format as possibly signed in, and keeps its choices', async () => {
    localStorage.setItem(
      'auth-storage',
      JSON.stringify({ state: { rememberSession: false }, version: 0 }),
    )

    await useAuthStore.persist.rehydrate()

    expect(useAuthStore.getState().sessionHint).toBe(true)
    expect(useAuthStore.getState().rememberSession).toBe(false)
  })

  it('signs this tab out when another tab signs out', () => {
    useAuthStore.getState().setSession({ access: 'a', user: testUser })
    const savedByOtherTab = (sessionHint: boolean) =>
      new StorageEvent('storage', {
        key: 'auth-storage',
        newValue: JSON.stringify({ state: { rememberSession: true, sessionHint }, version: 1 }),
      })

    window.dispatchEvent(savedByOtherTab(true))
    expect(useAuthStore.getState().isAuthenticated).toBe(true)

    window.dispatchEvent(savedByOtherTab(false))
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().accessToken).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('stops a session check still running in this tab when another tab signs out', () => {
    // This tab opened just before the sign-out and has not finished restoring its session.
    const epochAtCheckStart = useAuthStore.getState().sessionEpoch
    expect(useAuthStore.getState().isAuthenticated).toBe(false)

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'auth-storage',
        newValue: JSON.stringify({ state: { rememberSession: true, sessionHint: false }, version: 1 }),
      }),
    )

    // A renewal started before this point is discarded when it compares the counter.
    expect(useAuthStore.getState().sessionEpoch).toBe(epochAtCheckStart + 1)
  })

  it('keeps a saved "no session" hint as it is', async () => {
    localStorage.setItem(
      'auth-storage',
      JSON.stringify({ state: { rememberSession: true, sessionHint: false }, version: 1 }),
    )

    await useAuthStore.persist.rehydrate()

    expect(useAuthStore.getState().sessionHint).toBe(false)
  })
})
