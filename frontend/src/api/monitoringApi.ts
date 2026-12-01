import { apiClient } from './client'

export interface SiteError {
  id: number
  source: 'backend' | 'browser'
  title: string
  location: string
  count: number
  first_seen: string
  last_seen: string
  resolved_at: string | null
}

export interface SiteErrorDetail extends SiteError {
  sample: string
}

export async function listSiteErrors(status: 'open' | 'fixed'): Promise<SiteError[]> {
  const { data } = await apiClient.get<{ results: SiteError[] }>('/api/v1/admin/monitoring/errors/', { params: { status } })
  return data.results
}

export async function getSiteError(id: number): Promise<SiteErrorDetail> {
  return (await apiClient.get<SiteErrorDetail>(`/api/v1/admin/monitoring/errors/${id}/`)).data
}

export async function setSiteErrorStatus(id: number, action: 'resolve' | 'reopen'): Promise<SiteErrorDetail> {
  return (await apiClient.post<SiteErrorDetail>(`/api/v1/admin/monitoring/errors/${id}/`, { action })).data
}
