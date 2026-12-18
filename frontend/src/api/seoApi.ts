import type {
  SeoPageDetail,
  SeoPageList,
  SeoPageListParams,
  SeoPageSavePayload,
  SeoPageVersion,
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
