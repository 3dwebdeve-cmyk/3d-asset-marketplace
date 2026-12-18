import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  BLOG_CATEGORIES,
  BLOG_POSTS,
  BLOG_SEO,
  blogPostTexts,
  blogReadingMinutes,
  BLOG_CATEGORY_INDEX_MIN,
  categoriesWithPosts,
  isBlogCategoryIndexable,
  formatBlogDate,
  getBlogPost,
  parseInline,
  plainInline,
  relatedBlogPosts,
  sectionId,
  sortedBlogPosts,
} from './blog'
import { blogCategoryMeta, blogIndexMeta, blogPostMeta, buildBlogPostGraph } from './blogSeo'
import { getGuide } from './guides'
import { isKnownAppPath } from '../../worker/routes'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Every [link](/path) in a post, and the links at its end. */
function postLinks(post: (typeof BLOG_POSTS)[number]): string[] {
  const inline = blogPostTexts(post).flatMap((text) => parseInline(text))
    .flatMap((part) => (part.kind === 'link' ? [part.path] : []))
  return [...inline, ...post.actions.map((action) => action.path)]
}

describe('blog posts', () => {
  it('have unique lower-case slugs and unique copy', () => {
    const slugs = BLOG_POSTS.map((post) => post.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const slug of slugs) {
      expect(slug).toMatch(SLUG)
      // /blog/category/<slug> is the category list, never a post.
      expect(slug).not.toBe('category')
    }
    expect(new Set(BLOG_POSTS.map((post) => post.title)).size).toBe(BLOG_POSTS.length)
    expect(new Set(BLOG_POSTS.map((post) => post.description)).size).toBe(BLOG_POSTS.length)
    expect(new Set(BLOG_POSTS.map((post) => post.h1)).size).toBe(BLOG_POSTS.length)
  })

  it('keep titles and descriptions inside what a search result shows', () => {
    for (const post of BLOG_POSTS) {
      expect(post.title.length, post.slug).toBeLessThanOrEqual(52)
      expect(post.description.length, post.slug).toBeGreaterThanOrEqual(90)
      expect(post.description.length, post.slug).toBeLessThanOrEqual(165)
      expect(blogPostMeta(post).title).toBe(`${post.title} | AssetHive3D`)
    }
    expect(blogIndexMeta().title.length).toBeLessThanOrEqual(66)
    for (const category of BLOG_CATEGORIES) {
      expect(category.slug).toMatch(SLUG)
      expect(category.description.length, category.slug).toBeGreaterThanOrEqual(90)
      expect(category.description.length, category.slug).toBeLessThanOrEqual(165)
    }
    expect(BLOG_SEO.description.length).toBeLessThanOrEqual(165)
  })

  it('belong to a known category and have real dates', () => {
    const categories = new Set(BLOG_CATEGORIES.map((category) => category.slug))
    for (const post of BLOG_POSTS) {
      expect(categories.has(post.category), post.slug).toBe(true)
      for (const date of [post.published, post.updated]) {
        expect(date, post.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(Number.isNaN(Date.parse(date)), post.slug).toBe(false)
      }
      expect(post.updated >= post.published, post.slug).toBe(true)
    }
  })

  it('link only to pages the app has', () => {
    for (const post of BLOG_POSTS) {
      const links = postLinks(post)
      expect(post.actions.length, post.slug).toBeGreaterThan(0)
      for (const path of links) {
        expect(path.startsWith('/') && !path.startsWith('//'), `${post.slug} -> ${path}`).toBe(true)
        const ok = path.startsWith('/guides/') ? Boolean(getGuide(path.slice('/guides/'.length)))
          : path.startsWith('/blog/') ? Boolean(getBlogPost(path.slice('/blog/'.length)))
          : isKnownAppPath(path)
        expect(ok, `${post.slug} -> ${path}`).toBe(true)
      }
    }
  })

  it('leave no markup unread: every * and [ is part of **bold** or a [link](/path)', () => {
    for (const post of BLOG_POSTS) {
      for (const text of blogPostTexts(post)) expect(plainInline(text), post.slug).not.toMatch(/[*[\]]/)
    }
  })

  it('use one of our own renders as the cover, with alt text', () => {
    for (const post of BLOG_POSTS) {
      expect(post.cover.src, post.slug).toMatch(/^https:\/\/media\.assethive3d\.com\/models\/[A-Z]{3}-\d{6}\/render_[A-Z]{3}-\d{6}_\d{2}\.(png|jpg)\?v=[0-9a-f]+$/)
      expect(post.cover.modelSlug).toMatch(SLUG)
      expect(post.cover.alt.length).toBeGreaterThan(10)
    }
  })

  it('make no ranking or superlative claims', () => {
    const text = JSON.stringify(BLOG_POSTS).toLowerCase()
    for (const banned of ['#1', 'cheapest', 'unlimited', 'guaranteed', 'the best ', 'number one']) {
      expect(text).not.toContain(banned)
    }
  })

  it('fit on the front page: there is no second page yet', () => {
    // Past 12 posts the front page needs page numbers (or a "Load more"): build that first.
    expect(BLOG_POSTS.length).toBeLessThanOrEqual(12)
  })

  it('give every section heading its own anchor', () => {
    for (const post of BLOG_POSTS) {
      const ids = post.sections.map((section) => sectionId(section.heading))
      expect(new Set(ids).size, post.slug).toBe(ids.length)
      for (const id of ids) expect(id, post.slug).toMatch(SLUG)
    }
  })
})

describe('blog helpers', () => {
  it('reads **bold** and [links](/path), and nothing else, as markup', () => {
    expect(parseInline('See **All variations** on [3D models](/3d-models).')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'bold', text: 'All variations' },
      { kind: 'text', text: ' on ' },
      { kind: 'link', text: '3D models', path: '/3d-models' },
      { kind: 'text', text: '.' },
    ])
    // A link to another site is not markup.
    expect(parseInline('[x](https://example.com)')).toEqual([{ kind: 'text', text: '[x](https://example.com)' }])
  })

  it('sorts newest first and keeps the order of posts from the same day', () => {
    const sorted = sortedBlogPosts([
      { ...BLOG_POSTS[0], slug: 'a', published: '2026-01-01' },
      { ...BLOG_POSTS[0], slug: 'b', published: '2026-03-01' },
      { ...BLOG_POSTS[0], slug: 'c', published: '2026-03-01' },
    ])
    expect(sorted.map((post) => post.slug)).toEqual(['b', 'c', 'a'])
  })

  it('suggests other posts, its own category first', () => {
    const post = BLOG_POSTS.find((item) => item.category === 'tutorials')!
    const related = relatedBlogPosts(post)
    expect(related).not.toContain(post)
    expect(related[0].category).toBe('tutorials')
    expect(related.length).toBeLessThanOrEqual(3)
  })

  it('formats dates and reading time the same everywhere', () => {
    expect(formatBlogDate('2026-12-17')).toBe('17 December 2026')
    for (const post of BLOG_POSTS) expect(blogReadingMinutes(post)).toBeGreaterThanOrEqual(1)
  })

  it('keeps a category out of search until it has enough posts, and an empty one off the links', () => {
    for (const category of BLOG_CATEGORIES) {
      const count = BLOG_POSTS.filter((post) => post.category === category.slug).length
      expect(isBlogCategoryIndexable(category.slug)).toBe(count >= BLOG_CATEGORY_INDEX_MIN)
      if (count >= BLOG_CATEGORY_INDEX_MIN) expect(blogCategoryMeta(category)).not.toHaveProperty('robots')
      else expect(blogCategoryMeta(category).robots).toBe('noindex, follow')
      expect(categoriesWithPosts().includes(category)).toBe(count > 0)
    }
  })

  it('describes a post as a BlogPosting by the AssetHive3D Team with a resized cover', () => {
    const post = BLOG_POSTS[0]
    const graph = buildBlogPostGraph(post, 'https://assethive3d.com')['@graph'] as Record<string, any>[]
    const article = graph.find((item) => item['@type'] === 'BlogPosting')!
    expect(article).toMatchObject({
      headline: post.h1,
      description: post.description,
      datePublished: post.published,
      dateModified: post.updated,
      url: `https://assethive3d.com/blog/${post.slug}`,
      author: { '@type': 'Organization', name: 'AssetHive3D Team' },
    })
    expect(article.image[0]).toContain('/cdn-cgi/image/width=1200,')
    expect(graph.some((item) => item['@type'] === 'BreadcrumbList')).toBe(true)
  })
})

describe('blog pages in the SEO console', () => {
  // The console lists these pages from the backend (backend/seo/pages.py) until phase 5 moves the
  // blog into the database; a post or category missing there could not get tags.
  it('are all listed in backend/seo/pages.py', () => {
    const source = readFileSync('../backend/seo/pages.py', 'utf-8')
    const listed = (name: string) => [...(new RegExp(`${name} = \\(([\\s\\S]*?)\\)`).exec(source)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((match) => match[1])
    expect(listed('BLOG_POST_SLUGS').sort()).toEqual(BLOG_POSTS.map((post) => post.slug).sort())
    expect(listed('BLOG_CATEGORY_SLUGS').sort()).toEqual(BLOG_CATEGORIES.map((category) => category.slug).sort())
  })
})
