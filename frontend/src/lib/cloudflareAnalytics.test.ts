import { afterEach, describe, expect, it } from 'vitest'

import { CLOUDFLARE_BEACON_SRC, loadCloudflareAnalytics } from './cloudflareAnalytics'

function beacons(): HTMLScriptElement[] {
  return Array.from(document.querySelectorAll(`script[src="${CLOUDFLARE_BEACON_SRC}"]`))
}

afterEach(() => {
  beacons().forEach((script) => script.remove())
})

describe('loadCloudflareAnalytics', () => {
  it('adds nothing without a token (local and E2E builds)', () => {
    expect(loadCloudflareAnalytics('', '/')).toBe(false)
    expect(loadCloudflareAnalytics(undefined, '/')).toBe(false)
    expect(beacons()).toHaveLength(0)
  })

  it('adds one beacon with the token and SPA route tracking', () => {
    expect(loadCloudflareAnalytics(' site-token ', '/3d-models')).toBe(true)
    loadCloudflareAnalytics('site-token', '/3d-models')

    expect(beacons()).toHaveLength(1)
    const config = JSON.parse(beacons()[0].getAttribute('data-cf-beacon') ?? '{}')
    expect(config).toEqual({ token: 'site-token', spa: true })
    expect(beacons()[0].defer).toBe(true)
  })

  it('leaves the admin console out', () => {
    expect(loadCloudflareAnalytics('site-token', '/console')).toBe(false)
    expect(loadCloudflareAnalytics('site-token', '/console/orders/')).toBe(false)
    expect(beacons()).toHaveLength(0)
  })
})
