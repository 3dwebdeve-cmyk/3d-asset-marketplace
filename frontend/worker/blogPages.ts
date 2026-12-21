/**
 * The blog as the Worker sends it: the head and the whole page of /blog, /blog/category/<slug>,
 * /blog/tag/<slug> and /blog/<slug>, the blog's sitemap and its RSS feed. Everything is built from
 * the blog API (src/lib/blog.ts), which the SEO console fills, and drawn with the app's own markup
 * (src/pages/Blog), so the page shows at once and the app takes over without a change.
 * Every value is escaped here.
 */
import {
  BLOG_API_PATH,
  BLOG_FEED_PATH,
  BLOG_PATH,
  BLOG_SEO,
  BLOG_SLUG,
  blogAuthorName,
  blogCategoryPath,
  blogFrontPage,
  blogPageLinks,
  blogPagePath,
  blogPostApiPath,
  blogPostPath,
  blogTagPath,
  categoriesWithPosts,
  formatBlogDate,
  getBlogCategory,
  getBlogTag,
  isBlogListIndexable,
  newestBlogUpdate,
  postsInCategory,
  postsWithTag,
  readBlogIndex,
  readBlogPage,
  readBlogPost,
  wasUpdatedLater,
  type BlogCategory,
  type BlogFrontPage,
  type BlogIndex,
  type BlogPostDetail,
  type BlogPostSummary,
  type BlogTag,
} from '../src/lib/blog'
import { blogSections, parseBlogBody, parseInline, plainInline, type BlogBlock } from '../src/lib/blogBody'
import {
  blogCategoryMeta,
  blogCrumbs,
  blogIndexCrumbs,
  blogIndexMeta,
  blogPostMeta,
  blogTagIntro,
  blogTagMeta,
  buildBlogIndexGraph,
  buildBlogListGraph,
  buildBlogPostGraph,
} from '../src/lib/blogSeo'
import { CARD_SIZES, CARD_WIDTHS, pictureCopy, pictureSrcSet } from '../src/lib/pictureCopies'
import { escapeHtml } from './html'
import { getNotFoundPageSeo, type PageSeo } from './seo'

/** The blog API's answer for a path on the backend (worker/index.ts reads it, through its cache). */
export type BlogFetch = (apiPath: string) => Promise<
  { kind: 'ok'; body: unknown } | { kind: 'missing' } | { kind: 'moved'; slug: string } | { kind: 'unavailable' }
>

const TITLE_ID = 'blog-page-title'
// The same sizes as the app's pages (BlogPostPage.tsx, BlogBody.tsx).
const COVER_WIDTHS = [640, 960, 1280, 1600] as const
const COVER_SIZES = '(min-width: 50rem) 48rem, calc(100vw - 2rem)'
const FIGURE_WIDTHS = [640, 960, 1280] as const
const CONTENTS_FROM = 5

export async function fetchBlogIndex(fetchJson: BlogFetch): Promise<BlogIndex | undefined> {
  const result = await fetchJson(BLOG_API_PATH)
  return result.kind === 'ok' ? readBlogIndex(result.body) ?? undefined : undefined
}

// --- Markup, as the app's components draw it -------------------------------------------------------

function attr(name: string, value: string | number | undefined): string {
  return value === undefined || value === '' ? '' : ` ${name}="${escapeHtml(String(value))}"`
}

function inlineHtml(text: string): string {
  return parseInline(text).map((part) => {
    if (part.kind === 'bold') return `<strong>${escapeHtml(part.text)}</strong>`
    if (part.kind === 'link') {
      return `<a href="${escapeHtml(part.href)}"${part.external ? ' rel="noopener noreferrer"' : ''}>${escapeHtml(part.text)}</a>`
    }
    return escapeHtml(part.text)
  }).join('')
}

function blocksHtml(blocks: readonly BlogBlock[], intro = false): string {
  return blocks.map((block) => {
    if (block.kind === 'paragraph') return `<p${intro ? ' class="blog-post__intro"' : ''}>${inlineHtml(block.text)}</p>`
    if (block.kind === 'heading') return `<h3 id="${escapeHtml(block.id)}">${inlineHtml(block.text)}</h3>`
    if (block.kind === 'list') {
      const tag = block.ordered ? 'ol' : 'ul'
      return `<${tag}>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</${tag}>`
    }
    return `<figure class="blog-post__figure"><img${attr('src', pictureCopy(block.src, 1280))}${attr('srcset', pictureSrcSet(block.src, FIGURE_WIDTHS))}${attr('sizes', COVER_SIZES)}${attr('alt', block.alt)} loading="lazy" decoding="async" /></figure>`
  }).join('')
}

