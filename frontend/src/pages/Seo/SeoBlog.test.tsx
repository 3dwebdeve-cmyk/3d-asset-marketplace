import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as seoApi from '../../api/seoApi'
import { useToastStore } from '../../store/toastStore'
import { SEED_POSTS, blogIndexFixture } from '../../test/blogFixture'
import { createTestQueryClient, resetToastStore } from '../../test/test-utils'
import type { SeoBlogCategory, SeoBlogPost, SeoBlogPostRow, SeoBlogPostValues, SeoBlogTag } from '../../types/seo'
import { SeoBlogPage } from './SeoBlogPage'
import { SeoBlogPostEditPage } from './SeoBlogPostEditPage'
import { SeoBlogPreviewPage } from './SeoBlogPreviewPage'

vi.mock('../../api/seoApi', () => ({
  listSeoBlogPosts: vi.fn(),
  getSeoBlogPost: vi.fn(),
  createSeoBlogPost: vi.fn(),
  saveSeoBlogPost: vi.fn(),
  deleteSeoBlogPost: vi.fn(),
  getSeoBlogPostHistory: vi.fn(),
  listSeoDeletedBlogPosts: vi.fn(),
  restoreSeoBlogPost: vi.fn(),
  getSeoBlogPreview: vi.fn(),
  listSeoBlogCategories: vi.fn(),
  createSeoBlogCategory: vi.fn(),
  saveSeoBlogCategory: vi.fn(),
  deleteSeoBlogCategory: vi.fn(),
  listSeoBlogTags: vi.fn(),
  renameSeoBlogTag: vi.fn(),
  mergeSeoBlogTag: vi.fn(),
  deleteSeoBlogTag: vi.fn(),
  listSeoBlogAuthors: vi.fn(),
  createSeoBlogAuthor: vi.fn(),
  saveSeoBlogAuthor: vi.fn(),
  deleteSeoBlogAuthor: vi.fn(),
  listSeoImages: vi.fn(),
}))

const CATEGORIES: SeoBlogCategory[] = [
  { id: 'c1', slug: 'tutorials', path: '/blog/category/tutorials', name: 'Tutorials', description: '', seo_title: '', meta_description: '', post_count: 2, live_count: 2 },
  { id: 'c2', slug: 'news', path: '/blog/category/news', name: 'AssetHive3D News', description: '', seo_title: '', meta_description: '', post_count: 1, live_count: 1 },
]
const TAGS: SeoBlogTag[] = [
  { id: 't1', name: 'Blender', slug: 'blender', path: '/blog/tag/blender', post_count: 3, live_count: 3 },
  { id: 't2', name: 'blender tips', slug: 'blender-tips', path: '/blog/tag/blender-tips', post_count: 1, live_count: 0 },
]

const ROW: SeoBlogPostRow = {
  id: 'p1', title: 'How to buy', slug: 'how-to-buy', path: '/blog/how-to-buy', state: 'live',
  publish_at: '2026-12-16T18:30:00Z', updated_at: '2026-12-17T10:00:00Z', updated_by_name: 'Sam Seo',
  author_name: 'AssetHive3D Team', primary_category: 'Tutorials',
}

function values(overrides: Partial<SeoBlogPostValues> = {}): SeoBlogPostValues {
  return {
    title: 'How to buy', slug: 'how-to-buy', excerpt: 'A short summary.', body: 'Opening.\n\n## Step one\n\nDo it.',
    cover_url: 'https://media.assethive3d.com/a.png', cover_alt: 'A sofa', cover_caption: '', cover_caption_path: '',
    next_links: [], author_id: 'a1', category_ids: ['c1'], primary_category_id: 'c1', tag_names: ['Blender'],
    seo_title: '', meta_description: '', status: 'published', publish_at: '2026-12-16T18:30:00Z',
    ...overrides,
  }
}

function post(overrides: Partial<SeoBlogPost> = {}): SeoBlogPost {
  return { ...ROW, values: values(), created_at: '2026-12-16T10:00:00Z', site_origin: 'https://assethive3d.com', ...overrides }
}

function apiError(status: number, data: unknown): AxiosError {
  const error = new AxiosError('Request failed')
  error.response = { status, data, statusText: '', headers: {}, config: {} } as AxiosResponse
  return error
}

