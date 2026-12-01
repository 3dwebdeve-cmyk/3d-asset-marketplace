import { apiClient } from './client'
import type {
  PaginatedSales,
  SaleCreateRequest,
  SaleDetail,
  SaleJoinResult,
  SalePreview,
  SaleSummary,
  SaleUpdateRequest,
} from '../types/sales'

const BASE = '/api/v1/admin/products/sales'

export async function listSales(page = 1): Promise<PaginatedSales> {
  const response = await apiClient.get<PaginatedSales>(`${BASE}/`, { params: { page } })
  return response.data
}

export async function getSale(id: string): Promise<SaleDetail> {
  const response = await apiClient.get<SaleDetail>(`${BASE}/${id}/`)
  return response.data
}

/** The sale prices the selection would get. Changes nothing. */
export async function previewSale(body: { product_ids: string[]; percent: number }): Promise<SalePreview> {
  const response = await apiClient.post<SalePreview>(`${BASE}/preview/`, body)
  return response.data
}

/** Create the sale. 409: the prices or sales changed since the preview. */
export async function createSale(body: SaleCreateRequest): Promise<SaleJoinResult> {
  const response = await apiClient.post<SaleJoinResult>(`${BASE}/`, body)
  return response.data
}

export async function updateSale(id: string, body: SaleUpdateRequest): Promise<SaleSummary> {
  const response = await apiClient.patch<SaleSummary>(`${BASE}/${id}/`, body)
  return response.data
}

export async function addSaleModels(id: string, productIds: string[]): Promise<SaleJoinResult> {
  const response = await apiClient.post<SaleJoinResult>(`${BASE}/${id}/models/add/`, {
    product_ids: productIds,
  })
  return response.data
}

export async function removeSaleModels(
  id: string,
  productIds: string[],
): Promise<{ sale: SaleSummary; removed: string[] }> {
  const response = await apiClient.post<{ sale: SaleSummary; removed: string[] }>(
    `${BASE}/${id}/models/remove/`,
    { product_ids: productIds },
  )
  return response.data
}

export async function endSale(id: string): Promise<SaleSummary> {
  const response = await apiClient.post<SaleSummary>(`${BASE}/${id}/end/`)
  return response.data
}

export async function cancelSale(id: string): Promise<SaleSummary> {
  const response = await apiClient.post<SaleSummary>(`${BASE}/${id}/cancel/`)
  return response.data
}
