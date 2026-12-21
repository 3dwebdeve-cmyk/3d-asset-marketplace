import { useLayoutEffect, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { useBlogIndex } from '../../hooks/useBlogIndex'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import {
  BLOG_PATH,
  BLOG_SEO,
  blogCategoryPath,
  blogFrontPage,
  categoriesWithPosts,
  getBlogCategory,
  getBlogTag,
  postsInCategory,
  postsWithTag,
  readBlogPage,
  type BlogFrontPage,
  type BlogIndex,
} from '../../lib/blog'
import {
  blogCategoryMeta,
  blogCrumbs,
  blogIndexCrumbs,
  blogIndexMeta,
  blogTagIntro,
  blogTagMeta,
  buildBlogIndexGraph,
  buildBlogListGraph,
} from '../../lib/blogSeo'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { BlogPageLinks } from './BlogPageLinks'
import { BlogPostCard } from './BlogPostCard'
import { BlogCrumbs } from './BlogText'
import '../../styles/blog.css'


type ListPage =
  | { kind: 'index'; front: BlogFrontPage }
  | { kind: 'category'; category: NonNullable<ReturnType<typeof getBlogCategory>> }
  | { kind: 'tag'; tag: NonNullable<ReturnType<typeof getBlogTag>> }
  | { kind: 'missing' }

function findPage(index: BlogIndex, pageNumber: number, categorySlug?: string, tagSlug?: string): ListPage {
  if (categorySlug !== undefined) {
    const category = getBlogCategory(index, categorySlug)
    return category ? { kind: 'category', category } : { kind: 'missing' }
  }
  if (tagSlug !== undefined) {
    const tag = getBlogTag(index, tagSlug)
    return tag ? { kind: 'tag', tag } : { kind: 'missing' }
  }
  // Past the last page (an old link after posts were taken down): not found, as the Worker answers.
  const front = blogFrontPage(index.posts, pageNumber)
  return front ? { kind: 'index', front } : { kind: 'missing' }
}

function listSeo(index: BlogIndex | undefined, page: ListPage | undefined, pageNumber: number) {
  if (!index || !page) return blogIndexMeta(pageNumber)
  if (page.kind === 'missing') return { title: '404 - Page Not Found', robots: 'noindex, nofollow' }
  if (page.kind === 'category') {
    return { ...blogCategoryMeta(page.category, index), structuredData: buildBlogListGraph({ category: page.category }, postsInCategory(index, page.category.slug)) }
  }
  if (page.kind === 'tag') {
    return { ...blogTagMeta(page.tag, index), structuredData: buildBlogListGraph({ tag: page.tag }, postsWithTag(index, page.tag.slug)) }
  }
  return { ...blogIndexMeta(page.front.page), structuredData: buildBlogIndexGraph(page.front) }
}

/** /blog (with ?page=N after page one), /blog/category/<slug> and /blog/tag/<slug>. */
export function BlogIndexPage() {
  const { categorySlug, tagSlug } = useParams()
  const [searchParams] = useSearchParams()
  // Only the front page has page numbers; a category or tag lists all its posts.
  const isFront = categorySlug === undefined && tagSlug === undefined
  const pageNumber = isFront ? readBlogPage(searchParams) : 1
  const query = useBlogIndex()
  const index = query.data
  const page = index ? findPage(index, pageNumber, categorySlug, tagSlug) : undefined

  useDocumentSeo(listSeo(index, page, pageNumber))

  // A move between pages keeps the address's path, so the app's ScrollToTop does not run: start
  // the new page at the top here.
  const shownPage = useRef(pageNumber)
  useLayoutEffect(() => {
    if (shownPage.current === pageNumber) return
    shownPage.current = pageNumber
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pageNumber])

  if (page?.kind === 'missing') return <NotFoundPage />

  const category = page?.kind === 'category' ? page.category : undefined
  const tag = page?.kind === 'tag' ? page.tag : undefined
  const heading = category ? category.name : tag ? `Posts tagged ${tag.name}` : BLOG_SEO.h1
  const intro = category ? category.description : tag ? blogTagIntro(tag) : BLOG_SEO.intro
  const crumbs = category ? blogCrumbs({ category }) : tag ? blogCrumbs({ tag }) : blogIndexCrumbs(pageNumber)

  return (
    <main className="blog-page">
      <header className="blog-page__hero">
        <div className="blog-page__hero-inner">
          <BlogCrumbs crumbs={crumbs} />
          <h1>{heading}</h1>
          <p>{intro}</p>
          {index && (
            <nav className="blog-page__categories" aria-label="Blog categories">
              <Link to={BLOG_PATH} aria-current={category || tag ? undefined : 'page'}>All posts</Link>
              {categoriesWithPosts(index).map((item) => (
                <Link key={item.slug} to={blogCategoryPath(item.slug)} aria-current={item.slug === category?.slug ? 'page' : undefined}>
                  {item.name}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </header>

      <div className="blog-page__inner">
        {index && page ? <PostList index={index} page={page} /> : query.isError ? (
          <ErrorState title="The blog could not be loaded" error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <div className="blog-page__loading"><Spinner /></div>
        )}
      </div>
    </main>
  )
}

function PostList({ index, page }: { index: BlogIndex; page: ListPage }) {
  const isList = page.kind === 'category' || page.kind === 'tag'
  const front = page.kind === 'index' ? page.front : undefined
  const posts = page.kind === 'category' ? postsInCategory(index, page.category.slug)
    : page.kind === 'tag' ? postsWithTag(index, page.tag.slug)
      : index.posts
  if (posts.length === 0) {
    return (
      <div className="blog-page__empty">
        <p>{page.kind === 'category' ? 'There are no posts in this category yet.' : 'There are no posts yet.'}</p>
        {isList && <p><Link to={BLOG_PATH}>See all blog posts</Link></p>}
      </div>
    )
  }
  // Page one of the front page shows its newest post large; later pages, a category or a tag
  // list their posts alike.
  const featured = front?.featured
  const rest = front ? front.posts : posts
  return (
    <>
      {featured && <BlogPostCard post={featured} featured />}
      {rest.length > 0 && (
        <div className="blog-page__grid">
          {rest.map((post, position) => <BlogPostCard key={post.slug} post={post} eager={!featured && position === 0} />)}
        </div>
      )}
      {front && <BlogPageLinks page={front.page} pageCount={front.pageCount} />}
    </>
  )
}
