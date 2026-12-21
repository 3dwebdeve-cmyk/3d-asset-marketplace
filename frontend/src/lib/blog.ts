/**
 * The blog. Posts, categories, tags and authors live in the database and are written in the SEO
 * console (backend seo/blog.py); the public API serves the live ones:
 *   /api/v1/blog/               every live post (summaries), the categories and the tags in use
 *   /api/v1/blog/posts/<slug>/  one live post with its text and up to three related posts
 * The app's blog pages, the Worker's first HTML (worker/blogPages.ts), the blog sitemap
 * (/blog-sitemap.xml) and the RSS feed (/blog/feed.xml) all read these answers.
 * The post text format is in src/lib/blogBody.ts.
 */
import { catalogPagePath, readCatalogPage } from './modelCatalogSeo'

export interface BlogAuthor {
  name: string
  photo_url: string
  bio: string
  /** The whole team: an Organization in the structured data, not a Person. */
  is_team: boolean
}

export interface BlogTerm {
  slug: string
  name: string
}

export interface BlogPostSummary {
  slug: string
  /** The post's heading (h1). */
  title: string
  /** The Google title without the brand; empty = the title. */
  seo_title: string
  /** The summary on the blog's lists; the meta description when that is empty. */
  excerpt: string
  meta_description: string
  cover_url: string
  cover_alt: string
  /** ISO times. */
  published_at: string
  updated_at: string
  primary_category: BlogTerm | null
  categories: BlogTerm[]
  tags: BlogTerm[]
  author: BlogAuthor | null
  word_count: number
  reading_minutes: number
}

export interface BlogLink {
  label: string
  path: string
}

export interface BlogPostDetail extends BlogPostSummary {
  body: string
  /** A line under the cover (such as the model the render belongs to) and the page it links to. */
  cover_caption: string
  cover_caption_path: string
  /** The buttons at the end of the post. */
  next_links: BlogLink[]
  related: BlogPostSummary[]
}

export interface BlogCategory extends BlogTerm {
  description: string
  seo_title: string
  meta_description: string
  /** Live posts in it. */
  post_count: number
}

export interface BlogTag extends BlogTerm {
  post_count: number
}

export interface BlogIndex {
  /** Newest first. */
  posts: BlogPostSummary[]
  categories: BlogCategory[]
  tags: BlogTag[]
  list_index_min?: number
}

export const BLOG_PATH = '/blog'
export const BLOG_FEED_PATH = '/blog/feed.xml'
export const BLOG_SITEMAP_PATH = '/blog-sitemap.xml'
export const BLOG_API_PATH = '/api/v1/blog/'
/** The name the blog falls back to when a post has no author. */
export const BLOG_TEAM = 'AssetHive3D Team'

export function blogPostApiPath(slug: string): string {
  return `${BLOG_API_PATH}posts/${encodeURIComponent(slug)}/`
}

export const BLOG_SEO = {
  title: 'AssetHive3D Blog: 3D Model Tips, Guides & News',
  h1: 'AssetHive3D Blog',
  description:
    'News, tutorials and tips from AssetHive3D: how our 3D model marketplace works, what to check before you buy a model, and how custom 3D work is made.',
  intro:
    'News from AssetHive3D, step-by-step tutorials and practical tips for buying and using 3D models, plugins and custom 3D work.',
} as const

/** A blog address: lower-case letters, numbers and single hyphens. */
export const BLOG_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * A category or tag list with only a post or two is a thin list of links: it stays out of search
 * (noindex, and off the blog sitemap) until it has this many posts. Visitors can still open it.
 * The backend uses the same number (seo.blog.LIST_INDEX_MIN).
 */
export const BLOG_LIST_INDEX_MIN = 3

export function blogPostPath(slug: string): string {
  return `${BLOG_PATH}/${slug}`
}

export function blogCategoryPath(slug: string): string {
  return `${BLOG_PATH}/category/${slug}`
}

export function blogTagPath(slug: string): string {
  return `${BLOG_PATH}/tag/${slug}`
}

export function getBlogCategory(index: BlogIndex, slug: string): BlogCategory | undefined {
  return index.categories.find((category) => category.slug === slug)
}

