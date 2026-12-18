import { describe, expect, it } from 'vitest'

import type { ProductImage } from '../types/product'
import { productGalleryImages, shareImageAlt } from './productPage'

const picture = (overrides: Partial<ProductImage>): ProductImage => ({
  id: 'x', image_url: 'https://cdn.example/x.webp', display_order: 0, is_primary: false, created_at: '', ...overrides,
})

describe('picture alt text from the SEO console', () => {
  const images = [
    picture({ id: 'b', display_order: 2, alt_text: '   ' }),
    picture({ id: 'a', display_order: 1, is_primary: true, alt_text: ' Oak chair, front ' }),
  ]

  it('uses saved alt text and keeps the built-in text for blank ones', () => {
    expect(productGalleryImages('Oak Chair', '', images).map((image) => image.alt)).toEqual([
      'Oak chair, front',
      'Oak Chair 3D model, image 2',
    ])
  })

  it('takes the share image alt text from the main picture, else the name', () => {
    expect(shareImageAlt('Oak Chair', images)).toBe('Oak chair, front')
    expect(shareImageAlt('Oak Chair', [picture({ is_primary: true })])).toBe('Oak Chair')
    expect(shareImageAlt('Oak Chair', [])).toBe('Oak Chair')
    expect(shareImageAlt('Oak Chair', undefined)).toBe('Oak Chair')
  })
})
