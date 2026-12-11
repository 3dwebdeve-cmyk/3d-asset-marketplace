import type { LineKind } from '../lib/packages'
import type { OrderItemDownloadFile } from './download'

export type OrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded'

export type OrderPaymentStatus = 'pending' | 'paid' | 'cancelled' | 'refunded'

export type OrderItemProductType = 'product' | 'plugin' | 'custom_project'

export type OrderOrdering =
  | 'created_at'
  | '-created_at'
  | 'updated_at'
  | '-updated_at'
  | 'total_amount'
  | '-total_amount'
  | 'invoice_number'
  | '-invoice_number'
  | 'order_status'
  | '-order_status'
  | 'payment_status'
  | '-payment_status'

// Order and payment states share one vocabulary, so one map serves both.
const ORDER_STATE_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
}

export const ORDER_STATUS_LABELS = ORDER_STATE_LABELS

export const ORDER_PAYMENT_STATUS_LABELS: Record<OrderPaymentStatus, string> = ORDER_STATE_LABELS

export interface OrderCustomerBrief {
  id: string
  email: string
  full_name: string
}

export interface AdminOrderListItem {
  id: string
  invoice_number: string
  total_amount: string
  currency: string
  order_status: OrderStatus
  payment_status: OrderPaymentStatus
  customer: OrderCustomerBrief
  item_count: number
  created_at: string
  updated_at: string
}

export interface AdminOrderItem {
  id: string
  product_type: OrderItemProductType
  product_id: string
  /** The package bought ('bundle' for All variations); '' for a plugin, a custom project, or a line from before packages. */
  package_kind: LineKind | ''
  /** "All packages" for a model line from before packages; '' when not a model. */
  package_label: string
  title: string | null
  slug: string | null
  quantity: number
  purchase_price: string
  line_total: string
  /** Set once the buyer has downloaded a license certificate for this line. */
  license_code: string | null
  created_at: string
  updated_at: string
}

export interface AdminOrder {
  id: string
  invoice_number: string
  total_amount: string
  currency: string
  order_status: OrderStatus
  payment_status: OrderPaymentStatus
  customer: OrderCustomerBrief
  items: AdminOrderItem[]
  items_total: string
  created_at: string
  updated_at: string
}

export interface PaginatedAdminOrders {
  count: number
  next: string | null
  previous: string | null
  results: AdminOrderListItem[]
}

export interface AdminOrderListParams {
  search?: string
  order_status?: OrderStatus
  payment_status?: OrderPaymentStatus
  customer_id?: string
  ordering?: OrderOrdering
  page?: number
  page_size?: number
}

export interface AdminOrderItemCreatePayload {
  product_type: OrderItemProductType
  product_id: string
  /** Required for a model ('bundle' for All variations). */
  package_kind?: LineKind
  quantity: number
}

export interface AdminOrderCreatePayload {
  customer_id: string
  currency?: string
  items: AdminOrderItemCreatePayload[]
}

export interface AdminOrderStatusUpdatePayload {
  order_status?: OrderStatus
  payment_status?: OrderPaymentStatus
}

export interface CustomerOrderListItem {
  id: string
  invoice_number: string
  total_amount: string
  currency: string
  order_status: OrderStatus
  payment_status: OrderPaymentStatus
  item_count: number
  created_at: string
  updated_at: string
}

export interface CustomerOrderItem {
  id: string
  product_type: OrderItemProductType
  product_id: string
  package_kind: LineKind | ''
  package_label: string
  title: string | null
  slug: string | null
  quantity: number
  purchase_price: string
  line_total: string
  license_code: string | null
  /** Paid, and this purchase is inside its download hours. */
  can_download: boolean
  /** When this purchase's download hours end; null for an order that gives no downloads. */
  downloads_expire_at: string | null
  /** Paid, but the download hours ended: buy it again to download again. */
  downloads_expired: boolean
  /** Hours a purchase downloads for, counted from its payment. */
  download_access_hours: number
  files: OrderItemDownloadFile[]
  created_at: string
  updated_at: string
}

/**
 * Only these targets are offered by hand in the admin console. Paid and refunded
 * states come from verified Stripe events, and the API rejects them.
 */
export const ADMIN_MANUAL_STATUS_TARGETS: ReadonlySet<string> = new Set(['cancelled'])

/** Allowed transitions for order and payment states (mirrors OrderService maps). */
const STATE_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['paid', 'cancelled'],
  paid: ['refunded'],
  cancelled: [],
  refunded: [],
}

export const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = STATE_TRANSITIONS

export const ALLOWED_PAYMENT_STATUS_TRANSITIONS: Record<OrderPaymentStatus, OrderPaymentStatus[]> =
  STATE_TRANSITIONS

export interface CustomerOrder extends CustomerOrderListItem {
  items: CustomerOrderItem[]
  items_total: string
}

export interface PaginatedCustomerOrders {
  count: number
  next: string | null
  previous: string | null
  results: CustomerOrderListItem[]
}

export interface CustomerOrderListParams {
  search?: string
  order_status?: OrderStatus
  payment_status?: OrderPaymentStatus
  /** catalog = product/plugin purchases; custom_project = commission payments */
  item_type?: 'catalog' | 'custom_project'
  ordering?: OrderOrdering
  page?: number
  page_size?: number
}
