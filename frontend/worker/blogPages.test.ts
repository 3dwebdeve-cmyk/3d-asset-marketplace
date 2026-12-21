import { describe, expect, it } from 'vitest'

import { isBlogListIndexable, type BlogIndex, type BlogPostDetail } from '../src/lib/blog'
import { blogSections, parseBlogBody } from '../src/lib/blogBody'
import { SEED_POSTS, blogIndexFixture, manyPosts, taggedPosts } from '../src/test/blogFixture'
import { blogFeedXml, blogSitemapXml, resolveBlogSeo, type BlogFetch } from './blogPages'
import { renderSeoHead } from './seo'

const origin = 'https://assethive3d.com'

/** The blog API as the Worker reads it: these posts live, anything else missing. */
function api(posts: readonly BlogPostDetail[] = SEED_POSTS, index: BlogIndex = blogIndexFixture(posts)): BlogFetch & { calls: string[] } {
  const calls: string[] = []
  const fetchJson = (async (apiPath: string) => {
    calls.push(apiPath)
    if (apiPath === '/api/v1/blog/') return { kind: 'ok', body: index }
    const slug = /^\/api\/v1\/blog\/posts\/([^/]+)\/$/.exec(apiPath)?.[1]
    const post = posts.find((item) => item.slug === slug)
    return post ? { kind: 'ok', body: post } : { kind: 'missing' }
  }) as BlogFetch & { calls: string[] }
  fetchJson.calls = calls
  return fetchJson
}

const down: BlogFetch = async () => ({ kind: 'unavailable' })

