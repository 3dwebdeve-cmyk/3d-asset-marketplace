import { apiClient } from './client'
import type {
  AdminPlugin,
  AdminPluginCreatePayload,
  AdminPluginListParams,
  AdminPluginUpdatePayload,
  PaginatedAdminPlugins,
  PaginatedPluginCategories,
  PaginatedPublicPlugins,
  PluginCategory,
  PluginCategoryCreatePayload,
  PluginCategoryListParams,
  PluginCategoryUpdatePayload,
  PluginFile,
  PluginFileUploadPayload,
  PluginImage,
  PluginApprovePayload,
  PluginImageUploadPayload,
  PluginRejectPayload,
  PublicPluginCategoryListParams,
  PublicPluginDetail,
  PublicPluginListParams,
} from '../types/plugin'

// ─── Public Plugin API ─────────────────────────────────────────────────────

export async function listPublicPlugins(
  params: PublicPluginListParams = {},
): Promise<PaginatedPublicPlugins> {
  const response = await apiClient.get<PaginatedPublicPlugins>('/api/v1/plugins/', { params })
  return response.data
}

export async function getPublicPlugin(slug: string): Promise<PublicPluginDetail> {
  const response = await apiClient.get<PublicPluginDetail>(`/api/v1/plugins/${slug}/`)
  return response.data
}

export async function listPublicPluginCategories(
  params: PublicPluginCategoryListParams = {},
): Promise<PaginatedPluginCategories> {
  const response = await apiClient.get<PaginatedPluginCategories>('/api/v1/plugin-categories/', {
    params,
  })
  return response.data
}

export async function listAdminPlugins(
  params: AdminPluginListParams = {},
): Promise<PaginatedAdminPlugins> {
  const response = await apiClient.get<PaginatedAdminPlugins>('/api/v1/admin/plugins/', { params })
  return response.data
}

export async function getAdminPlugin(pluginId: string): Promise<AdminPlugin> {
  const response = await apiClient.get<AdminPlugin>(`/api/v1/admin/plugins/${pluginId}/`)
  return response.data
}

export async function createAdminPlugin(
  payload: AdminPluginCreatePayload,
): Promise<AdminPlugin> {
  const response = await apiClient.post<AdminPlugin>('/api/v1/admin/plugins/', payload)
  return response.data
}

export async function updateAdminPlugin(
  pluginId: string,
  payload: AdminPluginUpdatePayload,
): Promise<AdminPlugin> {
  const response = await apiClient.patch<AdminPlugin>(
    `/api/v1/admin/plugins/${pluginId}/`,
    payload,
  )
  return response.data
}

export async function approveAdminPlugin(
  pluginId: string,
  payload: PluginApprovePayload,
): Promise<AdminPlugin> {
  const response = await apiClient.post<AdminPlugin>(
    `/api/v1/admin/plugins/${pluginId}/approve/`,
    payload,
  )
  return response.data
}

export async function rejectAdminPlugin(
  pluginId: string,
  payload: PluginRejectPayload,
): Promise<AdminPlugin> {
  const response = await apiClient.post<AdminPlugin>(
    `/api/v1/admin/plugins/${pluginId}/reject/`,
    payload,
  )
  return response.data
}

export async function requeueAdminPlugin(pluginId: string): Promise<AdminPlugin> {
  const response = await apiClient.post<AdminPlugin>(`/api/v1/admin/plugins/${pluginId}/requeue/`, {})
  return response.data
}

export async function archiveAdminPlugin(pluginId: string): Promise<AdminPlugin> {
  const response = await apiClient.delete<AdminPlugin>(`/api/v1/admin/plugins/${pluginId}/`)
  return response.data
}

/** Delete an archived, never-bought plugin for good, with all its stored files. */
export async function purgeAdminPlugin(pluginId: string): Promise<void> {
  await apiClient.post(`/api/v1/admin/plugins/${pluginId}/purge/`, {})
}

export async function listAdminPluginCategories(
  params: PluginCategoryListParams = {},
): Promise<PaginatedPluginCategories> {
  const response = await apiClient.get<PaginatedPluginCategories>(
    '/api/v1/admin/plugin-categories/',
    { params },
  )
  return response.data
}

export async function listAllAdminPluginCategories(): Promise<PluginCategory[]> {
  const categories: PluginCategory[] = []
  let page = 1

  while (true) {
    const response = await listAdminPluginCategories({ page, page_size: 100 })
    categories.push(...response.results)
    if (!response.next || response.results.length === 0) {
      return categories
    }
    page += 1
  }
}

export async function getAdminPluginCategory(categoryId: string): Promise<PluginCategory> {
  const response = await apiClient.get<PluginCategory>(
    `/api/v1/admin/plugin-categories/${categoryId}/`,
  )
  return response.data
}

export async function createAdminPluginCategory(
  payload: PluginCategoryCreatePayload,
): Promise<PluginCategory> {
  const response = await apiClient.post<PluginCategory>(
    '/api/v1/admin/plugin-categories/',
    payload,
  )
  return response.data
}

export async function updateAdminPluginCategory(
  categoryId: string,
  payload: PluginCategoryUpdatePayload,
): Promise<PluginCategory> {
  const response = await apiClient.patch<PluginCategory>(
    `/api/v1/admin/plugin-categories/${categoryId}/`,
    payload,
  )
  return response.data
}

export async function deactivateAdminPluginCategory(
  categoryId: string,
): Promise<PluginCategory> {
  const response = await apiClient.delete<PluginCategory>(
    `/api/v1/admin/plugin-categories/${categoryId}/`,
  )
  return response.data
}

export async function uploadPluginImage(
  pluginId: string,
  payload: PluginImageUploadPayload,
): Promise<PluginImage> {
  const formData = new FormData()
  formData.append('image', payload.image)
  formData.append('display_order', String(payload.display_order ?? 0))
  formData.append('is_primary', String(payload.is_primary ?? false))
  const response = await apiClient.post<PluginImage>(
    `/api/v1/admin/plugins/${pluginId}/images/`,
    formData,
  )
  return response.data
}

export async function deletePluginImage(pluginId: string, imageId: string): Promise<void> {
  await apiClient.delete(`/api/v1/admin/plugins/${pluginId}/images/${imageId}/`)
}

export async function uploadPluginFile(
  pluginId: string,
  payload: PluginFileUploadPayload,
): Promise<PluginFile> {
  const formData = new FormData()
  formData.append('file', payload.file)
  formData.append('version', payload.version ?? '1.0')
  formData.append('is_primary', String(payload.is_primary ?? false))
  const response = await apiClient.post<PluginFile>(
    `/api/v1/admin/plugins/${pluginId}/files/`,
    formData,
  )
  return response.data
}

export async function deletePluginFile(pluginId: string, fileId: string): Promise<void> {
  await apiClient.delete(`/api/v1/admin/plugins/${pluginId}/files/${fileId}/`)
}
