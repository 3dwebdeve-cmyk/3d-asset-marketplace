/**
 * Head tags and structured data for the blog. The app's pages and the Worker (worker/blogPages.ts)
 * build them with these functions, so nothing changes when the app takes over.
 */
import {
  BLOG_AUTHOR,
  BLOG_PATH,
  BLOG_SEO,
  blogCategoryPath,
  blogPostPath,
  blogWordCount,
  getBlogCategory,
  isBlogCategoryIndexable,
  postsInCategory,
  sortedBlogPosts,
  type BlogCategory,
  type BlogPost,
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

/** An entity inside a @graph: the page adds the @context once for the whole graph. */
function entity(data: Record<string, unknown>): Record<string, unknown> {
  const { '@context': _context, ...rest } = data
  return rest
}

export function blogCrumbs(page?: { post: BlogPost } | { category: BlogCategory }) {
  const trail = [{ name: 'Home', path: '/' }, { name: 'Blog', path: BLOG_PATH }]
  if (!page) return trail
  if ('post' in page) return [...trail, { name: page.post.h1, path: blogPostPath(page.post.slug) }]
  return [...trail, { name: page.category.name, path: blogCategoryPath(page.category.slug) }]
}

export function blogCoverImage(post: BlogPost): string {
  return pictureCopy(post.cover.src, BLOG_SOCIAL_IMAGE_WIDTH)
}

export function blogIndexMeta() {
  return { title: buildPageTitle(BLOG_SEO.title), description: BLOG_SEO.description, canonicalPath: BLOG_PATH }
}

export function blogCategoryMeta(category: BlogCategory) {
  return {
    title: buildPageTitle(`Blog: ${category.name}`),
    description: category.description,
    canonicalPath: blogCategoryPath(category.slug),
    // Too few posts make a thin page: it stays out of search until it has enough (blog.ts).
    ...(isBlogCategoryIndexable(category.slug) ? {} : { robots: 'noindex, follow' }),
  }
}

export function blogPostMeta(post: BlogPost) {
  return {
    title: buildPageTitle(post.title),
    description: post.description,
    canonicalPath: blogPostPath(post.slug),
    image: blogCoverImage(post),
    imageAlt: post.cover.alt,
    article: {
      published: post.published,
      modified: post.updated,
      section: getBlogCategory(post.category)?.name ?? '',
    },
  }
}

/** A BlogPosting for one post, written by the AssetHive3D Team and published by the site. */
export function buildBlogPostGraph(post: BlogPost, origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl(blogPostPath(post.slug), origin)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'BlogPosting', '@id': `${url}#article`, mainEntityOfPage: url, url,
        headline: post.h1,
        description: post.description,
        image: [blogCoverImage(post)],
        datePublished: post.published,
        dateModified: post.updated,
        articleSection: getBlogCategory(post.category)?.name,
        wordCount: blogWordCount(post),
        inLanguage: 'en',
        author: { '@type': 'Organization', name: BLOG_AUTHOR, url: absoluteUrl('/about', origin) },
        publisher: { '@id': organizationId(origin) },
        isPartOf: { '@type': 'Blog', '@id': `${absoluteUrl(BLOG_PATH, origin)}#blog`, name: BLOG_SEO.h1, url: absoluteUrl(BLOG_PATH, origin) },
      },
      { ...entity(buildBreadcrumbJsonLd(blogCrumbs({ post }), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}

function postList(posts: readonly BlogPost[], origin: string) {
  return {
    '@type': 'ItemList',
    itemListElement: posts.map((post, index) => ({
      '@type': 'ListItem', position: index + 1, name: post.h1, url: absoluteUrl(blogPostPath(post.slug), origin),
    })),
  }
}

/** The blog's front page: a Blog that lists every post. */
export function buildBlogIndexGraph(origin = getSiteUrl()): Record<string, unknown> {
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
        mainEntity: postList(sortedBlogPosts(), origin),
      },
      { ...entity(buildBreadcrumbJsonLd(blogCrumbs(), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}

/** One category: a CollectionPage of its posts. */
export function buildBlogCategoryGraph(category: BlogCategory, origin = getSiteUrl()): Record<string, unknown> {
  const url = absoluteUrl(blogCategoryPath(category.slug), origin)
  return {
    '@graph': [
      entity(buildOrganizationJsonLd(origin)),
      {
        '@type': 'CollectionPage', '@id': `${url}#webpage`, url,
        name: category.name, description: category.description, inLanguage: 'en',
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: origin },
        breadcrumb: { '@id': `${url}#breadcrumbs` },
        mainEntity: postList(postsInCategory(category.slug), origin),
      },
      { ...entity(buildBreadcrumbJsonLd(blogCrumbs({ category }), origin)), '@id': `${url}#breadcrumbs` },
    ],
  }
}
