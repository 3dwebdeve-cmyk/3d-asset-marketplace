import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'

import { listRunningSales, listSaleModels, type RunningSale } from '../../api/publicSalesApi'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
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
      {modelsQuery.isLoading ? <Spinner label="Loading models..." /> : modelsQuery.isError ? (
        <ErrorState
          title="Could not load the models"
          description="Try again."
          action={<Button variant="secondary" onClick={() => modelsQuery.refetch()}>Retry</Button>}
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
  useDocumentSeo({
    title: 'Models on sale',
    description: '3D models on sale now: sale prices on each model while the sale runs.',
    canonicalPath: '/sales',
  })
  const salesQuery = useQuery({
    queryKey: ['public', 'sales', 'running'],
    queryFn: listRunningSales,
    staleTime: 60_000,
  })
  const sales = salesQuery.data ?? []

  return (
    <main className="sales-page">
      <header className="sales-page__head">
        <h1>Models on sale</h1>
        <p>Sale prices are shown on each model and charged at checkout while the sale runs.</p>
      </header>
      {salesQuery.isLoading ? <Spinner label="Loading sales..." /> : salesQuery.isError ? (
        <ErrorState
          title="Could not load the sales"
          description="Try again."
          action={<Button variant="secondary" onClick={() => salesQuery.refetch()}>Retry</Button>}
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
