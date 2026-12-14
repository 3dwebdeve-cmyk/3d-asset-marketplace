import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { siteBenefitsHtml } from '../../worker/siteChrome'
import { SiteBenefitsBanner } from './SiteBenefitsBanner'

describe('SiteBenefitsBanner and the Worker\'s copy', () => {
  it('draws the same strip, so nothing moves above the footer when the app takes over', () => {
    const { container } = render(<SiteBenefitsBanner />)
    const server = document.createElement('div')
    server.innerHTML = siteBenefitsHtml()
    expect(server.innerHTML).toBe(container.innerHTML)
    expect(container.querySelectorAll('.site-features-banner__item path')).toHaveLength(12)
  })
})
