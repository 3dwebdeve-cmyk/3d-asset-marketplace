import { describe, expect, it } from 'vitest'

import { BLOG_SEED, SEED_POSTS, blogIndexFixture, taggedPosts } from '../test/blogFixture'
import {
  BLOG_SEO,
  BLOG_SLUG,
  categoriesWithPosts,
  formatBlogDate,
  isBlogListIndexable,
  newestBlogUpdate,
  readBlogIndex,
  readBlogPost,
  wasUpdatedLater,
} from './blog'
import { blogBodyTexts, blogReadingMinutes, blogWordCount, parseBlogBody, parseInline, plainInline, safeHref } from './blogBody'
import { blogCategoryMeta, blogIndexMeta, blogPostMeta, blogTagMeta, buildBlogPostGraph } from './blogSeo'
import { getGuide } from './guides'
import { isKnownAppPath } from '../../worker/routes'

const POST_SLUGS = new Set(SEED_POSTS.map((post) => post.slug))

/** Every link in a post's text, and the buttons at its end. */
function postLinks(post: (typeof SEED_POSTS)[number]): string[] {
  const inline = blogBodyTexts(parseBlogBody(post.body)).flatMap((text) => parseInline(text))
    .flatMap((part) => (part.kind === 'link' ? [part.href] : []))
  return [...inline, ...post.next_links.map((link) => link.path), post.cover_caption_path].filter(Boolean)
}

