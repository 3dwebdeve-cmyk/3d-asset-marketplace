/**
 * The blog as the Worker sends it (src/lib/blog.ts): the head of every blog page, the blog's
 * sitemap and its RSS feed. The page body is rendered by the build from the app's own components
 * (src/lib/textPages.ts, worker/textPages.ts); the content here is only its fallback.
 * Every value is escaped here.
 */
import {
  BLOG_AUTHOR,
  BLOG_FEED_PATH,
  BLOG_PATH,
  BLOG_SEO,
  blogCategoryPath,
  blogPostPath,
  BLOG_CATEGORIES,
  isBlogCategoryIndexable,
  getBlogCategory,
  getBlogPost,
  plainInline,
  postsInCategory,
  sortedBlogPosts,
  type BlogPost,
} from '../src/lib/blog'
import {
  blogCategoryMeta,
  blogCrumbs,
  blogIndexMeta,
  blogPostMeta,
  buildBlogCategoryGraph,
  buildBlogIndexGraph,
  buildBlogPostGraph,
} from '../src/lib/blogSeo'
import { escapeHtml } from './html'
import { getNotFoundPageSeo, type PageSeo } from './seo'

function postLinksHtml(posts: readonly BlogPost[]): string {
  return `<ul>${posts.map((post) =>
    `<li><h2><a href="${escapeHtml(blogPostPath(post.slug))}">${escapeHtml(post.h1)}</a></h2><p>${escapeHtml(post.description)}</p></li>`).join('')}</ul>`
}

function postBodyHtml(post: BlogPost): string {
  const text = (value: string) => escapeHtml(plainInline(value))
  return post.intro.map((value) => `<p>${text(value)}</p>`).join('') +
    post.sections.map((section) =>
      `<section><h2>${text(section.heading)}</h2>` +
      (section.paragraphs ?? []).map((value) => `<p>${text(value)}</p>`).join('') +
      (section.list ? `<ul>${section.list.map((item) => `<li>${text(item)}</li>`).join('')}</ul>` : '') +
      (section.steps ? `<ol>${section.steps.map((item) => `<li>${text(item)}</li>`).join('')}</ol>` : '') +
      (section.after ?? []).map((value) => `<p>${text(value)}</p>`).join('') +
      '</section>').join('') +
    `<p><a href="${escapeHtml(BLOG_PATH)}">All blog posts</a></p>`
}

/** Head and fallback body for /blog, /blog/category/<slug> and /blog/<slug>, or undefined for
 * any other path. */
export function resolveBlogSeo(path: string, origin: string): PageSeo | undefined {
  if (path === BLOG_PATH) {
    return {
      ...blogIndexMeta(),
      ogType: 'website',
      status: 200,
      heading: BLOG_SEO.h1,
      intro: BLOG_SEO.intro,
      breadcrumbs: blogCrumbs(),
      content: `<p>${escapeHtml(BLOG_SEO.intro)}</p>${postLinksHtml(sortedBlogPosts())}`,
      structuredData: buildBlogIndexGraph(origin),
    }
  }
  const categoryMatch = /^\/blog\/category\/([^/]+)$/i.exec(path)
  if (categoryMatch) {
    const category = getBlogCategory(categoryMatch[1])
    // The address is lower case only; another spelling is not a second copy of the page.
    if (!category || categoryMatch[1] !== category.slug) return getNotFoundPageSeo('Page')
    return {
      ...blogCategoryMeta(category),
      ogType: 'website',
      status: 200,
      heading: category.name,
      intro: category.description,
      breadcrumbs: blogCrumbs({ category }),
      content: `<p>${escapeHtml(category.description)}</p>${postLinksHtml(postsInCategory(category.slug))}`,
      structuredData: buildBlogCategoryGraph(category, origin),
    }
  }
  const postMatch = /^\/blog\/([^/]+)$/i.exec(path)
  if (!postMatch) return undefined
  const post = getBlogPost(postMatch[1])
  if (!post || postMatch[1] !== post.slug) return getNotFoundPageSeo('Page')
  return {
    ...blogPostMeta(post),
    ogType: 'article',
    status: 200,
    heading: post.h1,
    intro: post.description,
    breadcrumbs: blogCrumbs({ post }),
    content: postBodyHtml(post),
    structuredData: buildBlogPostGraph(post, origin),
  }
}

/** The newest change to the blog: its front page changes whenever a post does. */
function newestUpdate(posts: readonly BlogPost[]): string {
  return posts.map((post) => post.updated).sort().reverse()[0] ?? ''
}

function latestUpdate(): string {
  return newestUpdate(sortedBlogPosts())
}

/** /blog-sitemap.xml: the blog's front page, the categories with enough posts to be indexed,
 * and every post. */
/** /blog-sitemap.xml. ``hidden``: pages the SEO console set to noindex or gave another page as
 * their canonical (worker/index.ts), which stay out of it. */
export function blogSitemapXml(origin: string, hidden: ReadonlySet<string> = new Set()): string {
  const entry = (path: string, lastmod: string) =>
    `<url><loc>${escapeHtml(new URL(path, `${origin}/`).toString())}</loc>${lastmod ? `<lastmod>${escapeHtml(lastmod)}</lastmod>` : ''}</url>`
  const pages: [string, string][] = [
    [BLOG_PATH, latestUpdate()],
    ...BLOG_CATEGORIES.filter((category) => isBlogCategoryIndexable(category.slug)).map((category): [string, string] => [blogCategoryPath(category.slug), newestUpdate(postsInCategory(category.slug))]),
    ...sortedBlogPosts().map((post): [string, string] => [blogPostPath(post.slug), post.updated]),
  ]
  const urls = pages.filter(([path]) => !hidden.has(path)).map(([path, lastmod]) => entry(path, lastmod))
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>\n`
}

/** RFC 822 dates, as RSS asks for: "Thu, 17 Dec 2026 00:00:00 GMT". */
function rssDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toUTCString()
}

/** /blog/feed.xml: RSS 2.0 with every post, newest first. */
export function blogFeedXml(origin: string): string {
  const url = (path: string) => escapeHtml(new URL(path, `${origin}/`).toString())
  const items = sortedBlogPosts().map((post) =>
    '<item>' +
    `<title>${escapeHtml(post.h1)}</title>` +
    `<link>${url(blogPostPath(post.slug))}</link>` +
    `<guid isPermaLink="true">${url(blogPostPath(post.slug))}</guid>` +
    `<pubDate>${rssDate(post.published)}</pubDate>` +
    `<dc:creator>${escapeHtml(BLOG_AUTHOR)}</dc:creator>` +
    `<category>${escapeHtml(getBlogCategory(post.category)?.name ?? '')}</category>` +
    `<description>${escapeHtml(post.description)}</description>` +
    '</item>').join('')
  const updated = latestUpdate()
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>' +
    `<title>${escapeHtml(BLOG_SEO.h1)}</title>` +
    `<link>${url(BLOG_PATH)}</link>` +
    `<atom:link href="${url(BLOG_FEED_PATH)}" rel="self" type="application/rss+xml" />` +
    `<description>${escapeHtml(BLOG_SEO.description)}</description>` +
    '<language>en</language>' +
    (updated ? `<lastBuildDate>${rssDate(updated)}</lastBuildDate>` : '') +
    `${items}</channel></rss>\n`
}
