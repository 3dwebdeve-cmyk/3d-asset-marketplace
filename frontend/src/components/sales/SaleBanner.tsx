import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { listRunningSales, type RunningSale } from '../../api/publicSalesApi'
import '../../styles/sale-banner.css'

const DISMISSED_KEY = 'assethive.saleBanner.dismissed'

/** The sales a visitor closed the banner for. A new sale brings the banner back. */
function readDismissed(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(DISMISSED_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function writeDismissed(ids: string[]) {
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids))
  } catch {
    // Private mode or storage full: the banner just shows again next time.
  }
}

function endsText(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function message(sales: RunningSale[]): string {
  if (sales.length === 1) {
    const [sale] = sales
    return `${sale.name}: ${sale.percent}% off until ${endsText(sale.ends_at)}`
  }
  const best = Math.max(...sales.map((sale) => sale.percent))
  return `${sales.length} sales on now: up to ${best}% off`
}

/** A strip under the navigation while a sale runs, for every visitor. "See models on sale" goes
 * to /sales; the close button hides it until a new sale starts. */
export function SaleBanner() {
  const location = useLocation()
  const [dismissed, setDismissed] = useState<string[]>(readDismissed)
  const salesQuery = useQuery({
    queryKey: ['public', 'sales', 'running'],
    queryFn: listRunningSales,
    staleTime: 60_000,
  })

  const sales = salesQuery.data ?? []
  const open = sales.filter((sale) => !dismissed.includes(sale.id))
  if (open.length === 0 || location.pathname === '/sales') return null

  const close = () => {
    // Keep only the running sales: an old sale's id is never needed again.
    const next = sales.map((sale) => sale.id)
    writeDismissed(next)
    setDismissed(next)
  }

  return (
    <aside className="sale-banner" aria-label="Sale">
      <p className="sale-banner__text">
        <span className="sale-banner__tag">Sale</span> {message(open)}
      </p>
      <Link to="/sales" className="sale-banner__link">
        See models on sale
      </Link>
      <button type="button" className="sale-banner__close" aria-label="Close the sale banner" onClick={close}>
        ×
      </button>
    </aside>
  )
}