function crumbsHtml(crumbs: { name: string; path: string }[], lastLabel?: string): string {
  return `<nav class="blog-page__crumbs" aria-label="Breadcrumb"><ol>${crumbs.map((crumb, index) => {
    const last = index === crumbs.length - 1
    return `<li><a href="${escapeHtml(crumb.path)}"${last ? ' aria-current="page"' : ''}>${escapeHtml(last && lastLabel ? lastLabel : crumb.name)}</a></li>`
  }).join('')}</ol></nav>`
}

function cardHtml(post: BlogPostSummary, options: { featured?: boolean; eager?: boolean; heading?: 'h2' | 'h3' } = {}): string {
  const { featured = false, eager = featured, heading = 'h2' } = options
  const path = escapeHtml(blogPostPath(post.slug))
  const picture = post.cover_url
    ? `<a class="blog-card__picture" href="${path}" tabindex="-1" aria-hidden="true"><img${attr('src', pictureCopy(post.cover_url, featured ? 960 : 640))}${attr('srcset', pictureSrcSet(post.cover_url, CARD_WIDTHS))}${attr('sizes', featured ? '(min-width: 900px) 36rem, 92vw' : CARD_SIZES)} alt="" width="1600" height="900" loading="${eager ? 'eager' : 'lazy'}"${eager ? ' fetchpriority="high"' : ''} decoding="async" /></a>`
    : ''
  const category = post.primary_category
    ? `<a class="blog-card__category" href="${escapeHtml(blogCategoryPath(post.primary_category.slug))}">${escapeHtml(post.primary_category.name)}</a>`
    : ''
  return `<article class="blog-card${featured ? ' blog-card--featured' : ''}">${picture}<div class="blog-card__body">${category}` +
    `<${heading} class="blog-card__title"><a href="${path}">${escapeHtml(post.title)}</a></${heading}>` +
    `<p class="blog-card__summary">${escapeHtml(post.excerpt)}</p>` +
    `<p class="blog-card__meta"><time datetime="${escapeHtml(post.published_at)}">${escapeHtml(formatBlogDate(post.published_at))}</time><span aria-hidden="true"> · </span>${post.reading_minutes} min read</p>` +
    '</div></article>'
}

/** The front page's page numbers, as BlogPageLinks.tsx draws them. */
function pageLinksHtml(front: BlogFrontPage): string {
  if (front.pageCount <= 1) return ''
  const { page, pageCount } = front
  const numbers = blogPageLinks(page, pageCount).map((item) => (item === 'gap'
    ? '<li class="blog-pages__gap" aria-hidden="true">…</li>'
    : `<li><a class="blog-pages__page" href="${escapeHtml(blogPagePath(item))}" aria-label="Page ${item}"${item === page ? ' aria-current="page"' : ''}>${item}</a></li>`)).join('')
  return '<nav class="blog-pages" aria-label="Blog pages">' +
    (page > 1 ? `<a class="blog-pages__step" href="${escapeHtml(blogPagePath(page - 1))}" rel="prev"><span aria-hidden="true">‹</span>Newer posts</a>` : '') +
    `<ol class="blog-pages__list">${numbers}</ol>` +
    (page < pageCount ? `<a class="blog-pages__step" href="${escapeHtml(blogPagePath(page + 1))}" rel="next">Older posts<span aria-hidden="true">›</span></a>` : '') +
    '</nav>'
}

/** A category, a tag, or one page of the front page. */
type ListPage = { category: BlogCategory } | { tag: BlogTag } | { front: BlogFrontPage }