export function getBlogTag(index: BlogIndex, slug: string): BlogTag | undefined {
  return index.tags.find((tag) => tag.slug === slug)
}

export function postsInCategory(index: BlogIndex, slug: string): BlogPostSummary[] {
  return index.posts.filter((post) => post.categories.some((category) => category.slug === slug))
}

export function postsWithTag(index: BlogIndex, slug: string): BlogPostSummary[] {
  return index.posts.filter((post) => post.tags.some((tag) => tag.slug === slug))
}

/** Categories that have at least one post: the others are not linked. */
export function categoriesWithPosts(index: BlogIndex): BlogCategory[] {
  return index.categories.filter((category) => category.post_count > 0)
}

export function isBlogListIndexable(postCount: number, index?: BlogIndex): boolean {
  return postCount >= (index?.list_index_min ?? BLOG_LIST_INDEX_MIN)
}

// --- The front page's pages ---------------------------------------------------------------------

/**
 * The front page shows its newest post large and this many below it (four rows of three on a
 * wide screen); each later page shows this many. Later pages are /blog?page=2, /blog?page=3, ...,
 * as the model catalog's are: each is indexable with its own canonical address and title.
 */
export const BLOG_PAGE_SIZE = 12

export interface BlogFrontPage {
  page: number
  pageCount: number
  /** The newest post, drawn large: on page one only. */
  featured?: BlogPostSummary
  /** The posts in the grid. */
  posts: BlogPostSummary[]
  /** How many posts come before this page's first one. */
  offset: number
}

export function blogPageCount(postCount: number): number {
  return Math.max(1, 1 + Math.ceil((postCount - 1 - BLOG_PAGE_SIZE) / BLOG_PAGE_SIZE))
}

/** The page number in the address: 1 when it is missing or not a whole number above 0. */
export function readBlogPage(params: URLSearchParams): number {
  return readCatalogPage(params)
}

/** /blog for page one, /blog?page=N after it. */
export function blogPagePath(page: number): string {
  return catalogPagePath(BLOG_PATH, page)
}

/** One page of the front page (posts newest first), or undefined past the last page. */
export function blogFrontPage(posts: readonly BlogPostSummary[], page: number): BlogFrontPage | undefined {
  const pageCount = blogPageCount(posts.length)
  if (page < 1 || page > pageCount) return undefined
  if (page === 1) return { page, pageCount, featured: posts[0], posts: posts.slice(1, 1 + BLOG_PAGE_SIZE), offset: 0 }
  const offset = 1 + BLOG_PAGE_SIZE * (page - 1)
  return { page, pageCount, posts: posts.slice(offset, offset + BLOG_PAGE_SIZE), offset }
}

/** The page numbers to link, with 'gap' where some are left out: all of them up to 7 pages,
 * else the first, the last, and the ones next to the current page. */
export function blogPageLinks(current: number, pageCount: number): Array<number | 'gap'> {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index + 1)
  const shown = [...new Set([1, current - 1, current, current + 1, pageCount])]
    .filter((page) => page >= 1 && page <= pageCount)
    .sort((a, b) => a - b)
  return shown.flatMap((page, index): Array<number | 'gap'> => {
    const left = index > 0 ? page - shown[index - 1] - 1 : 0
    // One page left out is shown itself: a "…" in its place would take the same room.
    return left === 0 ? [page] : left === 1 ? [page - 1, page] : ['gap', page]
  })
}

/** The newest change on the blog, or '' with no posts. */
export function newestBlogUpdate(posts: readonly BlogPostSummary[]): string {
  return posts.map((post) => post.updated_at).sort().reverse()[0] ?? ''
}

// The office and the posts' dates are in India time (IST); a date reads the same everywhere.
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' })
const ISO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })

/** "17 December 2026". */
export function formatBlogDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : DAY.format(date)
}

/** "2026-12-17", the day in IST. */
export function blogDay(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : ISO_DAY.format(date)
}

/** The post was changed on a later day than it came out. */
export function wasUpdatedLater(post: Pick<BlogPostSummary, 'published_at' | 'updated_at'>): boolean {
  return blogDay(post.updated_at) > blogDay(post.published_at)
}