describe('the posts the blog starts with (migration 0005)', () => {
  it('have unique lower-case slugs and unique copy', () => {
    expect(POST_SLUGS.size).toBe(SEED_POSTS.length)
    for (const post of SEED_POSTS) {
      expect(post.slug).toMatch(BLOG_SLUG)
      expect(['category', 'tag', 'feed', 'preview']).not.toContain(post.slug)
    }
    expect(new Set(SEED_POSTS.map((post) => post.title)).size).toBe(SEED_POSTS.length)
    expect(new Set(SEED_POSTS.map((post) => post.seo_title)).size).toBe(SEED_POSTS.length)
    expect(new Set(SEED_POSTS.map((post) => post.excerpt)).size).toBe(SEED_POSTS.length)
  })

  it('keep titles and descriptions inside what a search result shows', () => {
    for (const post of SEED_POSTS) {
      expect(post.seo_title.length, post.slug).toBeLessThanOrEqual(52)
      expect(post.excerpt.length, post.slug).toBeGreaterThanOrEqual(90)
      expect(post.excerpt.length, post.slug).toBeLessThanOrEqual(165)
      expect(blogPostMeta(post).title).toBe(`${post.seo_title} | AssetHive3D`)
    }
    expect(blogIndexMeta().title.length).toBeLessThanOrEqual(66)
    for (const category of BLOG_SEED.categories) {
      expect(category.slug).toMatch(BLOG_SLUG)
      expect(category.description.length, category.slug).toBeGreaterThanOrEqual(90)
      expect(category.description.length, category.slug).toBeLessThanOrEqual(165)
    }
    expect(BLOG_SEO.description.length).toBeLessThanOrEqual(165)
  })

  it('belong to a known category and have real dates', () => {
    const categories = new Set(BLOG_SEED.categories.map((category) => category.slug))
    for (const post of BLOG_SEED.posts) {
      expect(categories.has(post.category), post.slug).toBe(true)
      for (const date of [post.published, post.updated]) {
        expect(date, post.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(Number.isNaN(Date.parse(date)), post.slug).toBe(false)
      }
      expect(post.updated >= post.published, post.slug).toBe(true)
    }
  })

  it('link only to pages the app has', () => {
    for (const post of SEED_POSTS) {
      expect(post.next_links.length, post.slug).toBeGreaterThan(0)
      for (const path of postLinks(post)) {
        expect(path.startsWith('/') && !path.startsWith('//'), `${post.slug} -> ${path}`).toBe(true)
        const ok = path.startsWith('/guides/') ? Boolean(getGuide(path.slice('/guides/'.length)))
          : path.startsWith('/blog/') ? POST_SLUGS.has(path.slice('/blog/'.length))
          : isKnownAppPath(path)
        expect(ok, `${post.slug} -> ${path}`).toBe(true)
      }
    }
  })

  it('leave no markup unread: every * and [ is part of **bold** or a [link](/path)', () => {
    for (const post of SEED_POSTS) {
      for (const text of blogBodyTexts(parseBlogBody(post.body))) expect(plainInline(text), post.slug).not.toMatch(/[*[\]]/)
    }
  })

  it('use one of our own renders as the cover, with alt text and the model under it', () => {
    for (const post of SEED_POSTS) {
      expect(post.cover_url, post.slug).toMatch(/^https:\/\/media\.assethive3d\.com\/models\/[A-Z]{3}-\d{6}\/render_[A-Z]{3}-\d{6}_\d{2}\.(png|jpg)\?v=[0-9a-f]+$/)
      expect(post.cover_alt.length).toBeGreaterThan(10)
      expect(post.cover_caption).toMatch(/ 3D model$/)
      expect(post.cover_caption_path).toMatch(/^\/products\/[a-z0-9-]+$/)
    }
  })

  it('make no ranking or superlative claims', () => {
    const text = JSON.stringify(BLOG_SEED.posts).toLowerCase()
    for (const banned of ['#1', 'cheapest', 'unlimited', 'guaranteed', 'the best ', 'number one']) {
      expect(text).not.toContain(banned)
    }
  })

  it('give every heading its own anchor', () => {
    for (const post of SEED_POSTS) {
      const ids = parseBlogBody(post.body).flatMap((block) => (block.kind === 'heading' ? [block.id] : []))
      expect(ids.length, post.slug).toBeGreaterThan(0)
      expect(new Set(ids).size, post.slug).toBe(ids.length)
      for (const id of ids) expect(id, post.slug).toMatch(BLOG_SLUG)
    }
  })
})

describe('the post text format', () => {
  it('reads headings, paragraphs, lists and pictures', () => {
    const blocks = parseBlogBody([
      'Opening words.',
      '',
      '## First steps',
      '',
      '1. Sign in',
      '2. Pay',
      '',
      '### Details',
      '- One',
      '- Two',
      '',
      '![A sofa](https://media.assethive3d.com/a.png)',
      '',
      '## First steps',
    ].join('\n'))
    expect(blocks).toEqual([
      { kind: 'paragraph', text: 'Opening words.' },
      { kind: 'heading', level: 2, text: 'First steps', id: 'first-steps' },
      { kind: 'list', ordered: true, items: ['Sign in', 'Pay'] },
      { kind: 'heading', level: 3, text: 'Details', id: 'details' },
      { kind: 'list', ordered: false, items: ['One', 'Two'] },
      { kind: 'image', alt: 'A sofa', src: 'https://media.assethive3d.com/a.png' },
      // The same heading twice still gets an anchor of its own.
      { kind: 'heading', level: 2, text: 'First steps', id: 'first-steps-2' },
    ])
  })

  it('reads **bold** and links to this site or https, and nothing else, as markup', () => {
    expect(parseInline('See **All variations** on [3D models](/3d-models).')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'bold', text: 'All variations' },
      { kind: 'text', text: ' on ' },
      { kind: 'link', text: '3D models', href: '/3d-models', external: false },
      { kind: 'text', text: '.' },
    ])
    expect(parseInline('[Blender](https://www.blender.org)')).toEqual([
      { kind: 'link', text: 'Blender', href: 'https://www.blender.org', external: true },
    ])
    for (const unsafe of ['javascript:alert(1)', '//evil.example', 'http://plain.example', 'data:text/html,x']) {
      expect(safeHref(unsafe), unsafe).toBeUndefined()
      expect(parseInline(`[x](${unsafe})`)[0].kind, unsafe).toBe('text')
    }
  })

  it('counts words and reading time as the backend does', () => {
    expect(blogWordCount('## Heading\n\nOne **two** [three](/x).')).toBe(4)
    expect(blogReadingMinutes(0)).toBe(1)
    expect(blogReadingMinutes(299)).toBe(1)
    expect(blogReadingMinutes(300)).toBe(2)
    for (const post of SEED_POSTS) expect(post.reading_minutes).toBeGreaterThanOrEqual(1)
  })
})

