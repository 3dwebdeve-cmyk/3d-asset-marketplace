/**
 * Screen-sized copies of the shop's pictures, made by Cloudflare from the address alone
 * (https://developers.cloudflare.com/images/transform-images/transform-via-url/). The stored file
 * is not changed and buyers' downloads do not use these addresses. A render can be 20 MB; the copy
 * a screen needs is a small fraction of that.
 *
 * "Transformations" must be switched on for the assethive3d.com zone in Cloudflare.
 * Used by the app and by the Worker, so the first HTML asks for the same files.
 */
const MEDIA_ORIGIN = 'https://media.assethive3d.com'
const RESIZE_PATH = `${MEDIA_ORIGIN}/cdn-cgi/image/`
const PICTURE_FILE = /\.(?:jpe?g|png|webp)(?:\?|$)/i

/** onerror=redirect: Cloudflare sends the stored picture when it cannot make a copy. */
const OPTIONS = 'quality=90,format=auto,fit=scale-down,onerror=redirect'

/** The product page's large picture: beside the price on wide screens, full width below that. */
export const STAGE_WIDTHS = [640, 960, 1280, 1920] as const
export const STAGE_SIZES = '(min-width: 960px) 63vw, 100vw'
export const THUMBNAIL_WIDTH = 240
/** A product card: one column on phones, two on tablets, at most about 400 px on wide screens. */
export const CARD_WIDTHS = [400, 640, 960] as const
export const CARD_SIZES = '(max-width: 640px) 92vw, (max-width: 1100px) 46vw, 400px'
/** 3D Models: the first row is on screen at once, so it is not loaded lazily. */
export const EAGER_CARDS = 3
/** The full-screen viewer, until the visitor zooms in. */
export const LIGHTBOX_WIDTH = 2560

export function hasPictureCopies(src: string): boolean {
  return src.startsWith(`${MEDIA_ORIGIN}/`) && !src.startsWith(RESIZE_PATH) && PICTURE_FILE.test(src)
}

/** The address of a copy at most `width` pixels wide, or `src` itself for any other picture. */
export function pictureCopy(src: string, width: number): string {
  if (!hasPictureCopies(src)) return src
  // A space would end the address inside a srcset.
  const path = src.slice(MEDIA_ORIGIN.length + 1).replace(/\s/g, '%20')
  return `${RESIZE_PATH}width=${width},${OPTIONS}/${path}`
}

export function pictureSrcSet(src: string, widths: readonly number[]): string | undefined {
  if (!hasPictureCopies(src)) return undefined
  return widths.map((width) => `${pictureCopy(src, width)} ${width}w`).join(', ')
}
