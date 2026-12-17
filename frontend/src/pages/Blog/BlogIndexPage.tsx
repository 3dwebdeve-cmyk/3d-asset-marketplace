import { Link, useParams } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import {
  BLOG_PATH,
  BLOG_SEO,
  blogCategoryPath,
  categoriesWithPosts,
  getBlogCategory,
  postsInCategory,
  sortedBlogPosts,
} from '../../lib/blog'
import {
  blogCategoryMeta,
  blogCrumbs,
  blogIndexMeta,
  buildBlogCategoryGraph,
  buildBlogIndexGraph,
} from '../../lib/blogSeo'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { BlogPostCard } from './BlogPostCard'
import { BlogCrumbs } from './BlogText'
import '../../styles/blog.css'

/** /blog, and /blog/category/<slug> when the route names a category. */
export function BlogIndexPage() {
  const { categorySlug } = useParams()
  const category = categorySlug === undefined ? undefined : getBlogCategory(categorySlug)
  // An unknown category, or one in another letter case, is not a second copy of a page.
  const missing = categorySlug !== undefined && (!category || category.slug !== categorySlug)

  useDocumentSeo(missing
    ? { title: '404 - Page Not Found', robots: 'noindex, nofollow' }
    : category
      ? { ...blogCategoryMeta(category), structuredData: buildBlogCategoryGraph(category) }
      : { ...blogIndexMeta(), structuredData: buildBlogIndexGraph() })

  if (missing) return <NotFoundPage />

  const posts = category ? postsInCategory(category.slug) : sortedBlogPosts()
  // The front page shows its newest post large; a category lists its posts alike.
  const featured = category ? undefined : posts[0]
  const rest = category ? posts : posts.slice(1)
  const crumbs = category ? blogCrumbs({ category }) : blogCrumbs()

  return (
    <main className="blog-page">
      <header className="blog-page__hero">
        <div className="blog-page__hero-inner">
          <BlogCrumbs crumbs={crumbs} />
          <h1>{category ? category.name : BLOG_SEO.h1}</h1>
          <p>{category ? category.description : BLOG_SEO.intro}</p>
          <nav className="blog-page__categories" aria-label="Blog categories">
            <Link to={BLOG_PATH} aria-current={category ? undefined : 'page'}>All posts</Link>
            {categoriesWithPosts().map((item) => (
              <Link key={item.slug} to={blogCategoryPath(item.slug)} aria-current={item.slug === category?.slug ? 'page' : undefined}>
                {item.name}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <div className="blog-page__inner">
        {posts.length === 0 ? (
          <div className="blog-page__empty">
            <p>There are no posts in this category yet.</p>
            <p><Link to={BLOG_PATH}>See all blog posts</Link></p>
          </div>
        ) : (
          <>
            {featured && <BlogPostCard post={featured} featured />}
            {rest.length > 0 && (
              <div className="blog-page__grid">
                {rest.map((post, index) => <BlogPostCard key={post.slug} post={post} eager={!featured && index === 0} />)}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  )
}
