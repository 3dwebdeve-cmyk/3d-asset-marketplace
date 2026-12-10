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

/** The errors filed under a reference code a visitor sent (E-7K3QA9), open or fixed. */
export async function findSiteErrorsByReference(reference: string): Promise<SiteError[]> {
  const { data } = await apiClient.get<{ results: SiteError[] }>('/api/v1/admin/monitoring/errors/', { params: { reference } })
  return data.results
}

export async function getSiteError(id: number): Promise<SiteErrorDetail> {
  return (await apiClient.get<SiteErrorDetail>(`/api/v1/admin/monitoring/errors/${id}/`)).data
}

export async function setSiteErrorStatus(id: number, action: 'resolve' | 'reopen'): Promise<SiteErrorDetail> {
  return (await apiClient.post<SiteErrorDetail>(`/api/v1/admin/monitoring/errors/${id}/`, { action })).data
}

export interface SiteStatus {
  checks: Array<{ check: string; label: string; problem: string | null }>
  uptime: { day: number; week: number; month: number }
  last_heartbeat: string | null
  incidents: Array<{ id: number; check: string; label: string; started_at: string; ended_at: string | null; detail: string }>
}

export async function getSiteStatus(): Promise<SiteStatus> {
  return (await apiClient.get<SiteStatus>('/api/v1/admin/monitoring/status/')).data
}
