import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import {
  downloadAdminOrderInvoice,
  getAdminOrder,
  updateAdminOrderStatus,
} from '../../api/ordersApi'
import { AdminIcon, type AdminIconName } from '../../components/admin/AdminIcon'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { getApiErrorMessage, isHttpNotFound } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import {
  ADMIN_MANUAL_STATUS_TARGETS,
  ALLOWED_ORDER_STATUS_TRANSITIONS,
  ALLOWED_PAYMENT_STATUS_TRANSITIONS,
  ORDER_PAYMENT_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  type AdminOrderStatusUpdatePayload,
  type OrderPaymentStatus,
  type OrderStatus,
} from '../../types/order'
import { formatMoneyPlain, formatLocaleDateTime } from '../../lib/format'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import '../../styles/admin-order-detail.css'

function statusActionLabel(
  field: 'order_status' | 'payment_status',
  next: OrderStatus | OrderPaymentStatus,
): string {
  const labels = field === 'order_status' ? ORDER_STATUS_LABELS : ORDER_PAYMENT_STATUS_LABELS
  const prefix = field === 'order_status' ? 'Order' : 'Payment'
  return `Set ${prefix.toLowerCase()} → ${labels[next]}`
}

export function AdminOrderDetailPage() {
  const { orderId = '' } = useParams()
  const queryClient = useQueryClient()
  const [invoiceError, setInvoiceError] = useState<string | null>(null)
  const [isDownloadingInvoice, setIsDownloadingInvoice] = useState(false)

  const orderQuery = useQuery({
    queryKey: ['admin', 'orders', orderId],
    queryFn: () => getAdminOrder(orderId),
    enabled: Boolean(orderId),
  })

  const statusMutation = useMutation({
    mutationFn: (payload: AdminOrderStatusUpdatePayload) =>
      updateAdminOrderStatus(orderId, payload),
    onSuccess: async (order) => {
      queryClient.setQueryData(['admin', 'orders', orderId], order)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] })
      toast.success('Order status updated.')
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not update order status.'))
    },
  })

  const onDownloadInvoice = async () => {
    if (!orderQuery.data) return
    setInvoiceError(null)
    setIsDownloadingInvoice(true)
    try {
      await downloadAdminOrderInvoice(orderQuery.data.id, orderQuery.data.invoice_number)
    } catch (error) {
      setInvoiceError(
        getApiErrorMessage(error, 'Could not download the invoice. Please try again.'),
      )
    } finally {
      setIsDownloadingInvoice(false)
    }
  }

  if (orderQuery.isLoading) {
    return (
      <main className="dashboard-page">
        <Spinner fullPage label="Loading order..." />
      </main>
    )
  }

  if (!orderId || isHttpNotFound(orderQuery.error)) {
    return <NotFoundPage />
  }

  if (orderQuery.isError || !orderQuery.data) {
    return (
      <main className="dashboard-page">
        <ErrorState
          title="Could not load order"
          description="This order could not be loaded or does not exist."
          action={
            <div className="dashboard-card__actions">
              <Button variant="secondary" onClick={() => orderQuery.refetch()}>
                Retry
              </Button>
              <Link className="home-page__cta home-page__cta--secondary" to="/console/orders">
                Back to orders
              </Link>
            </div>
          }
        />
      </main>
    )
  }

  const order = orderQuery.data
  const orderTransitions = ALLOWED_ORDER_STATUS_TRANSITIONS[order.order_status].filter(
    (next) => ADMIN_MANUAL_STATUS_TARGETS.has(next),
  )
  const paymentTransitions = ALLOWED_PAYMENT_STATUS_TRANSITIONS[order.payment_status].filter(
    (next) => ADMIN_MANUAL_STATUS_TARGETS.has(next),
  )
  const canDownloadInvoice =
    order.order_status === 'paid' && order.payment_status === 'paid'
  const isUpdating = statusMutation.isPending

  const orderStatus = ORDER_STATUS_LABELS[order.order_status]
  const paymentStatus = ORDER_PAYMENT_STATUS_LABELS[order.payment_status]
  const totalAmount = formatMoneyPlain(order.total_amount, order.currency)
  const summary: { label: string; value: string | number; icon: AdminIconName; tone?: string }[] = [
    { label: 'Total items', value: order.items.reduce((total, item) => total + item.quantity, 0), icon: 'box' },
    { label: 'Order status', value: orderStatus, icon: order.order_status === 'paid' ? 'check' : 'clock', tone: order.order_status === 'paid' ? 'green' : undefined },
    { label: 'Payment status', value: paymentStatus, icon: order.payment_status === 'paid' ? 'check' : 'card', tone: order.payment_status === 'paid' ? 'green' : undefined },
    { label: 'Total amount', value: totalAmount, icon: 'tag', tone: 'amber' },
  ]

  return (
    <main className="admin-order-detail">
      <header className="admin-order-detail__header">
        <Link className="admin-order-detail__back" to="/console/orders">
          <AdminIcon name="arrow-left" size={16} />
          Back to orders
        </Link>
        <h1 id="order-detail-title">
          <span className="admin-order-detail__icon"><AdminIcon name="document" size={32} /></span>
          {order.invoice_number}
        </h1>
      </header>

      <dl className="admin-order-detail__summary">
        {summary.map(({ label, value, icon, tone }) => (
          <div key={label} className={`admin-order-detail__stat${tone ? ` admin-order-detail__stat--${tone}` : ''}`}>
            <span className="admin-order-detail__icon"><AdminIcon name={icon} size={28} /></span>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <div className={canDownloadInvoice ? 'admin-order-detail__overview admin-order-detail__overview--invoice' : 'admin-order-detail__overview'}>
        <section className="admin-order-detail__panel" aria-labelledby="order-details-heading">
          <h2 id="order-details-heading" className="admin-order-detail__panel-heading">
            <span className="admin-order-detail__icon"><AdminIcon name="info" /></span>
            Order details
          </h2>
          <ul className="admin-order-detail__facts">
            <li><span className="admin-order-detail__icon"><AdminIcon name="user" size={18} /></span><span>Customer: {order.customer.full_name} ({order.customer.email})</span></li>
            <li>
              <span className="admin-order-detail__icon"><AdminIcon name="card" size={18} /></span>
              <span>Order: {orderStatus} ? Payment: {paymentStatus} ? Total: {totalAmount} ? Items total: {formatMoneyPlain(order.items_total, order.currency)}</span>
            </li>
            <li>
              <span className="admin-order-detail__icon"><AdminIcon name="calendar" size={18} /></span>
              <span>Created {formatLocaleDateTime(order.created_at)} ? Updated {formatLocaleDateTime(order.updated_at)}</span>
            </li>
          </ul>
        </section>
        {canDownloadInvoice && (
          <section className="admin-order-detail__panel admin-order-detail__invoice" aria-labelledby="order-invoice-heading">
            <span className="admin-order-detail__icon"><AdminIcon name="document" size={34} /></span>
            <h2 id="order-invoice-heading">Invoice</h2>
            <p>Download a PDF copy of this invoice.</p>
            <Button disabled={isDownloadingInvoice} onClick={() => void onDownloadInvoice()}>
              <AdminIcon name="download" size={18} />
              {isDownloadingInvoice ? 'Downloading?' : 'Download invoice'}
            </Button>
            {invoiceError && <Alert variant="error" message={invoiceError} />}
          </section>
        )}
      </div>

      {orderTransitions.length > 0 || paymentTransitions.length > 0 ? (
        <section
          className="admin-order-detail__panel admin-order-detail__transitions"
          aria-labelledby="order-status-actions-title"
        >
          <h2 id="order-status-actions-title">Status transitions</h2>
          <p className="home-page__subtitle">
            Only transitions allowed by the order service are shown.
          </p>
          <div className="dashboard-card__actions">
            {orderTransitions.map((next) => (
              <Button
                key={`order-${next}`}
                variant="secondary"
                disabled={isUpdating}
                onClick={() => statusMutation.mutate({ order_status: next })}
              >
                {statusActionLabel('order_status', next)}
              </Button>
            ))}
            {paymentTransitions.map((next) => (
              <Button
                key={`payment-${next}`}
                variant="secondary"
                disabled={isUpdating}
                onClick={() => statusMutation.mutate({ payment_status: next })}
              >
                {statusActionLabel('payment_status', next)}
              </Button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="admin-order-detail__panel" aria-labelledby="order-items-title">
        <h2 id="order-items-title" className="admin-order-detail__panel-heading">
          <span className="admin-order-detail__icon"><AdminIcon name="layers" /></span>
          Line items
        </h2>
        <div className="admin-order-detail__items">
          <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Order line items">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Title</th>
                  <th>Package</th>
                  <th>Slug</th>
                  <th>Catalog ID</th>
                  <th>Qty</th>
                  <th>Unit price</th>
                  <th>Line total</th>
                  <th>License</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.product_type}</td>
                    <td>{item.title ?? '—'}</td>
                    <td>{item.package_label || '—'}</td>
                    <td>{item.slug ? <span className="admin-order-detail__slug">{item.slug}</span> : '—'}</td>
                    <td>{item.product_id}</td>
                    <td>{item.quantity}</td>
                    <td>{formatMoneyPlain(item.purchase_price, order.currency)}</td>
                    <td>{formatMoneyPlain(item.line_total, order.currency)}</td>
                    <td>{item.license_code ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {order.items.length === 0 ? (
            <p className="home-page__subtitle">This order has no line items.</p>
          ) : null}
        </div>
      </section>
    </main>
  )
}
