import { describe, expect, it } from 'vitest'

import { hasPictureCopies, pictureCopy, pictureSrcSet } from './pictureCopies'

const render = 'https://media.assethive3d.com/models/TOO-000039/render_TOO-000039_01.png?v=abc'
const copy = (width: number) =>
  `https://media.assethive3d.com/cdn-cgi/image/width=${width},quality=90,format=auto,fit=scale-down,onerror=redirect/models/TOO-000039/render_TOO-000039_01.png?v=abc`

describe('pictureCopies', () => {
  it('asks Cloudflare for a copy of a picture on the media domain', () => {
    expect(pictureCopy(render, 960)).toBe(copy(960))
    expect(pictureSrcSet(render, [640, 960])).toBe(`${copy(640)} 640w, ${copy(960)} 960w`)
  })

  it('leaves every other address as it is', () => {
    for (const src of [
      '/images/banner.webp',
      'http://127.0.0.1:8000/media/a.jpg',
      'https://media.example.com/a.jpg',
      'https://media.assethive3d.com.example.com/a.jpg',
      'https://media.assethive3d.com/models/a/preview.glb',
      copy(640),
    ]) {
      expect(hasPictureCopies(src)).toBe(false)
      expect(pictureCopy(src, 640)).toBe(src)
      expect(pictureSrcSet(src, [640])).toBeUndefined()
    }
  })

  it('keeps a space in a file name from ending the address inside a srcset', () => {
    expect(pictureCopy('https://media.assethive3d.com/plugins/a b.webp', 400)).toMatch(/\/plugins\/a%20b\.webp$/)
  })
})