describe('blog pages from the Worker', () => {
  it('give a post its head, article dates, cover, BlogPosting and the post for the app', async () => {
    const post = SEED_POSTS[0]
    const page = (await resolveBlogSeo(`/blog/${post.slug}`, origin, api()))!
    expect(page.status).toBe(200)
    expect(page.ogType).toBe('article')
    expect(page.heading).toBe(post.title)
    expect(page.title).toBe(`${post.seo_title} | AssetHive3D`)
    expect(page.canonicalPath).toBe(`/blog/${post.slug}`)
    expect(page.breadcrumbs?.map((crumb) => crumb.path)).toEqual(['/', '/blog', `/blog/${post.slug}`])
    expect(page.image).toContain('/cdn-cgi/image/width=1200,')
    expect(page.article).toMatchObject({ published: post.published_at, modified: post.updated_at, section: 'AssetHive3D News' })
    expect(JSON.stringify(page.structuredData)).toContain('"BlogPosting"')
    expect(page.initialData).toEqual({ blogPost: post })
    // The page is drawn with the text's headings, without the markup.
    const first = blogSections(parseBlogBody(post.body)).sections[0]
    expect(page.appPage?.html).toContain(`id="${first.id}"`)
    expect(page.appPage?.html).not.toMatch(/\*\*|\]\(/)
    expect(page.appPage?.styles).toBe('blog-post')

    const html = renderSeoHead('<html><head><meta property="article:section" content="old" /></head><body></body></html>', page, { origin, path: `/blog/${post.slug}` })
    expect(html).toContain('<meta property="og:type" content="article" />')
    expect(html).toContain(`<meta property="article:published_time" content="${post.published_at}" />`)
    expect(html).toContain('<meta property="article:section" content="AssetHive3D News" />')
    expect(html).not.toContain('content="old"')
  })

  it('list every post on the front page', async () => {
    const page = (await resolveBlogSeo('/blog', origin, api()))!
    expect(page.status).toBe(200)
    expect(page.canonicalPath).toBe('/blog')
    for (const post of SEED_POSTS) expect(page.appPage?.html).toContain(`href="/blog/${post.slug}"`)
    expect(JSON.stringify(page.structuredData)).toContain('"Blog"')
    expect(page.initialData).toHaveProperty('blog')
  })

  it('split a long front page into pages with their own address, title, trail and post list', async () => {
    const posts = manyPosts(30)
    const fetchJson = api(posts)
    const first = (await resolveBlogSeo('/blog', origin, fetchJson))!
    expect(first.canonicalPath).toBe('/blog')
    expect(first.title).toBe('AssetHive3D Blog: 3D Model Tips, Guides & News | AssetHive3D')
    // Page one: the newest post large and the next 12, then links to pages 2 and 3.
    for (const post of posts.slice(0, 13)) expect(first.appPage?.html).toContain(`href="/blog/${post.slug}"`)
    expect(first.appPage?.html).not.toContain(`href="/blog/${posts[13].slug}"`)
    expect(first.appPage?.html).toContain('<nav class="blog-pages" aria-label="Blog pages">')
    expect(first.appPage?.html).toContain('href="/blog?page=2" rel="next"')
    expect(first.appPage?.html).toContain('href="/blog" aria-label="Page 1" aria-current="page"')
    expect(first.appPage?.html).not.toContain('rel="prev"')

    const second = (await resolveBlogSeo('/blog', origin, fetchJson, new URLSearchParams('page=2')))!
    expect(second.status).toBe(200)
    expect(second.robots).toBeUndefined()
    expect(second.canonicalPath).toBe('/blog?page=2')
    expect(second.title).toBe('AssetHive3D Blog - Page 2 | AssetHive3D')
    expect(second.breadcrumbs?.map((crumb) => crumb.path)).toEqual(['/', '/blog', '/blog?page=2'])
    for (const post of posts.slice(13, 25)) expect(second.appPage?.html).toContain(`href="/blog/${post.slug}"`)
    expect(second.appPage?.html).not.toContain(`href="/blog/${posts[0].slug}"`)
    expect(second.appPage?.html).not.toContain('blog-card--featured')
    expect(second.appPage?.html).toContain('href="/blog" rel="prev"')
    expect(second.appPage?.html).toContain('href="/blog?page=3" rel="next"')
    const graph = JSON.stringify(second.structuredData)
    expect(graph).toContain('"CollectionPage"')
    expect(graph).toContain('"url":"https://assethive3d.com/blog?page=2"')
    expect(graph).toContain('"position":14')

    const head = renderSeoHead('<html><head></head><body></body></html>', second, { origin, path: '/blog' })
    expect(head).toContain('<link rel="canonical" href="https://assethive3d.com/blog?page=2" />')

    const last = (await resolveBlogSeo('/blog', origin, fetchJson, new URLSearchParams('page=3')))!
    expect(last.appPage?.html).not.toContain('rel="next"')
    expect((await resolveBlogSeo('/blog', origin, fetchJson, new URLSearchParams('page=4')))?.status).toBe(404)
    // A page number that is not one reads as page one.
    expect((await resolveBlogSeo('/blog', origin, fetchJson, new URLSearchParams('page=abc')))?.canonicalPath).toBe('/blog')
  })

  it('show no page numbers while every post fits on one page', async () => {
    const page = (await resolveBlogSeo('/blog', origin, api(manyPosts(13))))!
    expect(page.appPage?.html).not.toContain('blog-pages')
  })

  it('give a category its posts, and keep one with too few posts out of search', async () => {
    const index = blogIndexFixture()
    for (const category of index.categories) {
      const page = (await resolveBlogSeo(`/blog/category/${category.slug}`, origin, api()))!
      expect(page.status).toBe(200)
      expect(page.heading).toBe(category.name)
      expect(page.robots).toBe(isBlogListIndexable(category.post_count, index) ? undefined : 'noindex, follow')
      for (const post of SEED_POSTS.filter((item) => item.primary_category?.slug === category.slug)) {
        expect(page.appPage?.html).toContain(`href="/blog/${post.slug}"`)
      }
    }
  })

  it('give a tag its posts', async () => {
    const posts = taggedPosts({ slug: 'blender', name: 'Blender' }, 3)
    const page = (await resolveBlogSeo('/blog/tag/blender', origin, api(posts)))!
    expect(page.status).toBe(200)
    expect(page.heading).toBe('Posts tagged Blender')
    expect(page.robots).toBeUndefined()
    expect(page.appPage?.html.match(/href="\/blog\/(?!tag|category)[a-z0-9-]+"/g)?.length).toBeGreaterThanOrEqual(3)
  })

  it('answer 404 for an unknown or differently spelled address, and ignore other paths', async () => {
    expect((await resolveBlogSeo('/blog/nothing-here', origin, api()))?.status).toBe(404)
    expect((await resolveBlogSeo(`/blog/${SEED_POSTS[0].slug.toUpperCase()}`, origin, api()))?.status).toBe(404)
    expect((await resolveBlogSeo('/blog/category/nothing', origin, api()))?.status).toBe(404)
    expect((await resolveBlogSeo('/blog/category/Tutorials', origin, api()))?.status).toBe(404)
    expect((await resolveBlogSeo('/blog/tag/nothing', origin, api()))?.status).toBe(404)
    expect((await resolveBlogSeo('/blog/a/b', origin, api()))?.status).toBe(404)
    expect(await resolveBlogSeo('/guides', origin, api())).toBeUndefined()
  })

  it('leave the page to the app when the blog API cannot answer', async () => {
    expect(await resolveBlogSeo('/blog', origin, down)).toBeUndefined()
    expect(await resolveBlogSeo(`/blog/${SEED_POSTS[0].slug}`, origin, down)).toBeUndefined()
  })

  it('never ask the API about an address that is not a post slug', async () => {
    const fetchJson = api()
    await resolveBlogSeo('/blog/Bad%20Slug', origin, fetchJson)
    expect(fetchJson.calls).toEqual([])
  })
})