export function blogAuthorName(post: Pick<BlogPostSummary, 'author'>): string {
  return post.author?.name || BLOG_TEAM
}

// --- Reading the API's answers ------------------------------------------------------------------

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function term(value: unknown): BlogTerm | null {
  const item = value as Partial<BlogTerm> | null
  return item && typeof item.slug === 'string' && BLOG_SLUG.test(item.slug) && typeof item.name === 'string'
    ? { slug: item.slug, name: item.name }
    : null
}

function terms(value: unknown): BlogTerm[] {
  return Array.isArray(value) ? value.map(term).filter((item): item is BlogTerm => item !== null) : []
}

function author(value: unknown): BlogAuthor | null {
  const item = value as Partial<BlogAuthor> | null
  if (!item || typeof item.name !== 'string' || !item.name) return null
  return { name: item.name, photo_url: text(item.photo_url), bio: text(item.bio), is_team: item.is_team === true }
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

/** A post summary from the API, or null when it is not one. */
export function readBlogPostSummary(value: unknown): BlogPostSummary | null {
  const item = value as Record<string, unknown> | null
  if (!item || typeof item.slug !== 'string' || !BLOG_SLUG.test(item.slug) || typeof item.title !== 'string') return null
  const published = text(item.published_at)
  if (Number.isNaN(Date.parse(published))) return null
  const updated = text(item.updated_at)
  return {
    slug: item.slug,
    title: item.title,
    seo_title: text(item.seo_title),
    excerpt: text(item.excerpt),
    meta_description: text(item.meta_description),
    cover_url: text(item.cover_url),
    cover_alt: text(item.cover_alt),
    published_at: published,
    updated_at: Number.isNaN(Date.parse(updated)) ? published : updated,
    primary_category: term(item.primary_category),
    categories: terms(item.categories),
    tags: terms(item.tags),
    author: author(item.author),
    word_count: count(item.word_count),
    reading_minutes: Math.max(1, count(item.reading_minutes)),
  }
}

/** The blog index from the API, or null when the answer is not one. */
export function readBlogIndex(value: unknown): BlogIndex | null {
  const item = value as Record<string, unknown> | null
  if (!item || !Array.isArray(item.posts) || !Array.isArray(item.categories)) return null
  return {
    posts: item.posts.map(readBlogPostSummary).filter((post): post is BlogPostSummary => post !== null),
    categories: item.categories.flatMap((raw): BlogCategory[] => {
      const base = term(raw)
      const data = raw as Record<string, unknown>
      return base ? [{
        ...base,
        description: text(data.description),
        seo_title: text(data.seo_title),
        meta_description: text(data.meta_description),
        post_count: count(data.post_count),
      }] : []
    }),
    tags: (Array.isArray(item.tags) ? item.tags : []).flatMap((raw): BlogTag[] => {
      const base = term(raw)
      return base ? [{ ...base, post_count: count((raw as Record<string, unknown>).post_count) }] : []
    }),
    list_index_min: typeof item.list_index_min === 'number' ? item.list_index_min : BLOG_LIST_INDEX_MIN,
  }
}

/** One post from the API, or null when the answer is not one. */
export function readBlogPost(value: unknown): BlogPostDetail | null {
  const summary = readBlogPostSummary(value)
  if (!summary) return null
  const item = value as Record<string, unknown>
  return {
    ...summary,
    body: text(item.body),
    cover_caption: text(item.cover_caption),
    cover_caption_path: text(item.cover_caption_path),
    next_links: (Array.isArray(item.next_links) ? item.next_links : []).flatMap((raw): BlogLink[] => {
      const link = raw as Partial<BlogLink> | null
      return link && typeof link.label === 'string' && typeof link.path === 'string' && link.path.startsWith('/') && !link.path.startsWith('//')
        ? [{ label: link.label, path: link.path }]
        : []
    }),
    related: (Array.isArray(item.related) ? item.related : []).map(readBlogPostSummary).filter((post): post is BlogPostSummary => post !== null),
  }
}
