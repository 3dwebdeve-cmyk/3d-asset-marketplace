import { Link } from 'react-router-dom'

import {
  blogCategoryPath,
  blogPostPath,
  blogReadingMinutes,
  formatBlogDate,
  getBlogCategory,
  type BlogPost,
} from '../../lib/blog'
import { CARD_SIZES, CARD_WIDTHS, pictureCopy, pictureSrcSet } from '../../lib/pictureCopies'

/** One post on the blog's lists. The featured one is wider. The first card on screen (`eager`)
 * loads its picture at once: it is likely the largest thing in the first view. */
export function BlogPostCard({ post, featured = false, eager = featured, heading: Heading = 'h2' }: {
  post: BlogPost
  featured?: boolean
  eager?: boolean
  /** h3 under a section that has its own h2. */
  heading?: 'h2' | 'h3'
}) {
  const category = getBlogCategory(post.category)
  const path = blogPostPath(post.slug)
  return (
    <article className={`blog-card${featured ? ' blog-card--featured' : ''}`}>
      <Link className="blog-card__picture" to={path} tabIndex={-1} aria-hidden="true">
        <img
          src={pictureCopy(post.cover.src, featured ? 960 : 640)}
          srcSet={pictureSrcSet(post.cover.src, CARD_WIDTHS)}
          sizes={featured ? '(min-width: 900px) 36rem, 92vw' : CARD_SIZES}
          alt=""
          width={1600}
          height={900}
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : undefined}
          decoding="async"
        />
      </Link>
      <div className="blog-card__body">
        {category && <Link className="blog-card__category" to={blogCategoryPath(category.slug)}>{category.name}</Link>}
        <Heading className="blog-card__title"><Link to={path}>{post.h1}</Link></Heading>
        <p className="blog-card__summary">{post.description}</p>
        <p className="blog-card__meta">
          <time dateTime={post.published}>{formatBlogDate(post.published)}</time>
          <span aria-hidden="true"> · </span>
          {blogReadingMinutes(post)} min read
        </p>
      </div>
    </article>
  )
}
