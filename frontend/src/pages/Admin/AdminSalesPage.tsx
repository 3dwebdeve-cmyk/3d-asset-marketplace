import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { listSales } from '../../api/salesApi'
import { AdminIcon } from '../../components/admin/AdminIcon'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { formatIst } from '../../lib/saleTime'
import type { SaleSkipped } from '../../types/sales'
import { SaleCreatePanel } from './SaleCreatePanel'
import { SaleDetailPanel } from './SaleDetailPanel'
import { SaleStatusBadge } from './SaleStatusBadge'
import '../../styles/admin-pricing.css'
import '../../styles/admin-sales.css'

/** Sales (/console/sales): every sale campaign, one sale's details (?sale=<id>), and New sale
 * (?new=1). docs/SALES_PIPELINE.md. */
export function AdminSalesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const saleId = searchParams.get('sale')
  const creating = !saleId && searchParams.get('new') === '1'
  const [page, setPage] = useState(1)
  // The models a new sale left out, shown once on its details.
  const [skippedOnCreate, setSkippedOnCreate] = useState<SaleSkipped[]>([])

  const salesQuery = useQuery({
    queryKey: ['admin', 'sales', 'list', page],
    queryFn: () => listSales(page),
  })
  const sales = salesQuery.data?.results ?? []

  const show = (next: Record<string, string>) => setSearchParams(new URLSearchParams(next))

  return (
    <main className="dashboard-page admin-pricing-page admin-sales-page">
      <section className="dashboard-card dashboard-card--wide" aria-labelledby="admin-sales-title">
        <header className="products-heading">
          <span className="products-heading__icon"><AdminIcon name="percent" size={32} /></span>
          <div>
            <h1 id="admin-sales-title">Sales</h1>
            <p className="home-page__subtitle">
              Put live models on sale: a name, a percent off and the dates. Sale prices round to
              whole dollars and switch on and off by themselves.
            </p>
          </div>
        </header>

        {saleId ? (
          <SaleDetailPanel
            key={saleId}
            saleId={saleId}
            skippedOnCreate={skippedOnCreate}
            onClose={() => { setSkippedOnCreate([]); show({}) }}
          />
        ) : creating ? (
          <>
            <div className="admin-sales__actions">
              <Button type="button" variant="secondary" onClick={() => show({})}>Back to sales</Button>
            </div>
            <SaleCreatePanel
              onCreated={(result) => {
                setSkippedOnCreate(result.skipped)
                show({ sale: result.sale.id })
              }}
            />
          </>
        ) : (
          <>
            <div className="admin-sales__actions">
              <Button type="button" onClick={() => show({ new: '1' })}>New sale</Button>
            </div>
            <div className="admin-table-wrap">
              {salesQuery.isLoading ? <Spinner label="Loading sales..." /> : salesQuery.isError ? (
                <ErrorState
                  title="Could not load the sales"
                  description="Try again."
                  action={<Button variant="secondary" onClick={() => salesQuery.refetch()}>Retry</Button>}
                />
              ) : sales.length === 0 ? (
                <p className="home-page__subtitle">No sales yet. Use New sale to make the first one.</p>
              ) : (
                <table className="admin-table admin-pricing__table" aria-label="Sales">
                  <thead>
                    <tr>
                      <th scope="col">Sale</th>
                      <th scope="col">Discount</th>
                      <th scope="col">Dates (IST)</th>
                      <th scope="col">Models</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sales.map((sale) => (
                      <tr key={sale.id}>
                        <td>
                          <button type="button" className="admin-sales__link" onClick={() => show({ sale: sale.id })}>
                            {sale.name}
                          </button>
                        </td>
                        <td>{sale.percent}% off</td>
                        <td>
                          {formatIst(sale.starts_at)} → {formatIst(sale.ended_early_at ?? sale.ends_at)}
                        </td>
                        <td>{sale.models}</td>
                        <td><SaleStatusBadge status={sale.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {salesQuery.data && (salesQuery.data.next || salesQuery.data.previous) ? (
              <nav className="plugins-pagination" aria-label="Sales pagination">
                <span>{salesQuery.data.count} sales</span>
                <div>
                  <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>&lsaquo;</button>
                  <span className="plugins-pagination__current" aria-current="page">{page}</span>
                  <button type="button" aria-label="Next page" disabled={!salesQuery.data.next} onClick={() => setPage(page + 1)}>&rsaquo;</button>
                </div>
              </nav>
            ) : null}
          </>
        )}
      </section>
    </main>
  )
}
