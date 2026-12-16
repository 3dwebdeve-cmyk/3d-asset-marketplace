import { useState, type ImgHTMLAttributes, type Ref } from 'react'

import { hasPictureCopies, pictureCopy, pictureSrcSet } from '../lib/pictureCopies'

type SizedImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet' | 'onError'> & {
  src: string
  /** One width for a fixed-size picture; several (with `sizes`) to let the browser choose. */
  widths: readonly number[]
  /** Show the stored picture, whatever its size. */
  original?: boolean
  ref?: Ref<HTMLImageElement>
  /** The picture itself failed to load, not only its smaller copy. */
  onError?: () => void
}

/**
 * A picture shown at the size the screen needs (lib/pictureCopies). If the smaller copy cannot be
 * loaded, the stored picture is shown instead.
 */
export function SizedImage({ src, widths, sizes, original = false, onError, ...attributes }: SizedImageProps) {
  const [copyFailed, setCopyFailed] = useState<string | null>(null)
  const useCopy = !original && hasPictureCopies(src) && copyFailed !== src
  const several = useCopy && widths.length > 1

  return (
    <img
      {...attributes}
      sizes={several ? sizes : undefined}
      srcSet={several ? pictureSrcSet(src, widths) : undefined}
      src={useCopy ? pictureCopy(src, widths[widths.length - 1]) : src}
      onError={() => {
        if (useCopy) setCopyFailed(src)
        else onError?.()
      }}
    />
  )
}
