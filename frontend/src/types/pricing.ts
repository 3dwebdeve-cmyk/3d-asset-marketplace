/** Pricing page API (docs/PRICING_PIPELINE.md; per package: docs/PACKAGES_PIPELINE.md).
 * Money is a string with two decimals. */

import type { PackageKind, PricedKind } from '../lib/packages'
import type { ModelSale } from './sales'

export type PricingTab = 'waiting' | 'live'

/** The two sections of the page: models with variations, and single-zip models (Whole File is
 * their only zip, priced by hours x one multiplier). */
export type PricingKind = 'variations' | 'single_zip'

export const MAX_MODELS_PER_ACTION = 200

/** One package of a model with what a buyer pays for it now (price null: not sold yet). */
export interface PricingPackage {
  kind: PackageKind
  label: string
  price: string | null
  sale_price: string | null
  sale_ends_at: string | null
  buyer_pays: string | null
}

export interface PricingRow {
  id: string
  name: string
  sku: string | null
  slug: string
  thumbnail: string
  status: 'awaiting_price' | 'published'
  pending_update: boolean
  category: { id: string; name: string; parent_id: string | null }
  polygon_count: number | null
  /** Hours spent on the model (from the uploader, editable here). */
  hours_spent: string | null
  price: string
  currency: string
  discount_price: string | null
  discount_ends_at: string | null
  discount_active: boolean
  /** The cheapest priced package's price: what the store shows as "From". */
  buyer_pays: string
  packages: PricingPackage[]
  /** Its only zip is the Whole File zip: priced in the Single zip section. */
  single_zip: boolean
  /** The scheduled or running sale the model is in, else null. */
  sale: ModelSale | null
  import_batch_id: string
  created_at: string
}

export interface PaginatedPricingRows {
  count: number
  next: string | null
  previous: string | null
  results: PricingRow[]
}

export interface PricingListParams {
  tab: PricingTab
  category_id?: string
  subcategory_id?: string
  search?: string
  import_batch_id?: string
  ordering?: string
  /** One section: models with variations, or single-zip models. */
  kind?: PricingKind
  page?: number
  page_size?: number
}

/** The selection, the rate per hour and the percent of the base price for every variation. A
 * single zip (kind 'single_zip') sends the rate only: its price is the base price. */
export interface PricingInputBody {
  product_ids: string[]
  rate: string
  kind?: PricingKind
  percents?: Record<PricedKind, string>
  /** All variations: percent off the packages' total, saved on each model (Variations only). */
  bundle_discount_percent?: string
}

export interface PricingCalcPackage {
  kind: PackageKind
  label: string
  old_price: string | null
  price: string
}

export interface PricingCalcRow {
  id: string
  name: string
  sku: string | null
  hours_spent: string | null
  /** Why the model cannot be priced ('' when it can). */
  error: string
  /** Only the packages the model has. */
  packages: PricingCalcPackage[]
}

export interface PricingCalculation {
  rows: PricingCalcRow[]
  summary: { models: number; priced: number; errors: number; currency: string }
  preview_token: string
}

export interface PricingPublishRequest extends PricingInputBody {
  preview_token: string
  confirm_count: number
}

export interface PricingPublishResult {
  batch_id: string
  models: number
  published: number
  failed: number
  results: { id: string; name: string; sku: string | null; published: boolean; reason: string }[]
}

/** Prices typed by hand for one live model, in whole dollars. `expected` is the price the admin
 * saw for each package sent (409 when it no longer matches). */
export interface LivePriceEditRequest {
  product_id: string
  prices: Partial<Record<PackageKind, string>>
  expected: Partial<Record<PackageKind, string | null>>
}

export interface LivePriceEditResult {
  id: string
  batch_id: string
  changed: { kind: PackageKind; label: string; old_price: string | null; price: string }[]
}
