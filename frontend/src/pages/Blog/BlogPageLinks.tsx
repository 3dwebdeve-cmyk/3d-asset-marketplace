import { Link } from 'react-router-dom'

import { blogPageLinks, blogPagePath } from '../../lib/blog'

/**
 * The front page's page numbers: real links, so search engines reach every post. The Worker draws
 * the same markup (worker/blogPages.ts, pageLinksHtml).
 */
export function BlogPageLinks({ page, pageCount }: { page: number; pageCount: number }) {
  if (pageCount <= 1) return null
  return (
    <nav className="blog-pages" aria-label="Blog pages">
      {page > 1 && (
        <Link className="blog-pages__step" to={blogPagePath(page - 1)} rel="prev">
          <span aria-hidden="true">‹</span>Newer posts
        </Link>
      )}
      <ol className="blog-pages__list">
        {blogPageLinks(page, pageCount).map((item, index) => (item === 'gap' ? (
          <li key={`gap-${index}`} className="blog-pages__gap" aria-hidden="true">…</li>
        ) : (
          <li key={item}>
            <Link className="blog-pages__page" to={blogPagePath(item)} aria-label={`Page ${item}`} aria-current={item === page ? 'page' : undefined}>
              {item}
            </Link>
          </li>
        )))}
      </ol>
      {page < pageCount && (
        <Link className="blog-pages__step" to={blogPagePath(page + 1)} rel="next">
          Older posts<span aria-hidden="true">›</span>
        </Link>
      )}
    </nav>
  )
}
