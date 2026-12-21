import { readFileSync } from 'node:fs'

import type { BlogCategory, BlogIndex, BlogPostDetail, BlogPostSummary, BlogTag, BlogTerm } from '../lib/blog'
import { blogReadingMinutes, blogWordCount } from '../lib/blogBody'

/**
 * The blog as the API serves it, built from the posts the database starts with
 * (backend/seo/migrations/0005_blog_posts.json, loaded by migration 0005). Tests of the blog's
 * pages, the Worker and the text format use these, so they check the real posts.
 */

interface SeedPost {
  slug: string
  title: string
  seo_title: string
  excerpt: string
  body: string
  cover_url: string
  cover_alt: string
  cover_caption: string
  cover_caption_path: string
  next_links: { label: string; path: string }[]
  category: string
  published: string
  updated: string
}

interface Seed {
  author: string
  categories: { slug: string; name: string; description: string }[]
  posts: SeedPost[]
}

// Tests run from frontend/ (as package.json's scripts and CI do).
const SEED_FILE = '../backend/seo/migrations/0005_blog_posts.json'

export const BLOG_SEED: Seed = JSON.parse(readFileSync(SEED_FILE, 'utf-8')) as Seed

/** The team author's bio, as migration 0005 writes it. */
const TEAM_BIO = 'The people who run AssetHive3D: 3D artists, developers and support.'

/** Midnight in India time on that day, as the migration publishes them. */
function istMidnight(day: string): string {
  return new Date(`${day}T00:00:00+05:30`).toISOString()
}

function categoryTerm(slug: string): BlogTerm {
  const category = BLOG_SEED.categories.find((item) => item.slug === slug)
  if (!category) throw new Error(`No category ${slug}`)
  return { slug: category.slug, name: category.name }
}

function seedDetail(post: SeedPost): BlogPostDetail {
  const words = blogWordCount(post.body)
  const primary = categoryTerm(post.category)
  return {
    slug: post.slug,
    title: post.title,
    seo_title: post.seo_title,
    excerpt: post.excerpt,
    meta_description: '',
    cover_url: post.cover_url,
    cover_alt: post.cover_alt,
    published_at: istMidnight(post.published),
    updated_at: istMidnight(post.updated),
    primary_category: primary,
    categories: [primary],
    tags: [],
    author: { name: BLOG_SEED.author, photo_url: '', bio: TEAM_BIO, is_team: true },
    word_count: words,
    reading_minutes: blogReadingMinutes(words),
    body: post.body,
    cover_caption: post.cover_caption,
    cover_caption_path: post.cover_caption_path,
    next_links: post.next_links,
    related: [],
  }
}

export function summaryOf(post: BlogPostDetail): BlogPostSummary {
  const { body: _body, cover_caption: _caption, cover_caption_path: _captionPath, next_links: _links, related: _related, ...summary } = post
  return summary
}

/** Up to three other posts, those sharing the main category first (as backend seo.blog does). */
export function withRelated(post: BlogPostDetail, posts: readonly BlogPostDetail[]): BlogPostDetail {
  const others = posts.filter((item) => item.slug !== post.slug)
  const same = others.filter((item) => item.primary_category?.slug === post.primary_category?.slug)
  const rest = others.filter((item) => !same.includes(item))
  return { ...post, related: [...same, ...rest].slice(0, 3).map(summaryOf) }
}

/** The four posts the blog starts with, each with its related posts. */
export const SEED_POSTS: BlogPostDetail[] = (() => {
  const posts = BLOG_SEED.posts.map(seedDetail)
  return posts.map((post) => withRelated(post, posts))
})()

/** The index the API serves for these posts: every category, and the tags live posts use. */
export function blogIndexFixture(posts: readonly BlogPostDetail[] = SEED_POSTS): BlogIndex {
  const categories: BlogCategory[] = BLOG_SEED.categories.map((category) => ({
    ...category,
    seo_title: '',
    meta_description: '',
    post_count: posts.filter((post) => post.categories.some((item) => item.slug === category.slug)).length,
  }))
  const tags = new Map<string, BlogTag>()
  for (const post of posts) {
    for (const tag of post.tags) {
      const known = tags.get(tag.slug)
      tags.set(tag.slug, { ...tag, post_count: (known?.post_count ?? 0) + 1 })
    }
  }
  return {
    posts: [...posts].sort((a, b) => b.published_at.localeCompare(a.published_at)).map(summaryOf),
    categories,
    tags: [...tags.values()],
    list_index_min: 3,
  }
}

/** A blog with this many posts (copies of the real ones, each with its own address, title and
 * day, newest first: "... (1)" is the newest), for the front page's page numbers. */
export function manyPosts(count: number): BlogPostDetail[] {
  const newest = Date.parse('2026-12-20T00:00:00+05:30')
  return Array.from({ length: count }, (_, index) => {
    const seed = SEED_POSTS[index % SEED_POSTS.length]
    const day = new Date(newest - index * 86_400_000).toISOString()
    return { ...seed, slug: `${seed.slug}-${index + 1}`, title: `${seed.title} (${index + 1})`, published_at: day, updated_at: day, related: [] }
  })
}

/** The same posts with a tag on some of them. */
export function taggedPosts(tag: BlogTerm, count: number, posts: readonly BlogPostDetail[] = SEED_POSTS): BlogPostDetail[] {
  return posts.map((post, index) => (index < count ? { ...post, tags: [...post.tags, tag] } : post))
}