const toasted = (text: string | RegExp) => useToastStore.getState().toasts.some((toast) =>
  typeof text === 'string' ? toast.message === text : text.test(toast.message))

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/console/seo/blog" element={<SeoBlogPage />} />
          <Route path="/console/seo/blog/edit" element={<SeoBlogPostEditPage />} />
          <Route path="/console/seo/blog/preview" element={<SeoBlogPreviewPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  resetToastStore()
  vi.mocked(seoApi.listSeoBlogPosts).mockResolvedValue({
    results: [ROW, { ...ROW, id: 'p2', title: 'Coming soon', slug: 'coming-soon', path: '/blog/coming-soon', state: 'scheduled', publish_at: '2026-12-24T04:30:00Z' }],
    counts: { draft: 0, scheduled: 1, live: 1 },
  })
  vi.mocked(seoApi.listSeoDeletedBlogPosts).mockResolvedValue([
    { id: 'v9', post_id: 'p9', title: 'Old news', values: values({ title: 'Old news' }), action: 'delete', saved_by_name: 'Sam Seo', created_at: '2026-12-17T09:00:00Z' },
  ])
  vi.mocked(seoApi.listSeoBlogCategories).mockResolvedValue(CATEGORIES)
  vi.mocked(seoApi.listSeoBlogTags).mockResolvedValue(TAGS)
  vi.mocked(seoApi.listSeoBlogAuthors).mockResolvedValue([{ id: 'a1', name: 'AssetHive3D Team', photo_url: '', bio: '', is_team: true, post_count: 4 }])
  vi.mocked(seoApi.getSeoBlogPostHistory).mockResolvedValue([])
})

describe('SeoBlogPage', () => {
  it('lists posts with their state and time in India time, and counts per state', async () => {
    renderAt('/console/seo/blog')
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('link', { name: 'How to buy' })).toHaveAttribute('href', '/console/seo/blog/edit?id=p1')
    expect(within(table).getByText('Live')).toBeInTheDocument()
    expect(within(table).getByText('Scheduled')).toBeInTheDocument()
    expect(within(table).getByText(/Goes live 24 Dec 2026/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Scheduled (1)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New post' })).toHaveAttribute('href', '/console/seo/blog/edit')
  })

  it('brings a deleted post back as a draft', async () => {
    vi.mocked(seoApi.restoreSeoBlogPost).mockResolvedValue(post({ title: 'Old news', state: 'draft' }))
    renderAt('/console/seo/blog')
    await userEvent.click(await screen.findByRole('button', { name: 'Bring back as a draft' }))
    await waitFor(() => expect(seoApi.restoreSeoBlogPost).toHaveBeenCalledWith('v9'))
    expect(toasted('“Old news” is back as a draft.')).toBe(true)
  })

  it('deletes a category, sending its address to the blog', async () => {
    vi.mocked(seoApi.deleteSeoBlogCategory).mockResolvedValue()
    renderAt('/console/seo/blog?tab=categories')
    const row = (await screen.findByText('Tutorials')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    expect(within(row).getByRole('textbox', { name: 'Send the old address to' })).toHaveValue('/blog')
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(seoApi.deleteSeoBlogCategory).toHaveBeenCalledWith('c1', '/blog'))
  })

  it('says why a category in use cannot go', async () => {
    vi.mocked(seoApi.deleteSeoBlogCategory).mockRejectedValue(apiError(400, {
      code: 'in_use', errors: { id: '2 posts have this as their main category. Give them another one first.' },
    }))
    renderAt('/console/seo/blog?tab=categories')
    const row = (await screen.findByText('Tutorials')).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toasted(/main category/)).toBe(true))
  })

  it('merges one tag into another, redirecting its address', async () => {
    vi.mocked(seoApi.mergeSeoBlogTag).mockResolvedValue(TAGS[0])
    renderAt('/console/seo/blog?tab=tags')
    const row = (await screen.findByText('Blender', { selector: 'strong' })).closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Merge' }))
    await userEvent.selectOptions(within(row).getByRole('combobox'), 't2')
    await userEvent.click(within(row).getByRole('button', { name: 'Merge' }))
    await waitFor(() => expect(seoApi.mergeSeoBlogTag).toHaveBeenCalledWith('t1', 't2', true))
    expect(toasted('Merged into “Blender”.')).toBe(true)
  })
})