function listHtml(index: BlogIndex, page: ListPage): string {
  const category = 'category' in page ? page.category : undefined
  const tag = 'tag' in page ? page.tag : undefined
  const front = 'front' in page ? page.front : undefined
  const heading = category ? category.name : tag ? `Posts tagged ${tag.name}` : BLOG_SEO.h1
  const intro = category ? category.description : tag ? blogTagIntro(tag) : BLOG_SEO.intro
  const crumbs = category ? blogCrumbs({ category }) : tag ? blogCrumbs({ tag }) : blogIndexCrumbs(front?.page)
  const posts = category ? postsInCategory(index, category.slug) : tag ? postsWithTag(index, tag.slug) : index.posts
  const links = `<nav class="blog-page__categories" aria-label="Blog categories"><a href="${BLOG_PATH}"${front ? ' aria-current="page"' : ''}>All posts</a>${categoriesWithPosts(index).map((item) =>
    `<a href="${escapeHtml(blogCategoryPath(item.slug))}"${item.slug === category?.slug ? ' aria-current="page"' : ''}>${escapeHtml(item.name)}</a>`).join('')}</nav>`
  let list: string
  if (!posts.length) {
    list = `<div class="blog-page__empty"><p>${category ? 'There are no posts in this category yet.' : 'There are no posts yet.'}</p>${front ? '' : `<p><a href="${BLOG_PATH}">See all blog posts</a></p>`}</div>`
  } else {
    // Page one of the front page shows its newest post large; later pages, a category or a tag
    // list their posts alike.
    const featured = front?.featured
    const rest = front ? front.posts : posts
    list = (featured ? cardHtml(featured, { featured: true }) : '') +
      (rest.length ? `<div class="blog-page__grid">${rest.map((post, position) => cardHtml(post, { eager: !featured && position === 0 })).join('')}</div>` : '') +
      (front ? pageLinksHtml(front) : '')
  }
  return `<div class="blog-page"><header class="blog-page__hero"><div class="blog-page__hero-inner">${crumbsHtml(crumbs)}` +
    `<h1 id="${TITLE_ID}">${escapeHtml(heading)}</h1><p>${escapeHtml(intro)}</p>${links}</div></header>` +
    `<div class="blog-page__inner">${list}</div></div>`
}

export function postHtml(post: BlogPostDetail): string {
  const { intro, sections } = blogSections(parseBlogBody(post.body))
  const category = post.primary_category
  const meta = `By ${escapeHtml(blogAuthorName(post))}<span aria-hidden="true"> · </span><time datetime="${escapeHtml(post.published_at)}">${escapeHtml(formatBlogDate(post.published_at))}</time>` +
    (wasUpdatedLater(post) ? `<span aria-hidden="true"> · </span>Updated <time datetime="${escapeHtml(post.updated_at)}">${escapeHtml(formatBlogDate(post.updated_at))}</time>` : '') +
    `<span aria-hidden="true"> · </span>${post.reading_minutes} min read`
  const caption = post.cover_caption
    ? `<figcaption>Cover: ${post.cover_caption_path ? `<a href="${escapeHtml(post.cover_caption_path)}">${escapeHtml(post.cover_caption)}</a>` : escapeHtml(post.cover_caption)}</figcaption>`
    : ''
  const cover = post.cover_url
    ? `<figure class="blog-post__cover"><img${attr('src', pictureCopy(post.cover_url, 1280))}${attr('srcset', pictureSrcSet(post.cover_url, COVER_WIDTHS))}${attr('sizes', COVER_SIZES)}${attr('alt', post.cover_alt)} width="1600" height="900" fetchpriority="high" decoding="async" />${caption}</figure>`
    : ''
  const contents = sections.length >= CONTENTS_FROM
    ? `<nav class="blog-post__contents" aria-label="In this post"><h2>In this post</h2><ol>${sections.map((section) =>
      `<li><a href="#${escapeHtml(section.id)}">${escapeHtml(plainInline(section.heading))}</a></li>`).join('')}</ol></nav>`
    : ''
  const body = sections.map((section) =>
    `<section aria-labelledby="${escapeHtml(section.id)}"><h2 id="${escapeHtml(section.id)}">${inlineHtml(section.heading)}</h2>${blocksHtml(section.blocks)}</section>`).join('')
  const tags = post.tags.length
    ? `<nav class="blog-post__tags" aria-label="Tags"><h2>Tags</h2><ul>${post.tags.map((tag) => `<li><a href="${escapeHtml(blogTagPath(tag.slug))}">${escapeHtml(tag.name)}</a></li>`).join('')}</ul></nav>`
    : ''
  const next = post.next_links.length
    ? `<aside class="blog-post__next" aria-label="What to do next"><h2>Explore AssetHive3D</h2><div class="blog-post__actions">${post.next_links.map((link, index) =>
      `<a class="blog-post__action${index === 0 ? ' blog-post__action--primary' : ''}" href="${escapeHtml(link.path)}">${escapeHtml(link.label)}</a>`).join('')}</div></aside>`
    : ''
  const author = post.author && !post.author.is_team
    ? `<div class="blog-post__author blog-post__author--person">${post.author.photo_url ? `<img${attr('src', pictureCopy(post.author.photo_url, 160))} alt="" width="64" height="64" loading="lazy" decoding="async" />` : ''}<p>Written by <strong>${escapeHtml(post.author.name)}</strong>.${post.author.bio ? ` ${escapeHtml(post.author.bio)}` : ''}</p></div>`
    : `<p class="blog-post__author">Written by the <strong>${escapeHtml(blogAuthorName(post))}</strong>. <a href="/about">About AssetHive3D</a></p>`
  const related = post.related.length
    ? `<section class="blog-post__related" aria-labelledby="blog-related-title"><div class="blog-page__inner"><h2 id="blog-related-title">More from the blog</h2><div class="blog-page__grid">${post.related.map((item) => cardHtml(item, { heading: 'h3' })).join('')}</div><p class="blog-post__all"><a href="${BLOG_PATH}">All blog posts</a></p></div></section>`
    : ''
  return '<div class="blog-page blog-page--post"><article class="blog-post"><header class="blog-post__header">' +
    crumbsHtml(blogCrumbs({ post }), post.seo_title || post.title) +
    (category ? `<a class="blog-post__category" href="${escapeHtml(blogCategoryPath(category.slug))}">${escapeHtml(category.name)}</a>` : '') +
    `<h1 id="${TITLE_ID}">${escapeHtml(post.title)}</h1><p class="blog-post__meta">${meta}</p></header>${cover}` +
    `<div class="blog-post__body">${blocksHtml(intro, true)}${contents}${body}${tags}${next}${author}</div></article>${related}</div>`
}