describe('blog sitemap and feed', () => {
  it('list the front page, the lists with enough posts and every post, with dates', () => {
    const posts = taggedPosts({ slug: 'blender', name: 'Blender' }, 3)
    const index = blogIndexFixture(posts)
    const xml = blogSitemapXml(index, origin)
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<loc>https://assethive3d.com/blog</loc>')
    for (const post of index.posts) {
      expect(xml).toContain(`<url><loc>https://assethive3d.com/blog/${post.slug}</loc><lastmod>${post.updated_at}</lastmod></url>`)
    }
    for (const category of index.categories) {
      expect(xml.includes(`/blog/category/${category.slug}<`)).toBe(isBlogListIndexable(category.post_count, index))
    }
    expect(xml).toContain('/blog/tag/blender<')
    const lists = index.categories.filter((category) => isBlogListIndexable(category.post_count, index)).length + 1
    expect(xml.match(/<url>/g)).toHaveLength(1 + lists + index.posts.length)
  })

  it('leave out the pages the SEO console hid', () => {
    const index = blogIndexFixture()
    const hidden = `/blog/${SEED_POSTS[0].slug}`
    const xml = blogSitemapXml(index, origin, new Set([hidden]))
    expect(xml).not.toContain(`${hidden}<`)
    expect(xml).toContain(`/blog/${SEED_POSTS[1].slug}<`)
  })

  it('give feed readers every post with a link, a date, an author and a summary', () => {
    const index = blogIndexFixture()
    const xml = blogFeedXml(index, origin)
    expect(xml).toContain('<rss version="2.0"')
    expect(xml).toContain('<atom:link href="https://assethive3d.com/blog/feed.xml" rel="self" type="application/rss+xml" />')
    expect(xml.match(/<item>/g)).toHaveLength(index.posts.length)
    for (const post of index.posts) {
      expect(xml).toContain(`<guid isPermaLink="true">https://assethive3d.com/blog/${post.slug}</guid>`)
    }
    expect(xml).toContain('<pubDate>Wed, 16 Dec 2026 18:30:00 GMT</pubDate>')
    expect(xml).toContain('<dc:creator>AssetHive3D Team</dc:creator>')
    // Apostrophes and other characters are escaped, so the XML stays valid.
    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|#39;)/)
  })
})
