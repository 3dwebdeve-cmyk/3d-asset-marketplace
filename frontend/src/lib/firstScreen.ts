/**
 * Waits until the server's copy of the page has been drawn with the pictures on its first screen.
 *
 * Starting the app is about a second of work on a slow phone. Started at once, it ran while the
 * home page's banner was already downloaded but not yet drawn, and the banner (the page's main
 * content, its LCP) came up seconds after the text. The server's page is complete, so the app
 * can start once that first screen is on view (src/main.tsx).
 */

/** At most this long: the app must not wait on a picture that is slow or never arrives. */
export const FIRST_SCREEN_LIMIT_MS = 2500

const CSS_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/g

/** The pictures in view in ``root``: <img> elements, and CSS background images (the home banner). */
export function firstScreenPictures(root: Element, viewHeight = window.innerHeight): { images: HTMLImageElement[]; backgrounds: string[] } {
  const images: HTMLImageElement[] = []
  const backgrounds = new Set<string>()
  for (const element of Array.from(root.querySelectorAll('*'))) {
    const box = element.getBoundingClientRect()
    if (box.width === 0 || box.height === 0 || box.bottom <= 0 || box.top >= viewHeight) continue
    if (element instanceof HTMLImageElement) {
      images.push(element)
      continue
    }
    const background = getComputedStyle(element).backgroundImage
    if (!background || background === 'none') continue
    for (const match of background.matchAll(CSS_URL)) {
      if (match[2] && !match[2].startsWith('data:')) backgrounds.add(match[2])
    }
  }
  return { images, backgrounds: Array.from(backgrounds) }
}

function decoded(picture: HTMLImageElement | string): Promise<void> {
  // A second <img> for a background asks for the same address, which the browser already has.
  const image = typeof picture === 'string' ? Object.assign(new Image(), { src: picture }) : picture
  return image.decode().catch(() => undefined)
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/** After the browser has drawn a frame; in a hidden tab, where no frame is drawn, soon anyway. */
function afterNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => window.setTimeout(resolve, 0)
    window.requestAnimationFrame(done)
    window.setTimeout(resolve, 100)
  })
}

export async function whenFirstScreenShown(root: Element, limitMs = FIRST_SCREEN_LIMIT_MS): Promise<void> {
  // A tab opened in the background draws nothing: start the app without waiting.
  if (document.visibilityState === 'hidden') return
  try {
    const { images, backgrounds } = firstScreenPictures(root)
    await Promise.race([Promise.all([...images, ...backgrounds].map(decoded)), wait(limitMs)])
  } catch {
    // Measuring the page failed: start the app rather than hold it back.
    return
  }
  await afterNextFrame()
}
