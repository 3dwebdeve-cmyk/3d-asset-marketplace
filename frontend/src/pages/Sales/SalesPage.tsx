import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'

import { listRunningSales, listSaleModels, type RunningSale } from '../../api/publicSalesApi'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { CardGridSkeleton } from '../../components/ui/Skeleton'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { SALES_SEO } from '../../lib/seoPages'
import { ProductCard } from '../Products/ProductCard'
import '../../styles/plugins-browse.css'
import '../../styles/products-browse.css'
import '../../styles/sales-page.css'

const PAGE_SIZE = 24

function endsText(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** One running sale: its name, discount, end, and its models as product cards. */
function SaleSection({ sale }: { sale: RunningSale }) {
  const modelsQuery = useInfiniteQuery({
    queryKey: ['public', 'sales', sale.id, 'models'],
    queryFn: ({ pageParam }) => listSaleModels(sale.id, pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.next ? pages.length + 1 : undefined),
  })
  const products = modelsQuery.data?.pages.flatMap((page) => page.results) ?? []
  const headingId = `sale-${sale.id}`

  return (
    <section className="sales-page__sale" aria-labelledby={headingId}>
      <header className="sales-page__sale-head">
        <h2 id={headingId}>{sale.name}</h2>
        <p>
          <strong className="sales-page__percent">{sale.percent}% off</strong>
          <span className="sales-page__ends">Ends {endsText(sale.ends_at)}</span>
        </p>
      </header>
      {modelsQuery.isLoading ? <CardGridSkeleton label="Loading models..." /> : modelsQuery.isError ? (
        <ErrorState
          title="Could not load the models"
          error={modelsQuery.error}
          onRetry={() => void modelsQuery.refetch()}
        />
      ) : (
        <>
          <div className="plugins-grid">
            {products.map((product) => <ProductCard key={product.id} product={product} />)}
          </div>
          {modelsQuery.hasNextPage ? (
            <div className="sales-page__more">
              <Button
                variant="secondary"
                isLoading={modelsQuery.isFetchingNextPage}
                onClick={() => modelsQuery.fetchNextPage()}
              >
                Show more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

/** /sales: every running sale with its models (the sale banner's "See models on sale"). */
export function SalesPage() {
  const salesQuery = useQuery({
    queryKey: ['public', 'sales', 'running'],
    queryFn: listRunningSales,
    staleTime: 60_000,
  })
  const sales = salesQuery.data ?? []
  useDocumentSeo({
    title: SALES_SEO.title,
    description: SALES_SEO.description,
    canonicalPath: '/sales',
    // With no sale running the page is empty: out of search, as the Worker sends it (worker/salesPage.ts).
    robots: salesQuery.data?.length === 0 ? 'noindex, follow' : undefined,
  })

  return (
    <main className="sales-page">
      <header className="sales-page__head">
        <h1>Models on sale</h1>
        <p>Sale prices are shown on each model and charged at checkout while the sale runs.</p>
      </header>
      {salesQuery.isLoading ? <CardGridSkeleton label="Loading sales..." count={3} /> : salesQuery.isError ? (
        <ErrorState
          title="Could not load the sales"
          error={salesQuery.error}
          onRetry={() => void salesQuery.refetch()}
        />
      ) : sales.length === 0 ? (
        <div className="sales-page__empty">
          <p>No sales right now.</p>
          <Link to="/3d-models">Browse all models</Link>
        </div>
      ) : (
        sales.map((sale) => <SaleSection key={sale.id} sale={sale} />)
      )}
    </main>
  )
}
