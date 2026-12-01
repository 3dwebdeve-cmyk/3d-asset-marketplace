/** Sale campaigns (docs/SALES_PIPELINE.md). Money is a string with two decimals; times are ISO
 * strings in UTC. */

import type { PackageKind } from '../lib/packages'

export type SaleStatus = 'scheduled' | 'running' | 'ended' | 'cancelled'

export const MAX_SALE_PERCENT = 90
/** Above this percent the admin types the percent again to confirm. */
export const CONFIRM_ABOVE_PERCENT = 50

export interface SaleSummary {
  id: string
  name: string
  percent: number
  starts_at: string
  ends_at: string
  ended_early_at: string | null
  cancelled_at: string | null
  status: SaleStatus
  /** Models in the sale now (removed ones are not counted). */
  models: number
  created_at: string
}

export interface PaginatedSales {
  count: number
  next: string | null
  previous: string | null
  results: SaleSummary[]
}

export interface SalePackagePrice {
  kind: PackageKind
  label: string
  price: string | null
  /** null: this package gets no discount (it rounds back to its price). */
  sale_price: string | null
}

export interface SaleDetailModel {
  id: string
  name: string
  sku: string | null
  category: string
  packages: SalePackagePrice[]
  added_at: string
}

export interface SaleDetail extends SaleSummary {
  items: SaleDetailModel[]
}

export interface SalePreviewRow {
  id: string
  name: string
  sku: string | null
  /** Why the model cannot join ('' when it can). */
  error: string
  packages: SalePackagePrice[]
}

export interface SalePreview {
  rows: SalePreviewRow[]
  summary: { models: number; ok: number; errors: number; percent: number; currency: string }
  preview_token: string
}

export interface SaleCreateRequest {
  name: string
  percent: number
  starts_at: string
  ends_at: string
  product_ids: string[]
  preview_token: string
  confirm_percent?: string
}

export interface SaleSkipped {
  id: string
  name: string
  sku: string | null
  reason: string
}

export interface SaleJoinResult {
  sale: SaleSummary
  added: string[]
  skipped: SaleSkipped[]
}

export interface SaleUpdateRequest {
  name?: string
  percent?: number
  confirm_percent?: string
  starts_at?: string
  ends_at?: string
}

/** The sale a model is in, on the Pricing list (scheduled or running only). */
export interface ModelSale {
  id: string
  name: string
  percent: number
  status: 'scheduled' | 'running'
}
