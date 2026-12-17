import { describe, expect, it } from 'vitest'

import { BLOG_CATEGORIES, BLOG_POSTS, isBlogCategoryIndexable } from '../src/lib/blog'
import { blogFeedXml, blogSitemapXml, resolveBlogSeo } from './blogPages'
import { renderSeoHead } from './seo'

const origin = 'https://assethive3d.com'

describe('blog pages from the Worker', () => {
  it('give a post its head, article dates, cover and BlogPosting', () => {
    const post = BLOG_POSTS[0]
    const page = resolveBlogSeo(`/blog/${post.slug}`, origin)!
    expect(page.status).toBe(200)
    expect(page.ogType).toBe('article')
    expect(page.heading).toBe(post.h1)
    expect(page.canonicalPath).toBe(`/blog/${post.slug}`)
    expect(page.breadcrumbs?.map((crumb) => crumb.path)).toEqual(['/', '/blog', `/blog/${post.slug}`])
    expect(page.image).toContain('/cdn-cgi/image/width=1200,')
    expect(page.article).toEqual({ published: post.published, modified: post.updated, section: 'AssetHive3D News' })
    expect(JSON.stringify(page.structuredData)).toContain('"BlogPosting"')
    // The fallback body has the words without the markup.
    expect(page.content).toContain(`<h2>${post.sections[0].heading}</h2>`)
    expect(page.content).not.toMatch(/\*\*|\]\(/)

    const html = renderSeoHead('<html><head><meta property="article:section" content="old" /></head><body></body></html>', page, { origin, path: `/blog/${post.slug}` })
    expect(html).toContain('<meta property="og:type" content="article" />')
    expect(html).toContain(`<meta property="article:published_time" content="${post.published}" />`)
    expect(html).toContain('<meta property="article:section" content="AssetHive3D News" />')
    expect(html).not.toContain('content="old"')
  })

  it('list every post on the front page', () => {
    const page = resolveBlogSeo('/blog', origin)!
    expect(page.status).toBe(200)
    expect(page.canonicalPath).toBe('/blog')
    for (const post of BLOG_POSTS) expect(page.content).toContain(`href="/blog/${post.slug}"`)
    expect(JSON.stringify(page.structuredData)).toContain('"Blog"')
  })

  it('give a category its posts, and keep one with too few posts out of search', () => {
    for (const category of BLOG_CATEGORIES) {
      const page = resolveBlogSeo(`/blog/category/${category.slug}`, origin)!
      expect(page.status).toBe(200)
      expect(page.heading).toBe(category.name)
      expect(page.robots).toBe(isBlogCategoryIndexable(category.slug) ? undefined : 'noindex, follow')
      for (const post of BLOG_POSTS.filter((item) => item.category === category.slug)) {
        expect(page.content).toContain(`href="/blog/${post.slug}"`)
      }
    }
  })

  it('answer 404 for an unknown or differently spelled address, and ignore other paths', () => {
    expect(resolveBlogSeo('/blog/nothing-here', origin)?.status).toBe(404)
    expect(resolveBlogSeo(`/blog/${BLOG_POSTS[0].slug.toUpperCase()}`, origin)?.status).toBe(404)
    expect(resolveBlogSeo('/blog/category/nothing', origin)?.status).toBe(404)
    expect(resolveBlogSeo('/blog/category/Tutorials', origin)?.status).toBe(404)
    expect(resolveBlogSeo('/blog/a/b', origin)).toBeUndefined()
    expect(resolveBlogSeo('/guides', origin)).toBeUndefined()
  })
})

describe('blog sitemap and feed', () => {
  it('list the front page, the categories with enough posts and every post, with dates', () => {
    const xml = blogSitemapXml(origin)
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<loc>https://assethive3d.com/blog</loc>')
    for (const post of BLOG_POSTS) {
      expect(xml).toContain(`<url><loc>https://assethive3d.com/blog/${post.slug}</loc><lastmod>${post.updated}</lastmod></url>`)
    }
    for (const category of BLOG_CATEGORIES) {
      expect(xml.includes(`/blog/category/${category.slug}<`)).toBe(isBlogCategoryIndexable(category.slug))
    }
    const indexable = BLOG_CATEGORIES.filter((category) => isBlogCategoryIndexable(category.slug)).length
    expect(xml.match(/<url>/g)).toHaveLength(1 + indexable + BLOG_POSTS.length)
  })

  it('give feed readers every post with a link, a date and a summary', () => {
    const xml = blogFeedXml(origin)
    expect(xml).toContain('<rss version="2.0"')
    expect(xml).toContain('<atom:link href="https://assethive3d.com/blog/feed.xml" rel="self" type="application/rss+xml" />')
    expect(xml.match(/<item>/g)).toHaveLength(BLOG_POSTS.length)
    for (const post of BLOG_POSTS) {
      expect(xml).toContain(`<guid isPermaLink="true">https://assethive3d.com/blog/${post.slug}</guid>`)
    }
    expect(xml).toContain('<pubDate>Thu, 17 Dec 2026 00:00:00 GMT</pubDate>')
    // Apostrophes and other characters are escaped, so the XML stays valid.
    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|#39;)/)
  })
})
