import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as seoApi from '../../api/seoApi'
import { useToastStore } from '../../store/toastStore'
import { createTestQueryClient, resetToastStore } from '../../test/test-utils'
import type { SeoGallery, SeoLibraryImage } from '../../types/seo'
import { SeoGalleryPage } from './SeoGalleryPage'
import { SeoImagesPage } from './SeoImagesPage'
import { altTextWarning } from './seoImageText'
import { SeoLibraryPicker } from './SeoLibraryPicker'

vi.mock('../../api/seoApi', () => ({
  listSeoImages: vi.fn(),
  uploadSeoImage: vi.fn(),
  getSeoImage: vi.fn(),
  updateSeoImage: vi.fn(),
  deleteSeoImage: vi.fn(),
  listSeoGalleries: vi.fn(),
  getSeoGallery: vi.fn(),
  saveSeoGallery: vi.fn(),
  getSeoImageHistory: vi.fn(),
  restoreSeoImageText: vi.fn(),
}))

const IMAGE: SeoLibraryImage = {
  id: 'img1', file_url: 'https://media.assethive3d.com/seo/images/a.webp', original_name: 'sofa.png',
  width: 1200, height: 630, size_bytes: 52_000, alt_text: 'Grey sofa', title: 'Sofa banner', caption: '', description: '',
  uploaded_by_name: 'Ivy Images', updated_by_name: 'Ivy Images', created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-18T10:00:00Z',
}

const GALLERY: SeoGallery = {
  kind: 'model', slug: 'oak-chair', name: 'Oak Chair', path: '/products/oak-chair',
  pictures: [
    { id: 'p1', image_url: 'https://cdn.example/1.webp', is_primary: true, alt_text: 'Oak chair, front', default_alt: 'Oak Chair 3D model, image 1' },
    { id: 'p2', image_url: 'https://cdn.example/2.webp', is_primary: false, alt_text: '', default_alt: 'Oak Chair 3D model, image 2' },
  ],
}

function apiError(status: number, data: unknown): AxiosError {
  const error = new AxiosError('Request failed')
  error.response = { status, data, statusText: '', headers: {}, config: {} } as AxiosResponse
  return error
}

const toasted = (text: string) => useToastStore.getState().toasts.some((toast) => toast.message === text)

function renderAt(entry: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/console/seo/images" element={<SeoImagesPage />} />
          <Route path="/console/seo/images/gallery" element={<SeoGalleryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  resetToastStore()
  vi.mocked(seoApi.listSeoImages).mockResolvedValue({ count: 1, results: [IMAGE] })
  vi.mocked(seoApi.getSeoImage).mockResolvedValue({ ...IMAGE, used_by: ['/about'] })
  vi.mocked(seoApi.getSeoImageHistory).mockResolvedValue({ count: 0, results: [] })
  vi.mocked(seoApi.listSeoGalleries).mockResolvedValue({ count: 1, results: [{ slug: 'oak-chair', name: 'Oak Chair', path: '/products/oak-chair', picture_count: 2, missing_count: 1 }] })
  vi.mocked(seoApi.getSeoGallery).mockResolvedValue(GALLERY)
})

