import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { ProductImageGallery } from './ProductImageGallery'

vi.mock('../../components/viewer/LazyModelViewer', () => ({
  LazyModelViewer: () => <div data-testid="model-preview"><canvas tabIndex={0} /></div>,
}))

const images = [1, 2].map((number) => ({
  id: String(number), image_url: `https://example.com/render-${number}.webp`,
  display_order: number, is_primary: false, created_at: '',
}))
const defaults = {
  productName: 'Chair', thumbnail: '', images,
  previewModelUrl: 'https://example.com/preview.glb', showPreviewModeThumbs: true,
}
const thumbnailLabels = () => within(screen.getByRole('list', { name: 'Product image thumbnails' }))
  .getAllByRole('button')
  .map((button) => button.getAttribute('aria-label'))
const stage = () => screen.getByRole('region', { name: 'Chair media gallery' })
const next = () => screen.getByRole('button', { name: 'Next gallery item' })
const previous = () => screen.getByRole('button', { name: 'Previous gallery item' })
const counter = () => screen.getByRole('status')

function animationFrames() {
  let now = performance.now()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  let id = 0
  const pending = new Map<number, FrameRequestCallback>()
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    pending.set(++id, callback)
    return id
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((frame) => { pending.delete(frame) })
  return (milliseconds: number) => {
    for (let elapsed = 0; elapsed < milliseconds; elapsed += 16) {
      now += 16
      const callbacks = [...pending.values()]
      pending.clear()
      callbacks.forEach((callback) => callback(now))
    }
  }
}

