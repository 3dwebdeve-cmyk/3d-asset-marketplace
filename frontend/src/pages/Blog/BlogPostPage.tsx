import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'

import { blogPostQueryKey, getBlogPost } from '../../api/blogApi'
import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { isHttpNotFound } from '../../lib/apiError'
import {
  BLOG_PATH,
  BLOG_SLUG,
  blogAuthorName,
  blogCategoryPath,
  blogTagPath,
  formatBlogDate,
  wasUpdatedLater,
  type BlogPostDetail,
} from '../../lib/blog'
import { blogSections, parseBlogBody, plainInline } from '../../lib/blogBody'
import { blogCrumbs, blogPostMeta, buildBlogPostGraph } from '../../lib/blogSeo'
import { initialBlogPost, initialDataTime } from '../../lib/initialData'
import { pictureCopy, pictureSrcSet } from '../../lib/pictureCopies'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { BlogBlocks } from './BlogBody'
import { BlogPostCard } from './BlogPostCard'
import { BlogCrumbs, BlogText } from './BlogText'
import '../../styles/blog.css'

const COVER_WIDTHS = [640, 960, 1280, 1600] as const
const COVER_SIZES = '(min-width: 50rem) 48rem, calc(100vw - 2rem)'
/** Long posts get a list of their sections at the top. */
export const CONTENTS_FROM = 5

/** One post as readers see it. The console's preview shows unpublished posts with it too
 * (pages/Seo/SeoBlogPreviewPage.tsx). The Worker writes the same markup (worker/blogPages.ts). */
export function BlogPostView({ post, banner }: { post: BlogPostDetail; banner?: ReactNode }) {
  const { intro, sections } = blogSections(parseBlogBody(post.body))
  const category = post.primary_category
  const showContents = sections.length >= CONTENTS_FROM
  const author = post.author

  return (
    <main className="blog-page blog-page--post">
      {banner}
      <article className="blog-post">
        <header className="blog-post__header">
          <BlogCrumbs crumbs={blogCrumbs({ post })} lastLabel={post.seo_title || post.title} />
          {category && <Link className="blog-post__category" to={blogCategoryPath(category.slug)}>{category.name}</Link>}
          <h1>{post.title}</h1>
          <p className="blog-post__meta">
            By {blogAuthorName(post)}
            <span aria-hidden="true"> · </span>
            <time dateTime={post.published_at}>{formatBlogDate(post.published_at)}</time>
            {wasUpdatedLater(post) && (
              <>
                <span aria-hidden="true"> · </span>
                Updated <time dateTime={post.updated_at}>{formatBlogDate(post.updated_at)}</time>
              </>
            )}
            <span aria-hidden="true"> · </span>
            {post.reading_minutes} min read
          </p>
        </header>

        {post.cover_url && (
          <figure className="blog-post__cover">
            <img
              src={pictureCopy(post.cover_url, 1280)}
              srcSet={pictureSrcSet(post.cover_url, COVER_WIDTHS)}
              sizes={COVER_SIZES}
              alt={post.cover_alt}
              width={1600}
              height={900}
              fetchPriority="high"
              decoding="async"
            />
            {post.cover_caption && (
              <figcaption>
                Cover: {post.cover_caption_path ? <Link to={post.cover_caption_path}>{post.cover_caption}</Link> : post.cover_caption}
              </figcaption>
            )}
          </figure>
        )}

        <div className="blog-post__body">
          <BlogBlocks blocks={intro} intro />

          {showContents && (
            <nav className="blog-post__contents" aria-label="In this post">
              <h2>In this post</h2>
              <ol>
                {sections.map((section) => (
                  <li key={section.id}><a href={`#${section.id}`}>{plainInline(section.heading)}</a></li>
                ))}
              </ol>
            </nav>
          )}

          {sections.map((section) => (
            <section key={section.id} aria-labelledby={section.id}>
              <h2 id={section.id}><BlogText text={section.heading} /></h2>
              <BlogBlocks blocks={section.blocks} />
            </section>
          ))}

          {post.tags.length > 0 && (
            <nav className="blog-post__tags" aria-label="Tags">
              <h2>Tags</h2>
              <ul>
                {post.tags.map((tag) => <li key={tag.slug}><Link to={blogTagPath(tag.slug)}>{tag.name}</Link></li>)}
              </ul>
            </nav>
          )}

          {post.next_links.length > 0 && (
            <aside className="blog-post__next" aria-label="What to do next">
              <h2>Explore AssetHive3D</h2>
              <div className="blog-post__actions">
                {post.next_links.map((action, index) => (
                  <Link key={`${action.path}-${index}`} className={`blog-post__action${index === 0 ? ' blog-post__action--primary' : ''}`} to={action.path}>
                    {action.label}
                  </Link>
                ))}
              </div>
            </aside>
          )}

          {author && !author.is_team ? (
            <div className="blog-post__author blog-post__author--person">
              {author.photo_url && <img src={pictureCopy(author.photo_url, 160)} alt="" width={64} height={64} loading="lazy" decoding="async" />}
              <p>
                Written by <strong>{author.name}</strong>.{author.bio ? ` ${author.bio}` : ''}
              </p>
            </div>
          ) : (
            <p className="blog-post__author">
              Written by the <strong>{blogAuthorName(post)}</strong>. <Link to="/about">About AssetHive3D</Link>
            </p>
          )}
        </div>
      </article>

      {post.related.length > 0 && (
        <section className="blog-post__related" aria-labelledby="blog-related-title">
          <div className="blog-page__inner">
            <h2 id="blog-related-title">More from the blog</h2>
            <div className="blog-page__grid">
              {post.related.map((item) => <BlogPostCard key={item.slug} post={item} heading="h3" />)}
            </div>
            <p className="blog-post__all"><Link to={BLOG_PATH}>All blog posts</Link></p>
          </div>
        </section>
      )}
    </main>
  )
}

export function BlogPostPage() {
  const { slug = '' } = useParams()
  // An address in another letter case, or with other characters, is not a second copy of a post.
  const valid = BLOG_SLUG.test(slug)
  const query = useQuery({
    queryKey: blogPostQueryKey(slug),
    queryFn: () => getBlogPost(slug),
    enabled: valid,
    initialData: () => initialBlogPost(slug),
    initialDataUpdatedAt: initialDataTime,
  })
  const post = query.data
  const missing = !valid || isHttpNotFound(query.error)

  useDocumentSeo(post
    ? { ...blogPostMeta(post), ogType: 'article', structuredData: buildBlogPostGraph(post) }
    : missing
      ? { title: '404 - Page Not Found', robots: 'noindex, nofollow' }
      : { title: 'Blog | AssetHive3D' })

  if (missing) return <NotFoundPage />
  if (post) return <BlogPostView post={post} />
  return (
    <main className="blog-page blog-page--post">
      <div className="blog-page__inner">
        {query.isError
          ? <ErrorState title="This post could not be loaded" error={query.error} onRetry={() => void query.refetch()} />
          : <div className="blog-page__loading"><Spinner /></div>}
      </div>
    </main>
  )
}
