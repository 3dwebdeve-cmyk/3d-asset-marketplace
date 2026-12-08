import { describe, expect, it } from 'vitest'

import { assetFileName, blockerSafeName, chunkFileName } from './blockerSafeNames'

describe('blocker-safe output file names', () => {
  it.each([
    ['analyticsApi', 'partApi'],
    ['AdminAnalyticsPage', 'AdminpartPage'],
    ['SaleBanner', 'Salepart'],
    ['sale-banner', 'salepart'],
    ['adTracker', 'partpart'],
  ])('renames %s so blocker lists do not match it', (name, expected) => {
    expect(blockerSafeName(name)).toBe(expected)
  })

  it.each(['AdminProductsPage', 'downloadsApi', 'UploaderImportsPanel', 'product-hub-details', 'index', 'Loader'])(
    'leaves %s unchanged: "ad" inside a word is not a match',
    (name) => {
      expect(blockerSafeName(name)).toBe(name)
    },
  )

  it('builds the chunk and asset patterns Vite fills in', () => {
    expect(chunkFileName({ name: 'analyticsApi' })).toBe('assets/partApi-[hash].js')
    expect(assetFileName({ names: ['sale-banner.css'] })).toBe('assets/salepart-[hash][extname]')
    expect(assetFileName({ names: ['plus-jakarta-sans.woff2'] })).toBe('assets/plus-jakarta-sans-[hash][extname]')
  })

  it('no file name in a build contains a blocked word', () => {
    for (const name of ['analyticsApi', 'AdminAnalyticsPage', 'SaleBanner', 'heroBanners']) {
      expect(chunkFileName({ name })).not.toMatch(/analytics|banner|(?<![a-z])ads?(?![a-z])/i)
    }
  })
})
