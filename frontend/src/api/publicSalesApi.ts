import { apiClient } from './client'
import type { PaginatedPublicProducts } from '../types/product'

/** A running sale with the number of its models on the store. */
export interface RunningSale {
  id: string
  name: string
  percent: number
  ends_at: string
  models: number
}

/** The running sales, soonest end first (the banner and the /sales page). */
export async function listRunningSales(): Promise<RunningSale[]> {
  const response = await apiClient.get<{ results: RunningSale[] }>('/api/v1/sales/')
  return response.data.results
}

/** A running sale's models as product cards. */
export async function listSaleModels(
  saleId: string,
  page = 1,
  pageSize = 24,
): Promise<PaginatedPublicProducts> {
  const response = await apiClient.get<PaginatedPublicProducts>(`/api/v1/sales/${saleId}/models/`, {
    params: { page, page_size: pageSize },
  })
  return response.data
}
