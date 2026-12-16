import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { pictureCopy, pictureSrcSet } from '../lib/pictureCopies'
import { SizedImage } from './SizedImage'

const src = 'https://media.assethive3d.com/models/a/render.png'

describe('SizedImage', () => {
  it('shows a copy sized for the screen', () => {
    render(<SizedImage src={src} widths={[640, 1280]} sizes="100vw" alt="Chair" />)
    const image = screen.getByAltText('Chair')
    expect(image.getAttribute('src')).toBe(pictureCopy(src, 1280))
    expect(image.getAttribute('srcset')).toBe(pictureSrcSet(src, [640, 1280]))
    expect(image.getAttribute('sizes')).toBe('100vw')
  })

  it('shows the stored picture when the copy fails, and reports only a failure of that', () => {
    const onError = vi.fn()
    render(<SizedImage src={src} widths={[640, 1280]} sizes="100vw" alt="Chair" onError={onError} />)
    const image = screen.getByAltText('Chair')

    fireEvent.error(image)
    expect(image.getAttribute('src')).toBe(src)
    expect(image.hasAttribute('srcset')).toBe(false)
    expect(onError).not.toHaveBeenCalled()

    fireEvent.error(image)
    expect(onError).toHaveBeenCalledOnce()
  })

  it('switches to the stored picture on request, on the same element', () => {
    const { rerender } = render(<SizedImage src={src} widths={[2560]} alt="Chair" />)
    const image = screen.getByAltText('Chair')
    rerender(<SizedImage src={src} widths={[2560]} alt="Chair" original />)
    expect(screen.getByAltText('Chair')).toBe(image)
    expect(image.getAttribute('src')).toBe(src)
  })
})
