import type { BlogBlock } from '../../lib/blogBody'
import { pictureCopy, pictureSrcSet } from '../../lib/pictureCopies'
import { BlogText } from './BlogText'

const FIGURE_WIDTHS = [640, 960, 1280] as const
const FIGURE_SIZES = '(min-width: 50rem) 48rem, calc(100vw - 2rem)'

/** A run of a post's blocks: paragraphs, lists, smaller headings and pictures. The Worker writes
 * the same markup (worker/blogPages.ts). */
export function BlogBlocks({ blocks, intro = false }: { blocks: readonly BlogBlock[]; intro?: boolean }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.kind === 'paragraph') {
          return <p key={index} className={intro ? 'blog-post__intro' : undefined}><BlogText text={block.text} /></p>
        }
        if (block.kind === 'heading') {
          return <h3 key={index} id={block.id}><BlogText text={block.text} /></h3>
        }
        if (block.kind === 'list') {
          const items = block.items.map((item, itemIndex) => <li key={itemIndex}><BlogText text={item} /></li>)
          return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>
        }
        return (
          <figure key={index} className="blog-post__figure">
            <img
              src={pictureCopy(block.src, 1280)}
              srcSet={pictureSrcSet(block.src, FIGURE_WIDTHS)}
              sizes={FIGURE_SIZES}
              alt={block.alt}
              loading="lazy"
              decoding="async"
            />
          </figure>
        )
      })}
    </>
  )
}
