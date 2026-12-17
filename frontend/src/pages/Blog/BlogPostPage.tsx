import { Link, useParams } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import {
  BLOG_AUTHOR,
  BLOG_PATH,
  blogCategoryPath,
  blogPostPath,
  blogReadingMinutes,
  formatBlogDate,
  getBlogCategory,
  getBlogPost,
  plainInline,
  relatedBlogPosts,
  sectionId,
  type BlogPost,
} from '../../lib/blog'
import { blogCrumbs, blogPostMeta, buildBlogPostGraph } from '../../lib/blogSeo'
import { pictureCopy, pictureSrcSet } from '../../lib/pictureCopies'
import { productPath } from '../../lib/productPage'
import { absoluteUrl, getSiteUrl } from '../../lib/seo'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { BlogPostCard } from './BlogPostCard'
import { BlogCrumbs, BlogText } from './BlogText'
import '../../styles/blog.css'

const COVER_WIDTHS = [640, 960, 1280, 1600] as const
const COVER_SIZES = '(min-width: 50rem) 48rem, calc(100vw - 2rem)'
/** Long posts get a list of their sections at the top. */
const CONTENTS_FROM = 5

/** Plain links to share the post: no script from another site is loaded. */
function ShareLinks({ post }: { post: BlogPost }) {
  // While the build renders the page there is no site address, and a share link needs one.
  if (!getSiteUrl()) return null
  const url = encodeURIComponent(absoluteUrl(blogPostPath(post.slug)))
  const text = encodeURIComponent(post.h1)
  const links: [string, string][] = [
    ['X', `https://twitter.com/intent/tweet?url=${url}&text=${text}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${url}`],
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${url}`],
    ['Email', `mailto:?subject=${text}&body=${url}`],
  ]
  return (
    <div className="blog-post__share">
      <h2>Share this post</h2>
      <ul>
        {links.map(([label, href]) => (
          <li key={label}>
            <a href={href} target={label === 'Email' ? undefined : '_blank'} rel="noopener noreferrer">{label}</a>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function BlogPostPage() {
  const { slug = '' } = useParams()
  const post = getBlogPost(slug)
  // An unknown address, or one in another letter case, is not a second copy of a post.
  const found = post && post.slug === slug ? post : undefined

  useDocumentSeo(found
    ? { ...blogPostMeta(found), ogType: 'article', structuredData: buildBlogPostGraph(found) }
    : { title: '404 - Page Not Found', robots: 'noindex, nofollow' })

  if (!found) return <NotFoundPage />
  const category = getBlogCategory(found.category)
  const related = relatedBlogPosts(found)
  const showContents = found.sections.length >= CONTENTS_FROM

  return (
    <main className="blog-page blog-page--post">
      <article className="blog-post">
        <header className="blog-post__header">
          <BlogCrumbs crumbs={blogCrumbs({ post: found })} lastLabel={found.title} />
          {category && <Link className="blog-post__category" to={blogCategoryPath(category.slug)}>{category.name}</Link>}
          <h1>{found.h1}</h1>
          <p className="blog-post__meta">
            By {BLOG_AUTHOR}
            <span aria-hidden="true"> · </span>
            <time dateTime={found.published}>{formatBlogDate(found.published)}</time>
            {found.updated !== found.published && (
              <>
                <span aria-hidden="true"> · </span>
                Updated <time dateTime={found.updated}>{formatBlogDate(found.updated)}</time>
              </>
            )}
            <span aria-hidden="true"> · </span>
            {blogReadingMinutes(found)} min read
          </p>
        </header>

        <figure className="blog-post__cover">
          <img
            src={pictureCopy(found.cover.src, 1280)}
            srcSet={pictureSrcSet(found.cover.src, COVER_WIDTHS)}
            sizes={COVER_SIZES}
            alt={found.cover.alt}
            width={1600}
            height={900}
            fetchPriority="high"
            decoding="async"
          />
          <figcaption>
            Cover: <Link to={productPath(found.cover.modelSlug)}>{found.cover.modelName} 3D model</Link>
          </figcaption>
        </figure>

        <div className="blog-post__body">
          {found.intro.map((text) => <p key={text} className="blog-post__intro"><BlogText text={text} /></p>)}

          {showContents && (
            <nav className="blog-post__contents" aria-label="In this post">
              <h2>In this post</h2>
              <ol>
                {found.sections.map((section) => (
                  <li key={section.heading}><a href={`#${sectionId(section.heading)}`}>{plainInline(section.heading)}</a></li>
                ))}
              </ol>
            </nav>
          )}

          {found.sections.map((section) => (
            <section key={section.heading} aria-labelledby={sectionId(section.heading)}>
              <h2 id={sectionId(section.heading)}><BlogText text={section.heading} /></h2>
              {section.paragraphs?.map((text) => <p key={text}><BlogText text={text} /></p>)}
              {section.list && <ul>{section.list.map((item) => <li key={item}><BlogText text={item} /></li>)}</ul>}
              {section.steps && <ol>{section.steps.map((item) => <li key={item}><BlogText text={item} /></li>)}</ol>}
              {section.after?.map((text) => <p key={text}><BlogText text={text} /></p>)}
            </section>
          ))}

          <aside className="blog-post__next" aria-label="What to do next">
            <h2>Explore AssetHive3D</h2>
            <div className="blog-post__actions">
              {found.actions.map((action, index) => (
                <Link key={action.path} className={`blog-post__action${index === 0 ? ' blog-post__action--primary' : ''}`} to={action.path}>
                  {action.label}
                </Link>
              ))}
            </div>
          </aside>

          <ShareLinks post={found} />

          <p className="blog-post__author">
            Written by the <strong>{BLOG_AUTHOR}</strong>. <Link to="/about">About AssetHive3D</Link>
          </p>
        </div>
      </article>

      {related.length > 0 && (
        <section className="blog-post__related" aria-labelledby="blog-related-title">
          <div className="blog-page__inner">
            <h2 id="blog-related-title">More from the blog</h2>
            <div className="blog-page__grid">
              {related.map((item) => <BlogPostCard key={item.slug} post={item} heading="h3" />)}
            </div>
            <p className="blog-post__all"><Link to={BLOG_PATH}>All blog posts</Link></p>
          </div>
        </section>
      )}
    </main>
  )
}