describe('Image library', () => {
  it('lists pictures and uploads one with its text', async () => {
    vi.mocked(seoApi.uploadSeoImage).mockResolvedValue({ ...IMAGE, id: 'img2' })
    renderAt('/console/seo/images')
    expect(await screen.findByText('Sofa banner')).toBeInTheDocument()
    const file = new File(['x'], 'chair.png', { type: 'image/png' })
    await userEvent.upload(screen.getByLabelText('Picture'), file)
    await userEvent.type(screen.getByLabelText('Alt text'), 'Oak chair in a sunny room')
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }))
    await waitFor(() => expect(seoApi.uploadSeoImage).toHaveBeenCalledWith(file, { alt_text: 'Oak chair in a sunny room', title: '', caption: '', description: '' }))
    await waitFor(() => expect(toasted('Uploaded to the library.')).toBe(true))
  })

  it('asks for a file before uploading and shows server errors', async () => {
    vi.mocked(seoApi.uploadSeoImage).mockRejectedValue(apiError(400, { errors: { image: 'File is not a valid image.' } }))
    renderAt('/console/seo/images')
    await userEvent.click(await screen.findByRole('button', { name: 'Upload' }))
    expect(screen.getByText('Choose a picture to upload.')).toBeInTheDocument()
    await userEvent.upload(screen.getByLabelText('Picture'), new File(['x'], 'bad.png', { type: 'image/png' }))
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }))
    expect(await screen.findByText('File is not a valid image.')).toBeInTheDocument()
  })

  it('edits a picture, shows where it is used, and deletes after confirming', async () => {
    vi.mocked(seoApi.updateSeoImage).mockResolvedValue({ ...IMAGE, alt_text: 'Grey sofa by a window', changed: true })
    vi.mocked(seoApi.deleteSeoImage).mockResolvedValue()
    renderAt('/console/seo/images?image=img1')
    expect(await screen.findByText('/about')).toBeInTheDocument()
    const alt = screen.getByLabelText('Alt text')
    await userEvent.clear(alt)
    await userEvent.type(alt, 'Grey sofa by a window')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(seoApi.updateSeoImage).toHaveBeenCalledWith('img1', { alt_text: 'Grey sofa by a window', title: 'Sofa banner', caption: '', description: '' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }))
    await waitFor(() => expect(seoApi.deleteSeoImage).toHaveBeenCalledWith('img1'))
  })

  it('names the pages when a picture in use cannot be deleted', async () => {
    vi.mocked(seoApi.deleteSeoImage).mockRejectedValue(apiError(400, { code: 'in_use', errors: { id: 'These pages use it as their share image: /about.' } }))
    renderAt('/console/seo/images?image=img1')
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }))
    await waitFor(() => expect(toasted('These pages use it as their share image: /about.')).toBe(true))
  })

  it('warns about alt text starting with "image of"', () => {
    expect(altTextWarning('Image of a chair')).not.toBeNull()
    expect(altTextWarning('A photo of a lamp')).not.toBeNull()
    expect(altTextWarning('Oak chair, front')).toBeNull()
  })
})

describe('Model and plugin picture alt text', () => {
  it('lists models with pictures still to write', async () => {
    renderAt('/console/seo/images?tab=model')
    const row = (await screen.findByText('Oak Chair')).closest('tr') as HTMLElement
    expect(within(row).getByText('1 to write')).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: 'Write alt text' })).toHaveAttribute('href', '/console/seo/images/gallery?kind=model&slug=oak-chair')
    expect(seoApi.listSeoGalleries).toHaveBeenCalledWith(expect.objectContaining({ kind: 'model' }))
  })

  it('saves only the pictures that changed', async () => {
    vi.mocked(seoApi.saveSeoGallery).mockResolvedValue({ ...GALLERY, changed: 1 })
    renderAt('/console/seo/images/gallery?kind=model&slug=oak-chair')
    const second = await screen.findByLabelText('Picture 2')
    expect(second).toHaveAttribute('placeholder', 'Oak Chair 3D model, image 2')
    await userEvent.type(second, 'Oak chair, back')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(seoApi.saveSeoGallery).toHaveBeenCalledWith('model', 'oak-chair', [{ id: 'p2', alt_text: 'Oak chair, back' }]))
    await waitFor(() => expect(toasted('Saved. The page shows it within a few seconds.')).toBe(true))
  })

  it('puts a picture back to the built-in text', async () => {
    vi.mocked(seoApi.saveSeoGallery).mockResolvedValue({ ...GALLERY, changed: 1 })
    renderAt('/console/seo/images/gallery?kind=model&slug=oak-chair')
    await userEvent.click(await screen.findByRole('button', { name: 'Use the built-in text' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(seoApi.saveSeoGallery).toHaveBeenCalledWith('model', 'oak-chair', [{ id: 'p1', alt_text: '' }]))
  })
})

describe('Share image picker', () => {
  it('hands back the chosen library picture', async () => {
    const onPick = vi.fn()
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <SeoLibraryPicker onPick={onPick} />
      </QueryClientProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Choose from the image library' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Use Sofa banner' }))
    expect(onPick).toHaveBeenCalledWith(IMAGE)
  })
})
