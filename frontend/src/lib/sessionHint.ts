/**
 * What the server-rendered page needs to draw the signed-in header before the app starts.
 *
 * The Worker serves one cached page to everyone and cannot see the sign-in cookie (it belongs to
 * the API), so the page reads the browser's saved session hint (src/store/authStore.ts) with the
 * small script below and marks <html>; src/styles/preloader.css then shows the account and cart
 * in place of Login and Sign Up. It is a hint for looks only, never for access: when the session
 * has ended, the app takes over with Login and Sign Up and clears the hint.
 */

/** The localStorage key src/store/authStore.ts saves its hints under. */
export const AUTH_STORAGE_KEY = 'auth-storage'

/** Which signed-in header to draw: administrators have no cart (Navbar.tsx). */
export type AccountHint = 'customer' | 'admin'

/** The <html> attribute the script sets: ``customer`` or ``admin``; absent when signed out. */
export const SESSION_HINT_ATTRIBUTE = 'data-session-hint'

/**
 * Runs inline, before the header is drawn. The site's Content-Security-Policy allows exactly this
 * text by its hash (SESSION_HINT_SCRIPT_HASH): any change to it needs a new hash there, in
 * public/_headers, worker/index.ts and nginx.conf (worker/sessionHint.test.ts checks all three).
 * A browser that signed in before the account hint existed is drawn as a customer.
 */
export const SESSION_HINT_SCRIPT =
  `try{var s=JSON.parse(localStorage.getItem('${AUTH_STORAGE_KEY}')||'{}').state;` +
  `if(s&&s.sessionHint===true)document.documentElement.setAttribute('${SESSION_HINT_ATTRIBUTE}',s.accountHint==='admin'?'admin':'customer')}catch(e){}`

/** The CSP source that allows SESSION_HINT_SCRIPT: sha256 of its exact text, base64. */
export const SESSION_HINT_SCRIPT_HASH = "'sha256-zE9D5WxRTI78NIqAUKe913DUbW7J4X9G6Ee96tzfu/U='"