// --- Pages -----------------------------------------------------------------------------------------

function listPage(index: BlogIndex, page: ListPage, origin: string): PageSeo {
  const base = { ogType: 'website' as const, status: 200, serverRendered: true, initialData: { blog: index } }
  const appPage = { html: listHtml(index, page), styles: 'blog' as const, titleId: TITLE_ID }
  if ('category' in page) {
    return {
      ...blogCategoryMeta(page.category, index), ...base, appPage,
      heading: page.category.name, intro: page.category.description, breadcrumbs: blogCrumbs(page),
      structuredData: buildBlogListGraph(page, postsInCategory(index, page.category.slug), origin),
    }
  }
  if ('tag' in page) {
    return {
      ...blogTagMeta(page.tag, index), ...base, appPage,
      heading: `Posts tagged ${page.tag.name}`, intro: blogTagIntro(page.tag), breadcrumbs: blogCrumbs(page),
      structuredData: buildBlogListGraph(page, postsWithTag(index, page.tag.slug), origin),
    }
  }
  return {
    ...blogIndexMeta(page.front.page), ...base, appPage,
    heading: BLOG_SEO.h1, intro: BLOG_SEO.intro, breadcrumbs: blogIndexCrumbs(page.front.page),
    structuredData: buildBlogIndexGraph(page.front, origin),
  }
}

/** Head and page for a blog address, or undefined for any other path (and when the blog API cannot
 * answer: the app then draws the page itself). ``params``: the address's query, for the front
 * page's ?page=N. */
