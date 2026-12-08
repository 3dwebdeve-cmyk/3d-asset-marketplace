import type { PackageKind } from '../lib/packages'
import { apiClient } from './client'
import type {
  AdminProduct,
  AdminProductBulkDeleteResult,
  AdminProductCreatePayload,
  AdminProductListParams,
  AdminProductRejectPayload,
  AdminProductUpdatePayload,
  PaginatedAdminProducts,
  PaginatedPublicProducts,
  ProductFile,
  ProductFileCheck,
  ProductFileUploadPayload,
  ProductImage,
  ProductImageUploadPayload,
  PublicProductDetail,
  PublicProductListParams,
  UploaderImport,
} from '../types/product'

export async function listPublicProducts(
  params: PublicProductListParams = {},
): Promise<PaginatedPublicProducts> {
  const response = await apiClient.get<PaginatedPublicProducts>('/api/v1/products/', {
    params,
  })
  return response.data
}

export async function getPublicProduct(slug: string): Promise<PublicProductDetail> {
  const response = await apiClient.get<PublicProductDetail>(`/api/v1/products/${slug}/`)
  return response.data
}

export async function listAdminProducts(
  params: AdminProductListParams = {},
): Promise<PaginatedAdminProducts> {
  const response = await apiClient.get<PaginatedAdminProducts>('/api/v1/admin/products/', {
    params,
  })
  return response.data
}

/** Every number the console products page shows: summary cards, folder counts and QA tabs. */
export interface AdminProductCounts {
  total: number
  published: number
  draft: number
  archived: number
  /** Products per category id; archived ones on the Archived page, the others elsewhere. */
  by_category: Record<string, number>
  qa: { free: number; paid: number }
}

export async function getAdminProductCounts(archived = false): Promise<AdminProductCounts> {
  const response = await apiClient.get<AdminProductCounts>('/api/v1/admin/products/counts/', {
    params: archived ? { archived: 1 } : undefined,
  })
  return response.data
}

export async function getAdminProduct(productId: string): Promise<AdminProduct> {
  const response = await apiClient.get<AdminProduct>(`/api/v1/admin/products/${productId}/`)
  return response.data
}

export async function createAdminProduct(
  payload: AdminProductCreatePayload,
): Promise<AdminProduct> {
  const response = await apiClient.post<AdminProduct>('/api/v1/admin/products/', payload)
  return response.data
}

export async function updateAdminProduct(
  productId: string,
  payload: AdminProductUpdatePayload,
): Promise<AdminProduct> {
  const response = await apiClient.patch<AdminProduct>(
    `/api/v1/admin/products/${productId}/`,
    payload,
  )
  return response.data
}

export async function archiveAdminProduct(productId: string): Promise<AdminProduct> {
  const response = await apiClient.delete<AdminProduct>(
    `/api/v1/admin/products/${productId}/`,
  )
  return response.data
}

export async function restoreAdminProduct(productId: string): Promise<AdminProduct> {
  const response = await apiClient.post<AdminProduct>(`/api/v1/admin/products/${productId}/restore/`, {})
  return response.data
}

/** Delete an archived model for good: its records and every stored file. Refused for a bought model. */
export async function purgeAdminProduct(productId: string): Promise<void> {
  await apiClient.post(`/api/v1/admin/products/${productId}/purge/`, {})
}

/**
 * QA approve: sends an empty body (the server refuses a price). A free model is published;
 * a paid model moves to Waiting for price; a live update stays published.
 */
export async function approveAdminProduct(productId: string): Promise<AdminProduct> {
  const response = await apiClient.post<AdminProduct>(
    `/api/v1/admin/products/${productId}/approve/`,
    {},
  )
  return response.data
}

/** Move products to Archived, retaining model files and existing buyers' downloads. */
export async function bulkDeleteAdminProducts(
  productIds: string[],
): Promise<AdminProductBulkDeleteResult> {
  const response = await apiClient.post<AdminProductBulkDeleteResult>(
    '/api/v1/admin/products/bulk-delete/',
    { product_ids: productIds },
  )
  return response.data
}

/** Checks that every file the product uses (images, preview, downloads) is in storage. */
export async function getAdminProductFileCheck(productId: string): Promise<ProductFileCheck> {
  const response = await apiClient.get<ProductFileCheck>(`/api/v1/admin/products/${productId}/file-check/`)
  return response.data
}

/** The uploader's latest imports, with every model that did not reach QA and why. */
export async function listUploaderImports(): Promise<UploaderImport[]> {
  const response = await apiClient.get<{ results: UploaderImport[] }>(
    '/api/v1/admin/products/uploader-imports/',
  )
  return response.data.results
}

/** A free model's zip: no account needed, the server redirects to the file. */
/** A free model's zip; ``packageKind`` picks the package (else the first one it has). */
export function freeDownloadUrl(slug: string, packageKind?: PackageKind): string {
  const base = `${apiClient.defaults.baseURL ?? ''}/api/v1/products/${encodeURIComponent(slug)}/free-download/`
  return packageKind ? `${base}?package=${encodeURIComponent(packageKind)}` : base
}

export async function rejectAdminProduct(
  productId: string,
  payload: AdminProductRejectPayload,
): Promise<AdminProduct> {
  const response = await apiClient.post<AdminProduct>(
    `/api/v1/admin/products/${productId}/reject/`,
    payload,
  )
  return response.data
}

export async function requeueAdminProduct(productId: string): Promise<AdminProduct> {
  const response = await apiClient.post<AdminProduct>(
    `/api/v1/admin/products/${productId}/requeue/`,
  )
  return response.data
}

export async function uploadProductImage(
  productId: string,
  payload: ProductImageUploadPayload,
): Promise<ProductImage> {
  const formData = new FormData()
  formData.append('image', payload.image)
  formData.append('display_order', String(payload.display_order ?? 0))
  formData.append('is_primary', String(payload.is_primary ?? false))

  const response = await apiClient.post<ProductImage>(
    `/api/v1/admin/products/${productId}/images/`,
    formData,
  )
  return response.data
}

export async function deleteProductImage(
  productId: string,
  imageId: string,
): Promise<void> {
  await apiClient.delete(`/api/v1/admin/products/${productId}/images/${imageId}/`)
}

export async function uploadProductFile(
  productId: string,
  payload: ProductFileUploadPayload,
): Promise<ProductFile> {
  const formData = new FormData()
  formData.append('file', payload.file)
  formData.append('version', payload.version ?? '1.0')
  formData.append('is_preview', String(payload.is_preview ?? false))
  if (payload.package_kind) {
    formData.append('package_kind', payload.package_kind)
  }

  const response = await apiClient.post<ProductFile>(
    `/api/v1/admin/products/${productId}/files/`,
    formData,
  )
  return response.data
}

export async function deleteProductFile(
  productId: string,
  fileId: string,
): Promise<void> {
  await apiClient.delete(`/api/v1/admin/products/${productId}/files/${fileId}/`)
}
