import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

import { categoriesWithPosts, type BlogIndex, type BlogPostDetail } from '../../lib/blog'
import { blogSections, parseBlogBody, plainInline } from '../../lib/blogBody'
import { SEED_POSTS, blogIndexFixture, manyPosts, taggedPosts } from '../../test/blogFixture'
import { createTestQueryClient } from '../../test/test-utils'
import { BlogIndexPage } from './BlogIndexPage'
import { BlogPostPage } from './BlogPostPage'

const api = vi.hoisted(() => ({ index: undefined as BlogIndex | undefined, posts: [] as BlogPostDetail[] }))

vi.mock('../../api/blogApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/blogApi')>()
  return {
    ...actual,
    getBlogIndex: async () => api.index,
    getBlogPost: async (slug: string) => {
      const post = api.posts.find((item) => item.slug === slug)
      if (post) return post
      const headers = new AxiosHeaders()
      throw new AxiosError('Not found', 'ERR_BAD_REQUEST', { headers }, {}, { status: 404, statusText: 'Not Found', headers, config: { headers }, data: {} })
    },
  }
})

beforeEach(() => {
  api.posts = SEED_POSTS
  api.index = blogIndexFixture(SEED_POSTS)
})

function at(path: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/blog" element={<BlogIndexPage />} />
          <Route path="/blog/category/:categorySlug" element={<BlogIndexPage />} />
          <Route path="/blog/tag/:tagSlug" element={<BlogIndexPage />} />
          <Route path="/blog/:slug" element={<BlogPostPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

it('shows a post with one h1, its sections, cover credit, next steps and article tags', async () => {
  const post = SEED_POSTS[0]
  at(`/blog/${post.slug}`)
  expect(await screen.findByRole('heading', { level: 1, name: post.title })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  for (const section of blogSections(parseBlogBody(post.body)).sections) {
    expect(screen.getByRole('heading', { level: 2, name: plainInline(section.heading) })).toBeInTheDocument()
  }
  expect(screen.getByText(/By AssetHive3D Team/)).toBeInTheDocument()
  expect(screen.getByRole('img', { name: post.cover_alt })).toHaveAttribute('src', expect.stringContaining('/cdn-cgi/image/'))
  expect(screen.getByRole('link', { name: post.cover_caption })).toHaveAttribute('href', post.cover_caption_path)
  const next = screen.getByRole('complementary', { name: 'What to do next' })
  for (const link of post.next_links) {
    expect(within(next).getByRole('link', { name: link.label })).toHaveAttribute('href', link.path)
  }
  expect(document.title).toBe(`${post.seo_title} | AssetHive3D`)
  expect(document.querySelector('meta[property="og:type"]')?.getAttribute('content')).toBe('article')
  expect(document.querySelector('meta[property="article:published_time"]')?.getAttribute('content')).toBe(post.published_at)
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain(`/blog/${post.slug}`)
})

it('shows a post\'s tags as links, and a person as its author', async () => {
  const post: BlogPostDetail = {
    ...SEED_POSTS[1],
    tags: [{ slug: 'blender', name: 'Blender' }],
    author: { name: 'Asha Rao', photo_url: '', bio: 'Makes furniture models.', is_team: false },
  }
  api.posts = [post]
  at(`/blog/${post.slug}`)
  const tags = await screen.findByRole('navigation', { name: 'Tags' })
  expect(within(tags).getByRole('link', { name: 'Blender' })).toHaveAttribute('href', '/blog/tag/blender')
  expect(screen.getByText(/Written by/)).toHaveTextContent('Written by Asha Rao. Makes furniture models.')
})

it('lists every post on the front page, newest first, with the categories that have posts', async () => {
  at('/blog')
  expect(screen.getByRole('heading', { level: 1, name: 'AssetHive3D Blog' })).toBeInTheDocument()
  const index = api.index!
  for (const post of index.posts) expect(await screen.findByRole('heading', { level: 2, name: post.title })).toBeInTheDocument()
  const categories = screen.getByRole('navigation', { name: 'Blog categories' })
  expect(within(categories).getAllByRole('link')).toHaveLength(1 + categoriesWithPosts(index).length)
})

it('splits a long front page into pages with page numbers that are links', async () => {
  const posts = manyPosts(30)
  api.index = blogIndexFixture(posts)
  const user = userEvent.setup()
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  at('/blog')
  expect(await screen.findByRole('heading', { level: 2, name: posts[0].title })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(13)
  const pages = screen.getByRole('navigation', { name: 'Blog pages' })
  expect(within(pages).getByRole('link', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page')
  expect(within(pages).getByRole('link', { name: 'Page 3' })).toHaveAttribute('href', '/blog?page=3')
  expect(within(pages).queryByRole('link', { name: /Newer posts/ })).not.toBeInTheDocument()

  await user.click(within(pages).getByRole('link', { name: /Older posts/ }))
  expect(await screen.findByRole('heading', { level: 2, name: posts[13].title })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: posts[0].title })).not.toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(12)
  expect(document.title).toBe('AssetHive3D Blog - Page 2 | AssetHive3D')
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(/\/blog\?page=2$/)
  const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
  expect(within(crumbs).getByRole('link', { name: 'Page 2' })).toHaveAttribute('href', '/blog?page=2')
  expect(within(screen.getByRole('navigation', { name: 'Blog pages' })).getByRole('link', { name: /Newer posts/ })).toHaveAttribute('href', '/blog')
  // The new page starts at the top, not at the page links the reader clicked.
  expect(scrollTo).toHaveBeenCalledOnce()
  scrollTo.mockRestore()
})

it('answers not found past the last page', async () => {
  api.index = blogIndexFixture(manyPosts(20))
  at('/blog?page=3')
  expect(await screen.findByRole('heading', { level: 1, name: 'Page Not Found' })).toBeInTheDocument()
})

it('shows no page numbers while every post fits on one page', async () => {
  at('/blog')
  expect(await screen.findByRole('heading', { level: 2, name: SEED_POSTS[0].title })).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Blog pages' })).not.toBeInTheDocument()
})

it('lists a category\'s posts', async () => {
  at('/blog/category/tutorials')
  expect(await screen.findByRole('heading', { level: 1, name: 'Tutorials' })).toBeInTheDocument()
  const tutorials = SEED_POSTS.filter((post) => post.categories.some((category) => category.slug === 'tutorials'))
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(tutorials.length)
})

it('shows the empty state on a category with no posts, kept out of search', async () => {
  at('/blog/category/industry-and-trends')
  expect(await screen.findByText('There are no posts in this category yet.')).toBeInTheDocument()
  expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow')
})

it('lists the posts with a tag', async () => {
  const posts = taggedPosts({ slug: 'blender', name: 'Blender' }, 3)
  api.index = blogIndexFixture(posts)
  at('/blog/tag/blender')
  expect(await screen.findByRole('heading', { level: 1, name: 'Posts tagged Blender' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3)
  expect(document.querySelector('meta[name="robots"]')).toBeNull()
})

it('does not show a post or list for an unknown or differently cased address', async () => {
  at(`/blog/${SEED_POSTS[0].slug.toUpperCase()}`)
  expect(screen.queryByRole('heading', { level: 1, name: SEED_POSTS[0].title })).not.toBeInTheDocument()
  expect(await screen.findByRole('heading', { level: 1, name: 'Page Not Found' })).toBeInTheDocument()
})

it('answers not found for a post that is not live', async () => {
  at('/blog/not-a-live-post')
  expect(await screen.findByRole('heading', { level: 1, name: 'Page Not Found' })).toBeInTheDocument()
})

it('answers not found for an unknown tag', async () => {
  at('/blog/tag/nothing')
  expect(await screen.findByRole('heading', { level: 1, name: 'Page Not Found' })).toBeInTheDocument()
})
