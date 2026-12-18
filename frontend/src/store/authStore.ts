import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { isConsoleStaff } from '../lib/roles'
import { AUTH_STORAGE_KEY, type AccountHint } from '../lib/sessionHint'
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
  /**
   * Which header the signed-in visitor last had, so the server-rendered page can draw it before
   * the app starts (src/lib/sessionHint.ts). Looks only, like ``sessionHint``.
   */
  accountHint: AccountHint | null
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
  accountHint: AccountHint | null
}

function accountHintFor(user: AuthUser): AccountHint {
  // Both console accounts (administrators and SEO Editors) get the console header hint.
  return isConsoleStaff(user.role) ? 'admin' : 'customer'
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      user: null,
      isAuthenticated: false,
      rememberSession: true,
      sessionHint: false,
      accountHint: null,
      postLogoutRedirect: null,
      sessionEpoch: 0,
      setSession: ({ access, user }, options) =>
        set({
          accessToken: access,
          user,
          isAuthenticated: true,
          rememberSession: options?.remember !== false,
          sessionHint: true,
          accountHint: accountHintFor(user),
          postLogoutRedirect: null,
        }),
      restoreAccess: (access) =>
        set({
          accessToken: access,
          isAuthenticated: true,
          sessionHint: true,
          postLogoutRedirect: null,
        }),
      setUser: (user) => set({ user, accountHint: accountHintFor(user) }),
      updateAccessToken: (access) => set({ accessToken: access }),
      clearSession: (options) =>
        set((state) => ({
          accessToken: null,
          user: null,
          isAuthenticated: false,
          rememberSession: true,
          sessionHint: false,
          accountHint: null,
          postLogoutRedirect: options?.redirectTo ?? null,
          sessionEpoch: state.sessionEpoch + 1,
        })),
      clearPostLogoutRedirect: () => set({ postLogoutRedirect: null }),
      setSessionHint: (hint) => set({ sessionHint: hint }),
    }),
    {
      name: AUTH_STORAGE_KEY,
      version: 1,
      // Browsers that stored this before the hint existed may be signed in: probe once. The
      // probe clears the hint if it finds no session, so this runs at most once per browser.
      migrate: (persisted, version): PersistedAuthState => {
        const stored = (persisted ?? {}) as Partial<PersistedAuthState>
        return {
          rememberSession: stored.rememberSession !== false,
          sessionHint: version < 1 ? true : stored.sessionHint === true,
          accountHint: null,
        }
      },
      partialize: (state): PersistedAuthState => ({
        rememberSession: state.rememberSession,
        sessionHint: state.sessionHint,
        accountHint: state.accountHint,
      }),
    },
  ),
)

// Another tab signed out (or lost its session): the saved hint flips to false. End this tab's
// session too, or its in-memory token keeps showing the old account. This runs even when this
// tab is not signed in yet: clearSession moves the sign-out counter on, so a session check or
// renewal it started just before (a tab opened at the moment of sign-out) cannot sign it back in.
// The build also loads this without a window, to render the text pages (scripts/textPages.tsx).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== AUTH_STORAGE_KEY || !event.newValue) {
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
}
