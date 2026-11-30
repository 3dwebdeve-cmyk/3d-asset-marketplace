export interface AdminAnalyticsFilters {
  start_date: string
  end_date: string
}

export interface AdminAnalyticsSummary {
  order_count: number
  paid_order_count: number
  pending_order_count: number
  refunded_order_count: number
  cancelled_order_count: number
  revenue: string
  average_order_value: string
}

export interface AdminAnalyticsPeriod {
  period: string
  order_count: number
  revenue: string
}

export interface AdminAnalyticsTopItem {
  product_id: string
  product_type: 'product' | 'plugin' | string
  title: string
  slug: string
  quantity_sold: number
  order_count: number
  revenue: string
}

export interface AdminAnalyticsGatewayBreakdown {
  gateway: string
  payment_count: number
  revenue: string
}

/** One step of the cookie-free shop funnel, totalled over the date range. */
export interface AdminAnalyticsFunnelStep {
  event: 'product_view' | 'add_to_cart' | 'checkout_start' | 'purchase' | string
  label: string
  count: number
  /** Share of the step before that reached this step, as "12.5"; null for the first step. */
  percent_of_previous: string | null
}

export interface AdminAnalytics {
  filters: AdminAnalyticsFilters
  currency: string
  summary: AdminAnalyticsSummary
  revenue_by_period: AdminAnalyticsPeriod[]
  top_products: AdminAnalyticsTopItem[]
  top_plugins: AdminAnalyticsTopItem[]
  gateway_breakdown: AdminAnalyticsGatewayBreakdown[]
  /** Missing from an older backend. */
  funnel?: AdminAnalyticsFunnelStep[]
}

export interface AdminAnalyticsParams {
  start_date?: string
  end_date?: string
}
