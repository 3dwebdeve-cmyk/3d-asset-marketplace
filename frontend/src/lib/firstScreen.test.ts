import { afterEach, describe, expect, it, vi } from 'vitest'
import { firstScreenPictures, whenFirstScreenShown } from './firstScreen'

function box(element: Element, top: number, height = 100, width = 100) {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    top, bottom: top + height, left: 0, right: width, width, height, x: 0, y: top, toJSON: () => ({}),
  } as DOMRect)
}

function page(html: string): HTMLElement {
  const root = document.createElement('main')
  root.innerHTML = html
  document.body.append(root)
  return root
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('firstScreenPictures', () => {
  it('lists the pictures in view and their CSS backgrounds, and skips the rest', () => {
    const root = page(`
      <img id="seen" src="/a.webp">
      <img id="below" src="/b.webp">
      <img id="empty" src="/c.webp">
      <div id="banner" style="background-image: url('/banner.webp')"></div>
      <div id="inline" style="background-image: url(data:image/png;base64,AAAA)"></div>`)
    for (const element of Array.from(root.querySelectorAll('*'))) box(element, 0)
    box(root.querySelector('#below')!, 900)
    box(root.querySelector('#empty')!, 0, 0, 0)

    const { images, backgrounds } = firstScreenPictures(root, 800)

    expect(images.map((image) => image.id)).toEqual(['seen'])
    expect(backgrounds).toEqual(['/banner.webp'])
  })
})

describe('whenFirstScreenShown', () => {
  it('waits for the pictures in view to be ready', async () => {
    const root = page('<img src="/a.webp">')
    const image = root.querySelector('img')!
    box(image, 0)
    let ready!: () => void
    image.decode = () => new Promise<void>((resolve) => { ready = resolve })

    let shown = false
    const done = whenFirstScreenShown(root, 60_000).then(() => { shown = true })
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(shown).toBe(false)

    ready()
    await done
    expect(shown).toBe(true)
  })

  it('stops waiting at the limit when a picture never arrives', async () => {
    vi.useFakeTimers()
    const root = page('<img src="/slow.webp">')
    const image = root.querySelector('img')!
    box(image, 0)
    image.decode = () => new Promise<void>(() => {})

    let shown = false
    void whenFirstScreenShown(root, 2500).then(() => { shown = true })
    await vi.advanceTimersByTimeAsync(2400)
    expect(shown).toBe(false)
    await vi.advanceTimersByTimeAsync(300)
    expect(shown).toBe(true)
  })

  it('does not wait on a picture that fails to load', async () => {
    const root = page('<img src="/missing.webp">')
    const image = root.querySelector('img')!
    box(image, 0)
    image.decode = () => Promise.reject(new Error('broken'))

    await expect(whenFirstScreenShown(root, 60_000)).resolves.toBeUndefined()
  })

  it('starts at once in a tab opened in the background', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const root = page('<img src="/a.webp">')
    const image = root.querySelector('img')!
    box(image, 0)
    const decode = vi.fn(() => new Promise<void>(() => {}))
    image.decode = decode

    await whenFirstScreenShown(root, 60_000)
    expect(decode).not.toHaveBeenCalled()
  })
})
