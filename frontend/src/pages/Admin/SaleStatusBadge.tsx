import type { SaleStatus } from '../../types/sales'

const LABELS: Record<SaleStatus, string> = {
  scheduled: 'Scheduled',
  running: 'Running',
  ended: 'Ended',
  cancelled: 'Cancelled',
}

export function SaleStatusBadge({ status }: { status: SaleStatus }) {
  return <span className={`admin-sales__status admin-sales__status--${status}`}>{LABELS[status]}</span>
}
