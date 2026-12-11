import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Preloader, SERVER_CONTENT_WAITING_CLASS, StartupPreloader } from './Preloader'

function advance(milliseconds: number) {
  act(() => { vi.advanceTimersByTime(milliseconds) })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('StartupPreloader', () => {
  it('shows the app straight away, with no animation or minimum time', () => {
    render(<StartupPreloader><button>Open catalog</button></StartupPreloader>)
    expect(screen.getByRole('button', { name: 'Open catalog' }).closest('[inert]')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('shows the page skeleton while a startup step loads, then the page', () => {
    const view = render(<StartupPreloader><Preloader label="Restoring your session..." withHeader /></StartupPreloader>)
    expect(screen.getByRole('status')).toHaveTextContent('Restoring your session...')
    expect(view.container.querySelector('.ui-skeleton-header')).not.toBeNull()

    view.rerender(<StartupPreloader><main>Catalog ready</main></StartupPreloader>)
    expect(screen.getByRole('main')).toHaveTextContent('Catalog ready')
    expect(view.container.querySelector('.ui-skeleton')).toBeNull()
  })
})

describe('Preloader', () => {
  afterEach(() => window.history.pushState({}, '', '/'))

  it.each([
    ['/', 'catalog'],
    ['/3d-models/furniture', 'catalog'],
    ['/products/oak-chair', 'product'],
    ['/plugins/uv-pro', 'product'],
    ['/products/oak-chair/customise', 'form'],
    ['/dashboard/orders', 'account'],
    ['/console/orders', 'admin'],
    ['/terms', 'text'],
  ])('draws %s in the %s shape', (path, shape) => {
    window.history.pushState({}, '', path)
    const view = render(<Preloader label="Loading page..." />)
    expect(view.container.querySelector(`.ui-skeleton-page--${shape}`)).not.toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Loading page...')
  })

  it('adds the site header only when asked, and never on the admin console', () => {
    const plain = render(<Preloader />)
    expect(plain.container.querySelector('.ui-skeleton-header')).toBeNull()
    plain.unmount()

    window.history.pushState({}, '', '/console')
    const admin = render(<Preloader withHeader />)
    expect(admin.container.querySelector('.ui-skeleton-header')).toBeNull()
  })
})
describe('StartupPreloader with server-rendered content', () => {
  // As main.tsx leaves it: the server content in the page and the app marked as waiting.
  function serverContent() {
    const element = document.createElement('main')
    element.id = 'page-summary'
    element.textContent = 'Chrome Glass Bubble Chandelier'
    document.body.appendChild(element)
    document.documentElement.classList.add(SERVER_CONTENT_WAITING_CLASS)
    return element
  }

  afterEach(() => document.documentElement.classList.remove(SERVER_CONTENT_WAITING_CLASS))

  it('shows no animation and swaps in the app as soon as startup is idle', () => {
    const content = serverContent()
    render(<StartupPreloader serverContent={content}><button>Open catalog</button></StartupPreloader>)
    expect(screen.queryByTitle('AssetHive3D animation')).toBeNull()
    expect(screen.queryByText('Preparing your creative space')).toBeNull()
    // The server content is what the visitor sees until the app is ready.
    expect(content.isConnected).toBe(true)
    // The app is laid out underneath, out of reach and hidden from assistive technology.
    const waiting = screen.getByRole('button', { name: 'Open catalog', hidden: true })
    expect(screen.queryByRole('button', { name: 'Open catalog' })).toBeNull()
    expect(waiting.closest('[inert]')).not.toBeNull()
    expect(document.documentElement).toHaveClass(SERVER_CONTENT_WAITING_CLASS)
    advance(60)
    // One step: the server content goes and the app shows.
    expect(content.isConnected).toBe(false)
    expect(document.documentElement).not.toHaveClass(SERVER_CONTENT_WAITING_CLASS)
    expect(screen.getByRole('button', { name: 'Open catalog' }).closest('[inert]')).toBeNull()
  })

  it('keeps the server content while startup work is still loading, with no minimum time', () => {
    const content = serverContent()
    const view = render(
      <StartupPreloader serverContent={content}><Preloader key="session" label="Restoring your session..." /></StartupPreloader>,
    )
    advance(2000)
    expect(content.isConnected).toBe(true)
    expect(screen.queryByText('Restoring your session...')).toBeNull()
    // One loading step handing over to the next does not count as done.
    view.rerender(<StartupPreloader serverContent={content}><Preloader key="route" label="Loading page..." /></StartupPreloader>)
    advance(60)
    expect(content.isConnected).toBe(true)
    view.rerender(<StartupPreloader serverContent={content}><p>Product page</p></StartupPreloader>)
    advance(60)
    expect(content.isConnected).toBe(false)
    expect(screen.getByText('Product page')).toBeVisible()
  })

  it('keeps the real page on screen while the app loads, for 8 seconds at most', () => {
    const content = serverContent()
    render(<StartupPreloader serverContent={content}><Preloader label="Loading account..." /></StartupPreloader>)
    advance(7900)
    expect(content.isConnected).toBe(true)
    advance(200)
    expect(content.isConnected).toBe(false)
    expect(screen.getByRole('status')).toHaveTextContent('Loading account...')
  })
})