describe('product gallery navigation', () => {
  it('keeps gallery controls and overlays outside the fullscreen viewer target', () => {
    render(<ProductImageGallery {...defaults} showStageChrome stageOverlays={<button>Wishlist</button>} />)
    const viewer = screen.getByTestId('model-preview').parentElement!
    expect(viewer).toContainElement(screen.getByTestId('model-preview'))
    expect(viewer).not.toContainElement(next())
    expect(viewer).not.toContainElement(previous())
    expect(viewer).not.toContainElement(counter())
    expect(viewer).not.toContainElement(screen.getByRole('button', { name: 'Wishlist' }))
    expect(screen.queryByRole('button', { name: 'Next preview' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Previous preview' })).not.toBeInTheDocument()
  })

  it('switches between the source image and the 3D viewer', async () => {
    render(<ProductImageGallery {...defaults} />)
    await userEvent.click(screen.getByRole('button', { name: 'Show image 1 of 2' }))
    const image = within(stage()).getByAltText('Chair 3D model, image 1')
    expect(image).toHaveClass('product-detail-stage__image')
    await userEvent.click(screen.getByRole('button', { name: 'Show 3D preview' }))
    expect(image).not.toBeInTheDocument()
    expect(screen.getByTestId('model-preview')).toBeInTheDocument()
  })

  it('smoothly scrolls overflowing thumbnails with the vertical mouse wheel', () => {
    const advance = animationFrames()
    render(<ProductImageGallery {...defaults} />)
    const strip = screen.getByRole('list', { name: 'Product image thumbnails' })
    Object.defineProperties(strip, {
      scrollWidth: { value: 1000 }, clientWidth: { value: 300 },
    })
    expect(fireEvent.wheel(strip, { deltaY: 100 })).toBe(false)
    advance(32)
    expect(strip.scrollLeft).toBeGreaterThan(0)
    expect(strip.scrollLeft).toBeLessThan(100)
    fireEvent.wheel(strip, { deltaY: 100 })
    advance(500)
    expect(strip.scrollLeft).toBe(200)
    strip.scrollLeft = 200
    fireEvent.wheel(strip, { deltaY: -3, deltaMode: 1 })
    advance(500)
    expect(strip.scrollLeft).toBe(152)
    expect(counter()).toHaveTextContent('1 / 3')
  })

  it('scrolls thumbnails when the wheel is over the thumbnail rail or navigation', () => {
    const advance = animationFrames()
    render(<ProductImageGallery {...defaults} />)
    const strip = screen.getByRole('list', { name: 'Product image thumbnails' })
    Object.defineProperties(strip, {
      scrollWidth: { value: 1000 }, clientWidth: { value: 300 },
    })
    expect(screen.queryByRole('heading', { name: 'Gallery' })).toBeNull()
    expect(fireEvent.wheel(screen.getByRole('region', { name: 'Gallery thumbnails' }), { deltaY: 100 })).toBe(false)
    advance(500)
    expect(strip.scrollLeft).toBe(100)
    strip.scrollLeft = 200
    expect(fireEvent.wheel(screen.getByRole('button', { name: 'Previous gallery item' }), { deltaY: -100 })).toBe(false)
    advance(500)
    expect(strip.scrollLeft).toBe(100)
    expect(counter()).toHaveTextContent('1 / 3')
  })

  it('stops easing for direct interaction and clamps scrolling at the last thumbnail', () => {
    const advance = animationFrames()
    const { unmount } = render(<ProductImageGallery {...defaults} />)
    const strip = screen.getByRole('list', { name: 'Product image thumbnails' })
    Object.defineProperties(strip, {
      scrollWidth: { value: 1000 }, clientWidth: { value: 300 },
    })
    fireEvent.wheel(strip, { deltaY: 100 })
    advance(32)
    fireEvent.pointerDown(strip)
    const stoppedAt = strip.scrollLeft
    advance(500)
    expect(strip.scrollLeft).toBe(stoppedAt)
    fireEvent.wheel(strip, { deltaY: 2000 })
    advance(500)
    expect(strip.scrollLeft).toBe(700)
    fireEvent.wheel(strip, { deltaY: -100 })
    unmount()
    const unmountedAt = strip.scrollLeft
    advance(500)
    expect(strip.scrollLeft).toBe(unmountedAt)
  })

  it('leaves wheel scrolling to the page at the strip edges, without overflow, and during zoom', () => {
    render(<ProductImageGallery {...defaults} />)
    const strip = screen.getByRole('list', { name: 'Product image thumbnails' })
    Object.defineProperties(strip, {
      scrollWidth: { configurable: true, value: 1000 }, clientWidth: { value: 300 },
    })
    const scrollBy = vi.fn()
    strip.scrollBy = scrollBy
    expect(fireEvent.wheel(strip, { deltaY: -100 })).toBe(true)
    strip.scrollLeft = 700
    expect(fireEvent.wheel(strip, { deltaY: 100 })).toBe(true)
    strip.scrollLeft = 200
    expect(fireEvent.wheel(strip, { deltaY: 100, ctrlKey: true })).toBe(true)
    expect(fireEvent.wheel(strip, { deltaX: 100, deltaY: 10 })).toBe(true)
    Object.defineProperty(strip, 'scrollWidth', { value: 300 })
    expect(fireEvent.wheel(strip, { deltaY: 100 })).toBe(true)
    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('respects reduced motion when scrolling thumbnails', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))
    try {
      render(<ProductImageGallery {...defaults} />)
      const strip = screen.getByRole('list', { name: 'Product image thumbnails' })
      Object.defineProperties(strip, {
        scrollWidth: { value: 1000 }, clientWidth: { value: 300 },
      })
      fireEvent.wheel(strip, { deltaY: 1, deltaMode: 2 })
      expect(strip.scrollLeft).toBe(300)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('cycles through the model and renders in both directions, and returns using the 3D thumbnail', async () => {
    const user = userEvent.setup()
    render(<ProductImageGallery {...defaults} />)
    expect(counter()).toHaveTextContent('1 / 3')
    expect(thumbnailLabels()).toEqual(['Show 3D preview', 'Show image 1 of 2', 'Show image 2 of 2'])
    await user.click(next())
    expect(within(stage()).getByAltText('Chair 3D model, image 1')).toBeInTheDocument()
    expect(counter()).toHaveTextContent('2 / 3')
    await user.click(next())
    expect(counter()).toHaveTextContent('3 / 3')
    await user.click(next())
    expect(screen.getByTestId('model-preview')).toBeInTheDocument()
    await user.click(previous())
    expect(counter()).toHaveTextContent('3 / 3')
    await user.click(previous())
    expect(counter()).toHaveTextContent('2 / 3')
    await user.click(screen.getByRole('button', { name: 'Show 3D preview' }))
    expect(counter()).toHaveTextContent('1 / 3')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows only the renders for a model with no 3D preview and no 360°', () => {
    render(<ProductImageGallery {...defaults} previewModelUrl="" spinImages={[]} />)
    expect(screen.queryByTestId('model-preview')).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: '360° view of Chair' })).not.toBeInTheDocument()
    expect(thumbnailLabels()).toEqual(['Show image 1 of 2', 'Show image 2 of 2'])
    expect(within(stage()).getByAltText('Chair 3D model, image 1')).toBeInTheDocument()
    expect(counter()).toHaveTextContent('1 / 2')
  })

  it('hides navigation for a single preview or empty gallery', () => {
    const { rerender } = render(<ProductImageGallery {...defaults} images={[]} />)
    expect(screen.queryByRole('button', { name: 'Next preview' })).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    rerender(<ProductImageGallery {...defaults} images={[]} previewModelUrl="" />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('supports focused stage arrow keys without consuming viewer keys', () => {
    render(<ProductImageGallery {...defaults} />)
    fireEvent.keyDown(screen.getByTestId('model-preview').querySelector('canvas')!, { key: 'ArrowRight' })
    expect(counter()).toHaveTextContent('1 / 3')
    stage().focus()
    fireEvent.keyDown(stage(), { key: 'ArrowRight' })
    expect(counter()).toHaveTextContent('2 / 3')
    fireEvent.keyDown(stage(), { key: 'ArrowLeft' })
    expect(counter()).toHaveTextContent('1 / 3')
    fireEvent.keyDown(stage(), { key: 'ArrowLeft' })
    expect(counter()).toHaveTextContent('3 / 3')
  })

  it('swipes renders, ignores vertical gestures and model drags, and suppresses the swipe click', async () => {
    render(<ProductImageGallery {...defaults} />)
    const swipe = (target: HTMLElement, x: number, y: number) => {
      fireEvent.touchStart(target, { touches: [{ clientX: 200, clientY: 200 }] })
      fireEvent.touchEnd(target, { touches: [], changedTouches: [{ clientX: x, clientY: y }] })
    }
    swipe(screen.getByTestId('model-preview'), 50, 200)
    expect(counter()).toHaveTextContent('1 / 3')
    await userEvent.click(screen.getByRole('button', { name: 'Show image 1 of 2' }))
    const imageButton = screen.getByRole('button', { name: 'View larger image of Chair' })
    swipe(imageButton, 190, 60)
    expect(counter()).toHaveTextContent('2 / 3')
    swipe(imageButton, 50, 200)
    fireEvent.click(imageButton)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(counter()).toHaveTextContent('3 / 3')
    swipe(imageButton, 300, 200)
    expect(counter()).toHaveTextContent('2 / 3')
  })

  it('navigates and wraps lightbox images with buttons and keyboard without switching to other media', async () => {
    const user = userEvent.setup()
    render(<ProductImageGallery {...defaults} />)
    await user.click(screen.getByRole('button', { name: 'Show image 1 of 2' }))
    await user.click(screen.getByRole('button', { name: 'View larger image of Chair' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Previous image' }))
    expect(within(dialog).getByAltText('Chair 3D model, image 2')).toBeInTheDocument()
    expect(within(dialog).getByRole('status')).toHaveTextContent('2 / 2')
    await user.click(within(dialog).getByRole('button', { name: 'Next image' }))
    expect(within(dialog).getByAltText('Chair 3D model, image 1')).toBeInTheDocument()
    await user.keyboard('{ArrowLeft}')
    expect(within(dialog).getByAltText('Chair 3D model, image 2')).toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(within(dialog).getByAltText('Chair 3D model, image 1')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(counter()).toHaveTextContent('2 / 3')
  })

  describe('360° view', () => {
    const spinImages = Array.from(
      { length: 36 },
      (_, index) => `https://cdn.example.com/360/X/360_X_${String(index + 1).padStart(2, '0')}.jpg`,
    )
    const spin = () => screen.queryByRole('img', { name: '360° view of Chair' })

    it('puts the 360° second, after the 3D preview, only with all 36 frames', async () => {
      const { rerender } = render(<ProductImageGallery {...defaults} spinImages={spinImages.slice(0, 35)} />)
      expect(screen.queryByRole('button', { name: 'Show 360° view' })).not.toBeInTheDocument()
      expect(counter()).toHaveTextContent('1 / 3')

      rerender(<ProductImageGallery {...defaults} spinImages={spinImages} />)
      expect(counter()).toHaveTextContent('1 / 4')
      expect(thumbnailLabels()).toEqual(
        ['Show 3D preview', 'Show 360° view', 'Show image 1 of 2', 'Show image 2 of 2'],
      )
      await userEvent.click(next())
      expect(spin()).toBeInTheDocument()
      expect(counter()).toHaveTextContent('2 / 4')
      expect(screen.getByRole('button', { name: 'Show 360° view' })).toHaveAttribute('aria-current', 'true')
      await userEvent.click(next())
      expect(within(stage()).getByAltText('Chair 3D model, image 1')).toBeInTheDocument()
      await userEvent.click(previous())
      expect(spin()).toBeInTheDocument()
      await userEvent.click(previous())
      expect(screen.getByTestId('model-preview')).toBeInTheDocument()
    })

    it('without a 3D preview, opens on the first render and puts the 360° second, after it', async () => {
      render(<ProductImageGallery {...defaults} previewModelUrl="" spinImages={spinImages} />)
      expect(within(stage()).getByAltText('Chair 3D model, image 1')).toBeInTheDocument()
      expect(spin()).not.toBeInTheDocument()
      expect(counter()).toHaveTextContent('1 / 3')
      expect(thumbnailLabels()).toEqual(['Show image 1 of 2', 'Show 360° view', 'Show image 2 of 2'])
      expect(screen.getByRole('button', { name: 'Show image 1 of 2' })).toHaveAttribute('aria-current', 'true')

      await userEvent.click(next())
      expect(spin()).toBeInTheDocument()
      expect(counter()).toHaveTextContent('2 / 3')
      await userEvent.click(next())
      expect(within(stage()).getByAltText('Chair 3D model, image 2')).toBeInTheDocument()
      await userEvent.click(next())
      expect(within(stage()).getByAltText('Chair 3D model, image 1')).toBeInTheDocument()
    })

    it('with a 3D preview and one render, still puts the 360° second', () => {
      render(<ProductImageGallery {...defaults} images={images.slice(0, 1)} spinImages={spinImages} />)
      expect(thumbnailLabels()).toEqual(['Show 3D preview', 'Show 360° view', 'Show image 1 of 1'])
    })

    it('never opens on the 360°', () => {
      render(<ProductImageGallery {...defaults} spinImages={spinImages} />)
      expect(screen.getByTestId('model-preview')).toBeInTheDocument()
      expect(spin()).not.toBeInTheDocument()
    })

    it('keeps arrow keys inside the 360° view for turning it', async () => {
      render(<ProductImageGallery {...defaults} spinImages={spinImages} />)
      await userEvent.click(screen.getByRole('button', { name: 'Show 360° view' }))
      expect(counter()).toHaveTextContent('2 / 4')

      fireEvent.keyDown(spin()!, { key: 'ArrowRight' })
      expect(spin()).toHaveAttribute('data-frame', '2')
      fireEvent.keyDown(screen.getByRole('button', { name: 'Rotate left' }), { key: 'ArrowRight' })
      expect(counter()).toHaveTextContent('2 / 4')
    })
  })
})

describe('customise card', () => {
  const customise = { href: '/products/chair/customise', itemLabel: 'model' as const }
  const renderWithCard = (props = {}) => render(
    <MemoryRouter initialEntries={['/products/chair']}>
      <Routes>
        <Route path="/products/chair" element={<ProductImageGallery {...defaults} customise={customise} {...props} />} />
        <Route path="/products/chair/customise" element={<p>Customise form</p>} />
      </Routes>
    </MemoryRouter>,
  )
  const card = () => document.querySelector('.product-detail-stage__customise')

  it('is the last gallery item and its thumbnail is last in the strip', async () => {
    renderWithCard()
    expect(thumbnailLabels().at(-1)).toBe('Show how to customise this model')
    expect(counter()).toHaveTextContent('1 / 4')
    await userEvent.click(previous())
    expect(counter()).toHaveTextContent('4 / 4')
    expect(screen.getByText('Want this model customised?')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Customise this model' })).toHaveAttribute('href', '/products/chair/customise')
    await userEvent.click(next())
    expect(counter()).toHaveTextContent('1 / 4')
    expect(card()).toBeNull()
  })

  it('shows the first render blurred behind the card', async () => {
    renderWithCard()
    await userEvent.click(screen.getByRole('button', { name: 'Show how to customise this model' }))
    const backdrop = card()!.querySelector('img')!
    expect(backdrop).toHaveAttribute('src', 'https://example.com/render-1.webp')
    expect(backdrop).toHaveAttribute('alt', '')
    expect(backdrop).toHaveClass('product-detail-stage__customise-backdrop')
  })

  it('opens the customise page from the button', async () => {
    renderWithCard()
    await userEvent.click(screen.getByRole('button', { name: 'Show how to customise this model' }))
    await userEvent.click(screen.getByRole('link', { name: 'Customise this model' }))
    expect(screen.getByText('Customise form')).toBeInTheDocument()
  })

  it('says plugin on plugin pages', async () => {
    renderWithCard({ customise: { href: '/plugins/uv/customise', itemLabel: 'plugin' }, previewModelUrl: '' })
    await userEvent.click(screen.getByRole('button', { name: 'Show how to customise this plugin' }))
    expect(screen.getByText('Want this plugin customised?')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Customise this plugin' })).toHaveAttribute('href', '/plugins/uv/customise')
  })

  it('swipes from the card to the neighbouring items', async () => {
    renderWithCard()
    await userEvent.click(screen.getByRole('button', { name: 'Show how to customise this model' }))
    fireEvent.touchStart(card()!, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchEnd(card()!, { touches: [], changedTouches: [{ clientX: 300, clientY: 105 }] })
    expect(counter()).toHaveTextContent('3 / 4')
    await userEvent.click(next())
    fireEvent.touchStart(card()!, { touches: [{ clientX: 300, clientY: 100 }] })
    fireEvent.touchEnd(card()!, { touches: [], changedTouches: [{ clientX: 100, clientY: 105 }] })
    expect(counter()).toHaveTextContent('1 / 4')
    expect(screen.queryByText('Customise form')).not.toBeInTheDocument()
  })

  it('still works with no render at all', async () => {
    renderWithCard({ images: [], previewModelUrl: 'https://example.com/preview.glb' })
    await userEvent.click(screen.getByRole('button', { name: 'Show how to customise this model' }))
    expect(card()!.querySelector('img')).toBeNull()
    expect(screen.getByRole('link', { name: 'Customise this model' })).toBeInTheDocument()
  })

  it('is absent when the page does not ask for it', () => {
    render(<ProductImageGallery {...defaults} />)
    expect(thumbnailLabels()).not.toContain('Show how to customise this model')
    expect(counter()).toHaveTextContent('1 / 3')
  })
})
