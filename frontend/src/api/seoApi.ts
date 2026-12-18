import type {
  SeoPageDetail,
  SeoPageList,
  SeoPageListParams,
  SeoPageSavePayload,
  SeoPageVersion,
  SeoGallery,
  SeoGalleryKind,
  SeoGallerySummary,
  SeoImageText,
  SeoImageTextVersion,
  SeoLibraryImage,
  SeoRedirect,
  SeoRedirectFilter,
  SeoRedirectList,
  SeoRedirectPayload,
  SeoRedirectVersion,
} from '../types/seo'
import { apiClient } from './client'

/** SEO console: page tags (backend seo.views). */

export async function listSeoPages(params: SeoPageListParams = {}): Promise<SeoPageList> {
  const response = await apiClient.get<SeoPageList>('/api/v1/seo/pages/', { params })
  return response.data
}

export async function getSeoPage(path: string): Promise<SeoPageDetail> {
  const response = await apiClient.get<SeoPageDetail>('/api/v1/seo/page/', { params: { path } })
  return response.data
}

export async function saveSeoPage(payload: SeoPageSavePayload): Promise<SeoPageDetail> {
  const response = await apiClient.put<SeoPageDetail>('/api/v1/seo/page/', payload)
  return response.data
}

export async function getSeoPageHistory(path: string): Promise<SeoPageVersion[]> {
  const response = await apiClient.get<{ results: SeoPageVersion[] }>('/api/v1/seo/page/history/', { params: { path } })
  return response.data.results
}

export async function restoreSeoPageVersion(versionId: string, confirmNoindex?: string): Promise<SeoPageDetail> {
  const response = await apiClient.post<SeoPageDetail>('/api/v1/seo/page/restore/', {
    version_id: versionId,
    ...(confirmNoindex ? { confirm_noindex: confirmNoindex } : {}),
  })
  return response.data
}

/** SEO console: 301 redirect rules. */

export async function listSeoRedirects(params: { search?: string; filter?: SeoRedirectFilter; page?: number; page_size?: number } = {}): Promise<SeoRedirectList> {
  const response = await apiClient.get<SeoRedirectList>('/api/v1/seo/redirects/', { params })
  return response.data
}

export async function createSeoRedirect(payload: SeoRedirectPayload): Promise<SeoRedirect> {
  const response = await apiClient.post<SeoRedirect>('/api/v1/seo/redirects/', payload)
  return response.data
}

export async function updateSeoRedirect(id: string, payload: Partial<SeoRedirectPayload>): Promise<SeoRedirect> {
  const response = await apiClient.put<SeoRedirect>(`/api/v1/seo/redirects/${encodeURIComponent(id)}/`, payload)
  return response.data
}

export async function deleteSeoRedirect(id: string): Promise<void> {
  await apiClient.delete(`/api/v1/seo/redirects/${encodeURIComponent(id)}/`)
}

export async function listSeoRedirectHistory(page = 1): Promise<{ count: number; results: SeoRedirectVersion[] }> {
  const response = await apiClient.get<{ count: number; results: SeoRedirectVersion[] }>('/api/v1/seo/redirects/history/', { params: { page } })
  return response.data
}

export async function restoreSeoRedirectVersion(versionId: string, confirmLivePage = false): Promise<SeoRedirect> {
  const response = await apiClient.post<SeoRedirect>('/api/v1/seo/redirects/restore/', {
    version_id: versionId,
    ...(confirmLivePage ? { confirm_live_page: true } : {}),
  })
  return response.data
}

/** SEO console: the image library and alt text for model and plugin pictures (phase 4). */

export async function listSeoImages(params: { search?: string; page?: number; page_size?: number } = {}): Promise<{ count: number; results: SeoLibraryImage[] }> {
  const response = await apiClient.get<{ count: number; results: SeoLibraryImage[] }>('/api/v1/seo/images/', { params })
  return response.data
}

export async function uploadSeoImage(file: File, text: Partial<SeoImageText>): Promise<SeoLibraryImage> {
  const form = new FormData()
  form.append('image', file)
  for (const [key, value] of Object.entries(text)) {
    if (value) form.append(key, value)
  }
  const response = await apiClient.post<SeoLibraryImage>('/api/v1/seo/images/', form)
  return response.data
}

export async function getSeoImage(id: string): Promise<SeoLibraryImage> {
  const response = await apiClient.get<SeoLibraryImage>(`/api/v1/seo/images/${encodeURIComponent(id)}/`)
  return response.data
}

export async function updateSeoImage(id: string, text: Partial<SeoImageText>): Promise<SeoLibraryImage> {
  const response = await apiClient.put<SeoLibraryImage>(`/api/v1/seo/images/${encodeURIComponent(id)}/`, text)
  return response.data
}

export async function deleteSeoImage(id: string): Promise<void> {
  await apiClient.delete(`/api/v1/seo/images/${encodeURIComponent(id)}/`)
}

export async function listSeoGalleries(params: { kind: SeoGalleryKind; search?: string; filter?: 'missing'; page?: number; page_size?: number }): Promise<{ count: number; results: SeoGallerySummary[] }> {
  const response = await apiClient.get<{ count: number; results: SeoGallerySummary[] }>('/api/v1/seo/galleries/', { params })
  return response.data
}

export async function getSeoGallery(kind: SeoGalleryKind, slug: string): Promise<SeoGallery> {
  const response = await apiClient.get<SeoGallery>('/api/v1/seo/gallery/', { params: { kind, slug } })
  return response.data
}

export async function saveSeoGallery(kind: SeoGalleryKind, slug: string, pictures: { id: string; alt_text: string }[]): Promise<SeoGallery> {
  const response = await apiClient.put<SeoGallery>('/api/v1/seo/gallery/', { kind, slug, pictures })
  return response.data
}

export async function getSeoImageHistory(params: { image_id?: string; path?: string; page?: number }): Promise<{ count: number; results: SeoImageTextVersion[] }> {
  const response = await apiClient.get<{ count: number; results: SeoImageTextVersion[] }>('/api/v1/seo/images/history/', { params })
  return response.data
}

export async function restoreSeoImageText(versionId: string): Promise<void> {
  await apiClient.post('/api/v1/seo/images/restore/', { version_id: versionId })
}
