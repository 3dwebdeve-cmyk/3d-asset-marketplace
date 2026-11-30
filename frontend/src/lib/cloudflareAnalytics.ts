import { isAdminSpaPath } from '../config/adminPaths'

export const CLOUDFLARE_BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js'

/**
 * Cloudflare Web Analytics: page views, referrers, countries and page speed, with no cookies
 * and no personal data (so no consent banner; see the Cookie Policy).
 *
 * Loads only when VITE_CF_ANALYTICS_TOKEN is set at build time, so local and E2E runs send
 * nothing. `spa: true` counts the app's in-page route changes. The admin console is left out
 * so staff visits do not mix into the shop's numbers.
 */
export function loadCloudflareAnalytics(
  token: string | undefined = import.meta.env.VITE_CF_ANALYTICS_TOKEN,
  pathname: string = window.location.pathname,
): boolean {
  const siteToken = token?.trim()
  if (!siteToken || isAdminSpaPath(pathname.toLowerCase().replace(/\/+$/, '') || '/')) {
    return false
  }
  if (document.querySelector(`script[src="${CLOUDFLARE_BEACON_SRC}"]`)) {
    return true
  }
  const script = document.createElement('script')
  script.defer = true
  script.src = CLOUDFLARE_BEACON_SRC
  script.setAttribute('data-cf-beacon', JSON.stringify({ token: siteToken, spa: true }))
  document.head.appendChild(script)
  return true
}
