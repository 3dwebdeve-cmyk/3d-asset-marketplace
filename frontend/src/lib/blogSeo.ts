/**
 * Head tags and structured data for the blog. The app's pages and the Worker (worker/blogPages.ts)
 * build them with these functions, so nothing changes when the app takes over.
 */
import {
  BLOG_PATH,
  BLOG_SEO,
  blogAuthorName,
  blogCategoryPath,
  blogPostPath,
  blogTagPath,
  isBlogListIndexable,
  type BlogCategory,
  type BlogIndex,
  type BlogPostDetail,
  type BlogPostSummary,
  type BlogTag,
} from './blog'
import { pictureCopy } from './pictureCopies'
import {
  absoluteUrl,
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  buildPageTitle,
  getSiteUrl,
  organizationId,
  SITE_NAME,
} from './seo'

/** Social previews ask for about 1200 px; the stored render can be 20 MB. */
export const BLOG_SOCIAL_IMAGE_WIDTH = 1200

type Crumb = { name: string; path: string }
export type BlogPage = { post: Pick<BlogPostSummary, 'slug' | 'title'> } | { category: BlogCategory } | { tag: BlogTag }

/** An entity inside a @graph: the page adds the @context once for the whole graph. */
function entity(data: Record<string, unknown>): Record<string, unknown> {
  const { '@context': _context, ...rest } = data
  return rest
}

export function blogCrumbs(page?: BlogPage): Crumb[] {
  const trail = [{ name: 'Home', path: '/' }, { name: 'Blog', path: BLOG_PATH }]
  if (!page) return trail
  if ('post' in page) return [...trail, { name: page.post.title, path: blogPostPath(page.post.slug) }]
  if ('category' in page) return [...trail, { name: page.category.name, path: blogCategoryPath(page.category.slug) }]
  return [...trail, { name: `Tagged: ${page.tag.name}`, path: blogTagPath(page.tag.slug) }]
}

export function blogCoverImage(post: Pick<BlogPostSummary, 'cover_url'>): string {
  return post.cover_url ? pictureCopy(post.cover_url, BLOG_SOCIAL_IMAGE_WIDTH) : ''
}

export function blogIndexMeta() {
  return { title: buildPageTitle(BLOG_SEO.title), description: BLOG_SEO.description, canonicalPath: BLOG_PATH }
}

export function blogCategoryMeta(category: BlogCategory, index?: BlogIndex) {
  return {
    title: buildPageTitle(category.seo_title || `Blog: ${category.name}`),
    description: category.meta_description || category.description || BLOG_SEO.description,
    canonicalPath: blogCategoryPath(category.slug),
    // Too few posts make a thin page: it stays out of search until it has enough (blog.ts).
    ...(isBlogListIndexable(category.post_count, index) ? {} : { robots: 'noindex, follow' }),
  }
}

export function blogTagIntro(tag: BlogTag): string {
  return `Posts on the AssetHive3D blog tagged ${tag.name}: news, tutorials and tips for buying and using 3D models.`
}

export function blogTagMeta(tag: BlogTag, index?: BlogIndex) {
  return {
    title: buildPageTitle(`Blog: ${tag.name}`),
    description: blogTagIntro(tag),
    canonicalPath: blogTagPath(tag.slug),
    ...(isBlogListIndexable(tag.post_count, index) ? {} : { robots: 'noindex, follow' }),
  }
}

export function blogPostMeta(post: BlogPostSummary) {
  return {
    title: buildPageTitle(post.seo_title || post.title),
    description: post.meta_description || post.excerpt,
    canonicalPath: blogPostPath(post.slug),
    keywords: post.tags.map((tag) => tag.name),
    image: blogCoverImage(post) || undefined,
    imageAlt: post.cover_alt || undefined,
    article: {
      published: post.published_at,
      modified: post.updated_at,
      section: post.primary_category?.name ?? '',
    },
  }
}

function authorEntity(post: BlogPostSummary, origin: string): Record<string, unknown> {
  const author = post.author
  if (!author || author.is_team) {
    return { '@type': 'Organization', name: blogAuthorName(post), url: absoluteUrl('/about', origin) }
  }
  return {
    '@type': 'Person',
    name: author.name,
    ...(author.photo_url ? { image: author.photo_url } : {}),
    ...(author.bio ? { description: author.bio } : {}),
  }
}

/** A BlogPosting for one post, published by the site. */
export function buildBlogPostGraph(post: BlogPostDetail | BlogPostSummary, origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl(blogPostPath(post.slug), origin)
  const image = blogCoverImage(post)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'BlogPosting', '@id': `${url}#article`, mainEntityOfPage: url, url,
        headline: post.title,
        description: post.meta_description || post.excerpt,
        ...(image ? { image: [image] } : {}),
        datePublished: post.published_at,
        dateModified: post.updated_at,
        ...(post.primary_category ? { articleSection: post.primary_category.name } : {}),
        ...(post.tags.length ? { keywords: post.tags.map((tag) => tag.name).join(', ') } : {}),
        wordCount: post.word_count,
        inLanguage: 'en',
        author: authorEntity(post, origin),
        publisher: { '@id': organizationId(origin) },
        isPartOf: { '@type': 'Blog', '@id': `${absoluteUrl(BLOG_PATH, origin)}#blog`, name: BLOG_SEO.h1, url: absoluteUrl(BLOG_PATH, origin) },
      },
      { ...entity(buildBreadcrumbJsonLd(blogCrumbs({ post }), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}

function postList(posts: readonly BlogPostSummary[], origin: string) {
  return {
    '@type': 'ItemList',
    itemListElement: posts.map((post, index) => ({
      '@type': 'ListItem', position: index + 1, name: post.title, url: absoluteUrl(blogPostPath(post.slug), origin),
    })),
  }
}

/** The blog's front page: a Blog that lists every post. */
export function buildBlogIndexGraph(index: BlogIndex, origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl(BLOG_PATH, origin)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'Blog', '@id': `${url}#blog`, url,
        name: BLOG_SEO.h1, description: BLOG_SEO.description, inLanguage: 'en',
        publisher: { '@id': organizationId(origin) },
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: origin },
        breadcrumb: { '@id': `${url}#breadcrumbs` },
        mainEntity: postList(index.posts, origin),
      },
      { ...entity(buildBreadcrumbJsonLd(blogCrumbs(), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}

/** One category or tag: a CollectionPage of its posts. */
export function buildBlogListGraph(
  page: { category: BlogCategory } | { tag: BlogTag },
  posts: readonly BlogPostSummary[],
  origin = getSiteUrl(),
): Record<string, unknown> {
  const isCategory = 'category' in page
  const path = isCategory ? blogCategoryPath(page.category.slug) : blogTagPath(page.tag.slug)
  const url = absoluteUrl(path, origin)
  const name = isCategory ? page.category.name : `Posts tagged ${page.tag.name}`
  const description = isCategory ? (page.category.meta_description || page.category.description) : blogTagIntro(page.tag)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'CollectionPage', '@id': `${url}#webpage`, url,
        name, description, inLanguage: 'en',
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: origin },
        breadcrumb: { '@id': `${url}#breadcrumbs` },
        mainEntity: postList(posts, origin),
      },
      { ...entity(buildBreadcrumbJsonLd(blogCrumbs(page), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}
