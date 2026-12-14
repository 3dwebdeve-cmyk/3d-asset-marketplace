import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { homeHeroHtml } from '../../worker/homeHero'
import { MarketplaceHero } from './MarketplaceHero'
import { SERVER_CONTENT_START_CLASS } from './ui/Preloader'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{location.pathname + location.search}</div>
}

describe('MarketplaceHero', () => {
  it('zooms the image with scroll, reverses at the top, and respects reduced motion', () => {
    const preference = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    vi.stubGlobal('matchMedia', () => preference)
    vi.stubGlobal('scrollY', 0)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => (
      { top: 100 - window.scrollY, height: 500 } as DOMRect
    ))
    let pending: FrameRequestCallback | null = null
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      pending = callback
      return 1
    })
    let now = 0
    const runFrame = () => {
      const callback = pending
      pending = null
      now += 16
      callback?.(now)
    }
    const settle = () => {
      for (let i = 0; i < 200 && pending; i += 1) runFrame()
    }
    const { container, unmount } = render(<MemoryRouter><MarketplaceHero /></MemoryRouter>)
    const backdrop = container.querySelector<HTMLElement>('.home-marketplace-hero__backdrop')!
    const scale = () => Number(/scale3d\(([\d.]+)/.exec(backdrop.style.transform)?.[1])
    expect(scale()).toBe(1)

    vi.stubGlobal('scrollY', 300)
    fireEvent.scroll(window)
    runFrame()
    // Eases toward the target instead of jumping to it.
    expect(scale()).toBeGreaterThan(1)
    expect(scale()).toBeLessThan(1.11)
    settle()
    expect(scale()).toBe(1.11)
    expect(backdrop.parentElement?.style.getPropertyValue('--hero-scroll-progress')).toBe('0.5000')

    vi.stubGlobal('scrollY', 0)
    fireEvent.scroll(window)
    settle()
    expect(scale()).toBe(1)

    preference.matches = true
    vi.stubGlobal('scrollY', 300)
    fireEvent.scroll(window)
    runFrame()
    expect(scale()).toBe(1)
    expect(pending).toBeNull()
    expect(backdrop.parentElement?.style.getPropertyValue('--hero-scroll-progress')).toBe('0.0000')

    unmount()
    expect(backdrop.style.transform).toBe('')
  })

  it('renders all trending tags and sort pills', () => {
    render(
      <MemoryRouter>
        <MarketplaceHero />
      </MemoryRouter>,
    )

    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading).toHaveTextContent(/furniture & interior 3D models for visualization and design/i)
    // The headline must stay a claim the shop can prove.
    expect(heading).not.toHaveTextContent(/largest|best|#1/i)
    expect(screen.getByRole('button', { name: /^3D Models$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Furniture/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Interior/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Lighting/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Plants/i })).toBeInTheDocument()

    expect(screen.getByRole('button', { name: /Newest/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Top Selling/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Trending/i })).toBeInTheDocument()
  })

  it('navigates when clicking trending chips and updates active state', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/home']}>
        <MarketplaceHero />
        <LocationProbe />
      </MemoryRouter>,
    )

    const furnitureButton = screen.getByRole('button', { name: /Furniture/i })
    await user.click(furnitureButton)
    expect(furnitureButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('location-probe').textContent).toBe('/3d-models?search=Furniture')

    const lightingButton = screen.getByRole('button', { name: /Lighting/i })
    await user.click(lightingButton)
    expect(lightingButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('location-probe').textContent).toBe('/3d-models?search=Lighting')
  })

  it('navigates when clicking sort pills and updates active state', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/home']}>
        <MarketplaceHero />
        <LocationProbe />
      </MemoryRouter>,
    )

    const topSellingButton = screen.getByRole('button', { name: /Top Selling/i })
    await user.click(topSellingButton)
    expect(topSellingButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('location-probe').textContent).toBe('/3d-models?ordering=-total_downloads')

    const newestButton = screen.getByRole('button', { name: /Newest/i })
    await user.click(newestButton)
    expect(newestButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('location-probe').textContent).toBe('/3d-models?ordering=-created_at')
  })

  it('navigates when submitting the search input', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/home']}>
        <MarketplaceHero />
        <LocationProbe />
      </MemoryRouter>,
    )

    const input = screen.getByRole('searchbox', { name: /Search marketplace/i })
    await user.type(input, 'spaceship{enter}')

    expect(screen.queryByRole('combobox', { name: /Search category/i })).not.toBeInTheDocument()
    expect(screen.getByTestId('location-probe').textContent).toContain('/3d-models?search=spaceship')
  })

  // The Worker draws the same hero before the app loads (worker/homeHero.ts); any difference in
  // its elements, classes or words would show as a jump when the app takes over.
  it('matches the hero the Worker draws, element for element', () => {
    const { container } = render(<MemoryRouter><MarketplaceHero /></MemoryRouter>)
    const server = document.createElement('div')
    server.innerHTML = homeHeroHtml()
    // The Worker uses links where the app has buttons, and gives the h1 the summary's id.
    const shape = (root: Element) => Array.from(root.querySelectorAll('*'), (el) => [
      el.tagName === 'A' ? 'BUTTON' : el.tagName,
      el.getAttribute('class'),
      Array.from(el.childNodes, (node) => (node.nodeType === Node.TEXT_NODE ? node.textContent : '')).join(''),
      el.getAttribute('placeholder'),
    ].join('|'))
    expect(shape(server)).toEqual(shape(container))
    expect(server.querySelector('h1')?.id).toBe('page-summary-title')
  })

  it('skips its arrive animation only until it first leaves the page', () => {
    document.documentElement.classList.add(SERVER_CONTENT_START_CLASS)
    const view = render(<MemoryRouter><MarketplaceHero /></MemoryRouter>)
    expect(document.documentElement.classList.contains(SERVER_CONTENT_START_CLASS)).toBe(true)
    view.unmount()
    expect(document.documentElement.classList.contains(SERVER_CONTENT_START_CLASS)).toBe(false)
  })
})
