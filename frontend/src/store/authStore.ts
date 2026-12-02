import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { AuthUser } from '../types/auth'

interface AuthSession {
  access: string
  user: AuthUser
}

interface ClearSessionOptions {
  /** When set, ProtectedRoute sends the user here instead of /login. */
  redirectTo?: string
}

interface AuthState {
  accessToken: string | null
  user: AuthUser | null
  isAuthenticated: boolean
  /**
   * Login preference only (checkbox default). Never persists tokens —
   * refresh lives in an httpOnly cookie; access stays in memory.
   */
  rememberSession: boolean
  /**
   * This browser may hold a refresh cookie (someone signed in here). It only decides whether
   * the app probes for a session on first paint: visitors who never signed in skip a request
   * that could only fail with a 401. It is a hint, never proof, and never grants access.
   */
  sessionHint: boolean
  /** One-shot redirect used after intentional sign-out. Not persisted. */
  postLogoutRedirect: string | null
  /**
   * Counts sign-outs in this tab. A refresh that started before a sign-out must not put its
   * token back, so it compares this value before it writes anything. Not persisted.
   */
  sessionEpoch: number
  setSession: (session: AuthSession, options?: { remember?: boolean }) => void
  restoreAccess: (access: string) => void
  setUser: (user: AuthUser) => void
  updateAccessToken: (access: string) => void
  clearSession: (options?: ClearSessionOptions) => void
  clearPostLogoutRedirect: () => void
  setSessionHint: (hint: boolean) => void
}

interface PersistedAuthState {
  rememberSession: boolean
  sessionHint: boolean
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      user: null,
      isAuthenticated: false,
      rememberSession: true,
      sessionHint: false,
      postLogoutRedirect: null,
      sessionEpoch: 0,
      setSession: ({ access, user }, options) =>
        set({
          accessToken: access,
          user,
          isAuthenticated: true,
          rememberSession: options?.remember !== false,
          sessionHint: true,
          postLogoutRedirect: null,
        }),
      restoreAccess: (access) =>
        set({
          accessToken: access,
          isAuthenticated: true,
          sessionHint: true,
          postLogoutRedirect: null,
        }),
      setUser: (user) => set({ user }),
      updateAccessToken: (access) => set({ accessToken: access }),
      clearSession: (options) =>
        set((state) => ({
          accessToken: null,
          user: null,
          isAuthenticated: false,
          rememberSession: true,
          sessionHint: false,
          postLogoutRedirect: options?.redirectTo ?? null,
          sessionEpoch: state.sessionEpoch + 1,
        })),
      clearPostLogoutRedirect: () => set({ postLogoutRedirect: null }),
      setSessionHint: (hint) => set({ sessionHint: hint }),
    }),
    {
      name: 'auth-storage',
      version: 1,
      // Browsers that stored this before the hint existed may be signed in: probe once. The
      // probe clears the hint if it finds no session, so this runs at most once per browser.
      migrate: (persisted, version): PersistedAuthState => {
        const stored = (persisted ?? {}) as Partial<PersistedAuthState>
        return {
          rememberSession: stored.rememberSession !== false,
          sessionHint: version < 1 ? true : stored.sessionHint === true,
        }
      },
      partialize: (state): PersistedAuthState => ({
        rememberSession: state.rememberSession,
        sessionHint: state.sessionHint,
      }),
    },
  ),
)

// Another tab signed out (or lost its session): the saved hint flips to false. End this tab's
// session too, or its in-memory token keeps showing the old account. This runs even when this
// tab is not signed in yet: clearSession moves the sign-out counter on, so a session check or
// renewal it started just before (a tab opened at the moment of sign-out) cannot sign it back in.
window.addEventListener('storage', (event) => {
  if (event.key !== 'auth-storage' || !event.newValue) {
    return
  }
  try {
    const saved = JSON.parse(event.newValue) as { state?: Partial<PersistedAuthState> }
    if (saved.state?.sessionHint === false) {
      useAuthStore.getState().clearSession()
    }
  } catch {
    // An unreadable value says nothing about the session: leave it as it is.
  }
})
