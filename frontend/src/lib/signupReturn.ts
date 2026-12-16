import { safePostLoginPath } from './safePostLoginPath'

const KEY = 'signup_return_to'

/** Remember where a new sign-up was headed, until the email link is opened. */
export function rememberSignupReturn(path: string | null): void {
  try {
    if (path) {
      localStorage.setItem(KEY, path)
    } else {
      localStorage.removeItem(KEY)
    }
  } catch {
    // Storage blocked: the visitor lands on the home page instead.
  }
}

/** Read that place once. Only paths on this site are accepted. */
export function takeSignupReturn(): string | null {
  try {
    const path = localStorage.getItem(KEY)
    localStorage.removeItem(KEY)
    return safePostLoginPath(path)
  } catch {
    return null
  }
}