describe('SeoBlogPostEditPage', () => {
  it('fills the address from the title and publishes a new post now', async () => {
    vi.mocked(seoApi.createSeoBlogPost).mockResolvedValue(post({ id: 'new', state: 'live' }))
    renderAt('/console/seo/blog/edit')
    await userEvent.type(await screen.findByLabelText('Title'), 'Ten Blender tips!')
    expect(screen.getByLabelText('Web address')).toHaveValue('ten-blender-tips')
    // The only author is chosen for a new post.
    await waitFor(() => expect(screen.getByLabelText('Author')).toHaveValue('a1'))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tutorials' }))
    expect(screen.getByRole('radio', { name: 'Main category' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Publish now' }))
    await waitFor(() => expect(seoApi.createSeoBlogPost).toHaveBeenCalled())
    expect(vi.mocked(seoApi.createSeoBlogPost).mock.calls[0][0]).toMatchObject({
      title: 'Ten Blender tips!', slug: 'ten-blender-tips', author_id: 'a1',
      category_ids: ['c1'], primary_category_id: 'c1', status: 'published', publish_at: null,
    })
    expect(toasted('Published. It is on the blog within a few seconds.')).toBe(true)
  })

  it('shows what is missing when publishing is refused', async () => {
    vi.mocked(seoApi.createSeoBlogPost).mockRejectedValue(apiError(400, {
      detail: 'Check the fields.', errors: { excerpt: 'Write a short summary before publishing.', cover_url: 'Choose a cover picture before publishing.' },
    }))
    renderAt('/console/seo/blog/edit')
    await userEvent.type(await screen.findByLabelText('Title'), 'Draft')
    await userEvent.click(screen.getByRole('button', { name: 'Publish now' }))
    expect(await screen.findByText('Write a short summary before publishing.')).toBeInTheDocument()
    expect(screen.getByText('Choose a cover picture before publishing.')).toBeInTheDocument()
    expect(screen.getByText('Some fields need a look before this can be saved.')).toBeInTheDocument()
  })

  it('schedules a post for a time in India time', async () => {
    vi.mocked(seoApi.getSeoBlogPost).mockResolvedValue(post({ state: 'draft', publish_at: null, values: values({ status: 'draft', publish_at: null }) }))
    vi.mocked(seoApi.saveSeoBlogPost).mockResolvedValue(post({ state: 'scheduled', publish_at: '2027-01-05T04:30:00Z' }))
    renderAt('/console/seo/blog/edit?id=p1')
    const when = await screen.findByLabelText('Or go live on (India time, IST)')
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeDisabled()
    // A time already gone is refused before anything is sent.
    fireEvent.change(when, { target: { value: '2020-01-05T10:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    expect(screen.getByText('Pick a time in the future, or use Publish now.')).toBeInTheDocument()
    expect(seoApi.saveSeoBlogPost).not.toHaveBeenCalled()
    fireEvent.change(when, { target: { value: '2099-01-05T10:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(seoApi.saveSeoBlogPost).toHaveBeenCalled())
    expect(vi.mocked(seoApi.saveSeoBlogPost).mock.calls[0]).toEqual(['p1', expect.objectContaining({ status: 'published', publish_at: '2099-01-05T10:00:00+05:30' })])
  })

  it('offers to redirect the old address when a live post moves, and updates it in place', async () => {
    vi.mocked(seoApi.getSeoBlogPost).mockResolvedValue(post())
    vi.mocked(seoApi.saveSeoBlogPost).mockResolvedValue(post({ slug: 'buying', path: '/blog/buying', redirected_from: '/blog/how-to-buy' }))
    renderAt('/console/seo/blog/edit?id=p1')
    const slug = await screen.findByLabelText('Web address')
    expect(screen.getByRole('button', { name: 'Update the live post' })).toBeDisabled()
    await userEvent.clear(slug)
    await userEvent.type(slug, 'buying')
    const redirect = screen.getByRole('checkbox', { name: /Send the old address \/blog\/how-to-buy/ })
    expect(redirect).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Update the live post' }))
    await waitFor(() => expect(seoApi.saveSeoBlogPost).toHaveBeenCalled())
    expect(vi.mocked(seoApi.saveSeoBlogPost).mock.calls[0][1]).toMatchObject({
      slug: 'buying', redirect_old: true, status: 'published', publish_at: '2026-12-16T18:30:00Z',
    })
    expect(toasted(/\/blog\/how-to-buy now redirects to \/blog\/buying/)).toBe(true)
  })

  it('writes headings and lists with the toolbar, and previews them', async () => {
    vi.mocked(seoApi.getSeoBlogPost).mockResolvedValue(post({ values: values({ body: '' }) }))
    renderAt('/console/seo/blog/edit?id=p1')
    const text = await screen.findByLabelText('Text')
    await userEvent.click(screen.getByRole('button', { name: 'Heading' }))
    expect(text).toHaveValue('## Heading')
    const preview = screen.getByLabelText('Text preview')
    expect(within(preview).getByRole('heading', { level: 2, name: 'Heading' })).toBeInTheDocument()
    fireEvent.change(text, { target: { value: 'Intro with **bold**.\n\n- One\n- Two' } })
    expect(within(preview).getByText('bold').tagName).toBe('STRONG')
    expect(within(preview).getAllByRole('listitem')).toHaveLength(2)
  })

  it('suggests the most used tags and adds one with a click', async () => {
    vi.mocked(seoApi.getSeoBlogPost).mockResolvedValue(post({ values: values({ tag_names: [] }) }))
    renderAt('/console/seo/blog/edit?id=p1')
    await userEvent.click(await screen.findByRole('button', { name: '+ Blender' }))
    expect(screen.getByRole('button', { name: 'Remove Blender' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Blender' })).not.toBeInTheDocument()
  })
})

describe('SeoBlogPreviewPage', () => {
  it('shows the post as readers will see it, marked as a preview and never indexed', async () => {
    const draft = SEED_POSTS[0]
    vi.mocked(seoApi.getSeoBlogPreview).mockResolvedValue({ ...draft, state: 'draft', index: blogIndexFixture() })
    renderAt('/console/seo/blog/preview?id=p1')
    expect(await screen.findByRole('heading', { level: 1, name: draft.title })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Preview, not public. This is a draft.')
    expect(screen.getByRole('link', { name: 'Back to the editor' })).toHaveAttribute('href', '/console/seo/blog/edit?id=p1')
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow')
  })
})
