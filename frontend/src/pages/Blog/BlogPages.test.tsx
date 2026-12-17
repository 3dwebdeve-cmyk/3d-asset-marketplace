import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it } from 'vitest'

import { BLOG_POSTS, categoriesWithPosts, plainInline, sortedBlogPosts } from '../../lib/blog'
import { BlogIndexPage } from './BlogIndexPage'
import { BlogPostPage } from './BlogPostPage'

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/blog" element={<BlogIndexPage />} />
        <Route path="/blog/category/:categorySlug" element={<BlogIndexPage />} />
        <Route path="/blog/:slug" element={<BlogPostPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

it('shows a post with one h1, its sections, cover credit, next steps and article tags', () => {
  const post = BLOG_POSTS[0]
  at(`/blog/${post.slug}`)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 1, name: post.h1 })).toBeInTheDocument()
  for (const section of post.sections) {
    expect(screen.getByRole('heading', { level: 2, name: plainInline(section.heading) })).toBeInTheDocument()
  }
  expect(screen.getByText(/By AssetHive3D Team/)).toBeInTheDocument()
  expect(screen.getByRole('img', { name: post.cover.alt })).toHaveAttribute('src', expect.stringContaining('/cdn-cgi/image/'))
  expect(screen.getByRole('link', { name: `${post.cover.modelName} 3D model` })).toHaveAttribute('href', `/products/${post.cover.modelSlug}`)
  const next = screen.getByRole('complementary', { name: 'What to do next' })
  for (const action of post.actions) {
    expect(within(next).getByRole('link', { name: action.label })).toHaveAttribute('href', action.path)
  }
  // Inline [links](/path) become real links.
  expect(screen.getAllByRole('link', { name: '3D models' })[0]).toHaveAttribute('href', '/3d-models')
  expect(document.title).toBe(`${post.title} | AssetHive3D`)
  expect(document.querySelector('meta[property="og:type"]')?.getAttribute('content')).toBe('article')
  expect(document.querySelector('meta[property="article:published_time"]')?.getAttribute('content')).toBe(post.published)
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain(`/blog/${post.slug}`)
})

it('lists every post on the front page, newest first and large', () => {
  at('/blog')
  expect(screen.getByRole('heading', { level: 1, name: 'AssetHive3D Blog' })).toBeInTheDocument()
  const titles = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  expect(titles).toEqual(sortedBlogPosts().map((post) => post.h1))
  const categories = screen.getByRole('navigation', { name: 'Blog categories' })
  expect(within(categories).getAllByRole('link')).toHaveLength(1 + categoriesWithPosts().length)
})

it('lists a category\'s posts, and says so when it has none', () => {
  at('/blog/category/tutorials')
  expect(screen.getByRole('heading', { level: 1, name: 'Tutorials' })).toBeInTheDocument()
  const tutorials = BLOG_POSTS.filter((post) => post.category === 'tutorials')
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(tutorials.length)
})

it('shows the empty state on a category with no posts', () => {
  at('/blog/category/industry-and-trends')
  expect(screen.getByText('There are no posts in this category yet.')).toBeInTheDocument()
  expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow')
})

it('does not show a post or category for an unknown or differently cased address', () => {
  at(`/blog/${BLOG_POSTS[0].slug.toUpperCase()}`)
  expect(screen.queryByRole('heading', { level: 1, name: BLOG_POSTS[0].h1 })).not.toBeInTheDocument()
})
