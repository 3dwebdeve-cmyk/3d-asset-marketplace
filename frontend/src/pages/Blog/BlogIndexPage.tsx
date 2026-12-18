import { Link, useParams } from 'react-router-dom'

import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { useBlogIndex } from '../../hooks/useBlogIndex'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import {
  BLOG_PATH,
  BLOG_SEO,
  blogCategoryPath,
  categoriesWithPosts,
  getBlogCategory,
  getBlogTag,
  postsInCategory,
  postsWithTag,
  type BlogIndex,
} from '../../lib/blog'
import {
  blogCategoryMeta,
  blogCrumbs,
  blogIndexMeta,
  blogTagIntro,
  blogTagMeta,
  buildBlogIndexGraph,
  buildBlogListGraph,
} from '../../lib/blogSeo'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { BlogPostCard } from './BlogPostCard'
import { BlogCrumbs } from './BlogText'
import '../../styles/blog.css'


type ListPage =
  | { kind: 'index' }
  | { kind: 'category'; category: NonNullable<ReturnType<typeof getBlogCategory>> }
  | { kind: 'tag'; tag: NonNullable<ReturnType<typeof getBlogTag>> }
  | { kind: 'missing' }

function findPage(index: BlogIndex, categorySlug?: string, tagSlug?: string): ListPage {
  if (categorySlug !== undefined) {
    const category = getBlogCategory(index, categorySlug)
    return category ? { kind: 'category', category } : { kind: 'missing' }
  }
  if (tagSlug !== undefined) {
    const tag = getBlogTag(index, tagSlug)
    return tag ? { kind: 'tag', tag } : { kind: 'missing' }
  }
  return { kind: 'index' }
}

function listSeo(index: BlogIndex | undefined, page: ListPage | undefined) {
  if (!index || !page) return blogIndexMeta()
  if (page.kind === 'missing') return { title: '404 - Page Not Found', robots: 'noindex, nofollow' }
  if (page.kind === 'category') {
    return { ...blogCategoryMeta(page.category, index), structuredData: buildBlogListGraph({ category: page.category }, postsInCategory(index, page.category.slug)) }
  }
  if (page.kind === 'tag') {
    return { ...blogTagMeta(page.tag, index), structuredData: buildBlogListGraph({ tag: page.tag }, postsWithTag(index, page.tag.slug)) }
  }
  return { ...blogIndexMeta(), structuredData: buildBlogIndexGraph(index) }
}

/** /blog, /blog/category/<slug> and /blog/tag/<slug>. */
export function BlogIndexPage() {
  const { categorySlug, tagSlug } = useParams()
  const query = useBlogIndex()
  const index = query.data
  const page = index ? findPage(index, categorySlug, tagSlug) : undefined

  useDocumentSeo(listSeo(index, page))

  if (page?.kind === 'missing') return <NotFoundPage />

  const category = page?.kind === 'category' ? page.category : undefined
  const tag = page?.kind === 'tag' ? page.tag : undefined
  const heading = category ? category.name : tag ? `Posts tagged ${tag.name}` : BLOG_SEO.h1
  const intro = category ? category.description : tag ? blogTagIntro(tag) : BLOG_SEO.intro
  const crumbs = category ? blogCrumbs({ category }) : tag ? blogCrumbs({ tag }) : blogCrumbs()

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
  // The front page shows its newest post large; a category or tag lists its posts alike.
  const featured = isList ? undefined : posts[0]
  const rest = isList ? posts : posts.slice(1)
  return (
    <>
      {featured && <BlogPostCard post={featured} featured />}
      {rest.length > 0 && (
        <div className="blog-page__grid">
          {rest.map((post, position) => <BlogPostCard key={post.slug} post={post} eager={!featured && position === 0} />)}
        </div>
      )}
    </>
  )
}