describe('blog helpers', () => {
  const index = blogIndexFixture()

  it('formats dates in India time, the same everywhere', () => {
    expect(formatBlogDate('2026-12-16T18:30:00Z')).toBe('17 December 2026')
    expect(wasUpdatedLater({ published_at: '2026-12-16T18:30:00Z', updated_at: '2026-12-17T10:00:00Z' })).toBe(false)
    expect(wasUpdatedLater({ published_at: '2026-12-16T18:30:00Z', updated_at: '2026-12-18T10:00:00Z' })).toBe(true)
    expect(newestBlogUpdate([])).toBe('')
  })

  it('keeps a category or tag out of search until it has enough posts, and an empty category off the links', () => {
    for (const category of index.categories) {
      const indexable = category.post_count >= 3
      expect(isBlogListIndexable(category.post_count, index)).toBe(indexable)
      if (indexable) expect(blogCategoryMeta(category, index)).not.toHaveProperty('robots')
      else expect(blogCategoryMeta(category, index).robots).toBe('noindex, follow')
      expect(categoriesWithPosts(index).includes(category)).toBe(category.post_count > 0)
    }
    const tagged = blogIndexFixture(taggedPosts({ slug: 'blender', name: 'Blender' }, 3))
    expect(blogTagMeta(tagged.tags[0], tagged)).not.toHaveProperty('robots')
    const thin = blogIndexFixture(taggedPosts({ slug: 'blender', name: 'Blender' }, 1))
    expect(blogTagMeta(thin.tags[0], thin).robots).toBe('noindex, follow')
  })

  it('reads the API answers, and drops what is not a post', () => {
    expect(readBlogIndex(index)).toEqual(index)
    expect(readBlogPost(SEED_POSTS[0])).toEqual(SEED_POSTS[0])
    expect(readBlogPost({ ...SEED_POSTS[0], slug: 'Not A Slug' })).toBeNull()
    expect(readBlogIndex({ posts: [{ slug: 'x' }], categories: [], tags: [] })?.posts).toEqual([])
    expect(readBlogIndex('nope')).toBeNull()
  })

  it('describes a post as a BlogPosting by the AssetHive3D Team with a resized cover', () => {
    const post = SEED_POSTS[0]
    const graph = buildBlogPostGraph(post, 'https://assethive3d.com')['@graph'] as Record<string, any>[]
    const article = graph.find((item) => item['@type'] === 'BlogPosting')!
    expect(article).toMatchObject({
      headline: post.title,
      description: post.excerpt,
      url: `https://assethive3d.com/blog/${post.slug}`,
      author: { '@type': 'Organization', name: 'AssetHive3D Team' },
    })
    expect(Date.parse(article.datePublished)).toBe(Date.parse(post.published_at))
    expect(article.image[0]).toContain('/cdn-cgi/image/width=1200,')
    expect(graph.some((item) => item['@type'] === 'BreadcrumbList')).toBe(true)
  })

  it('describes a post by one person as a Person, with its tags as keywords', () => {
    const post = { ...SEED_POSTS[0], author: { name: 'Asha Rao', photo_url: '', bio: '', is_team: false }, tags: [{ slug: 'blender', name: 'Blender' }] }
    const graph = buildBlogPostGraph(post, 'https://assethive3d.com')['@graph'] as Record<string, any>[]
    const article = graph.find((item) => item['@type'] === 'BlogPosting')!
    expect(article.author).toMatchObject({ '@type': 'Person', name: 'Asha Rao' })
    expect(JSON.stringify(article.keywords)).toContain('Blender')
  })
})