export async function resolveBlogSeo(path: string, origin: string, fetchJson: BlogFetch, params = new URLSearchParams()): Promise<PageSeo | undefined> {
  if (path !== BLOG_PATH && !path.startsWith(`${BLOG_PATH}/`)) return undefined
  const list = /^\/blog\/(category|tag)\/([^/]+)$/i.exec(path)
  if (path === BLOG_PATH || list) {
    const index = await fetchBlogIndex(fetchJson)
    if (!index) return undefined
    if (!list) {
      // Past the last page: not found, so an old page number does not stay in search as an empty list.
      const front = blogFrontPage(index.posts, readBlogPage(params))
      return front ? listPage(index, { front }, origin) : getNotFoundPageSeo('Page')
    }
    // The address is lower case only; another spelling is not a second copy of the page.
    if (list[1] === 'category') {
      const category = getBlogCategory(index, list[2])
      return category ? listPage(index, { category }, origin) : getNotFoundPageSeo('Page')
    }
    if (list[1] === 'tag') {
      const tag = getBlogTag(index, list[2])
      return tag ? listPage(index, { tag }, origin) : getNotFoundPageSeo('Page')
    }
    return getNotFoundPageSeo('Page')
  }
  const match = /^\/blog\/([^/]+)$/.exec(path)
  if (!match || !BLOG_SLUG.test(match[1])) return getNotFoundPageSeo('Page')
  const result = await fetchJson(blogPostApiPath(match[1]))
  if (result.kind === 'missing') return getNotFoundPageSeo('Page')
  const post = result.kind === 'ok' ? readBlogPost(result.body) : null
  if (!post || post.slug !== match[1]) return undefined
  return {
    ...blogPostMeta(post),
    ogType: 'article',
    status: 200,
    heading: post.title,
    intro: post.excerpt,
    breadcrumbs: blogCrumbs({ post }),
    appPage: { html: postHtml(post), styles: 'blog-post', titleId: TITLE_ID },
    serverRendered: true,
    initialData: { blogPost: post },
    structuredData: buildBlogPostGraph(post, origin),
  }
}

// --- Sitemap and feed ------------------------------------------------------------------------------

/** /blog-sitemap.xml: the blog's front page, the categories and tags with enough posts to be
 * indexed, and every post. ``hidden``: pages the SEO console set to noindex, gave another page as
 * their canonical or redirected (worker/index.ts), which stay out of it. */
export function blogSitemapXml(index: BlogIndex, origin: string, hidden: ReadonlySet<string> = new Set()): string {
  const entry = (path: string, lastmod: string) =>
    `<url><loc>${escapeHtml(new URL(path, `${origin}/`).toString())}</loc>${lastmod ? `<lastmod>${escapeHtml(lastmod)}</lastmod>` : ''}</url>`
  const pages: [string, string][] = [
    [BLOG_PATH, newestBlogUpdate(index.posts)],
    ...index.categories.filter((category) => isBlogListIndexable(category.post_count, index))
      .map((category): [string, string] => [blogCategoryPath(category.slug), newestBlogUpdate(postsInCategory(index, category.slug))]),
    ...index.tags.filter((tag) => isBlogListIndexable(tag.post_count, index))
      .map((tag): [string, string] => [blogTagPath(tag.slug), newestBlogUpdate(postsWithTag(index, tag.slug))]),
    ...index.posts.map((post): [string, string] => [blogPostPath(post.slug), post.updated_at]),
  ]
  const urls = pages.filter(([path]) => !hidden.has(path)).map(([path, lastmod]) => entry(path, lastmod))
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>\n`
}

/** RFC 822 dates, as RSS asks for: "Thu, 17 Dec 2026 00:00:00 GMT". */
function rssDate(iso: string): string {
  return new Date(iso).toUTCString()
}

/** /blog/feed.xml: RSS 2.0 with every live post, newest first. */
export function blogFeedXml(index: BlogIndex, origin: string): string {
  const url = (path: string) => escapeHtml(new URL(path, `${origin}/`).toString())
  const items = index.posts.map((post) =>
    '<item>' +
    `<title>${escapeHtml(post.title)}</title>` +
    `<link>${url(blogPostPath(post.slug))}</link>` +
    `<guid isPermaLink="true">${url(blogPostPath(post.slug))}</guid>` +
    `<pubDate>${rssDate(post.published_at)}</pubDate>` +
    `<dc:creator>${escapeHtml(blogAuthorName(post))}</dc:creator>` +
    post.categories.map((category) => `<category>${escapeHtml(category.name)}</category>`).join('') +
    `<description>${escapeHtml(post.excerpt)}</description>` +
    '</item>').join('')
  const updated = newestBlogUpdate(index.posts)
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
