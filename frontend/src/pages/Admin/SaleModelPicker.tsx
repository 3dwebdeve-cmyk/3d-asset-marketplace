import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { listAdminCategories } from '../../api/categoriesApi'
import { listPricingBatches, listPricingModels } from '../../api/pricingApi'
import { ErrorState } from '../../components/ui/ErrorState'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { Spinner } from '../../components/ui/Spinner'
import { Button } from '../../components/ui/Button'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { MAX_MODELS_PER_ACTION, type PricingRow } from '../../types/pricing'

const PAGE_SIZE = 50

function money(value: string | null): string {
  return value === null ? 'Not set' : `$${value}`
}

/** The live paid models with the Pricing page filters, to tick for a sale. A model already in a
 * scheduled or running sale cannot be ticked; the sale's name shows instead. */
export function SaleModelPicker({
  idPrefix,
  selected,
  onChange,
}: {
  idPrefix: string
  selected: Map<string, PricingRow>
  onChange: (next: Map<string, PricingRow>) => void
}) {
  const [categoryId, setCategoryId] = useState('')
  const [subcategoryId, setSubcategoryId] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const search = useDebouncedValue(searchInput.trim(), 300)
  const [batch, setBatch] = useState('')
  const [ordering, setOrdering] = useState('name')
  const [page, setPage] = useState(1)
  const [limitError, setLimitError] = useState<string | null>(null)

  const params = {
    tab: 'live' as const,
    category_id: categoryId || undefined,
    subcategory_id: subcategoryId || undefined,
    search: search || undefined,
    import_batch_id: batch || undefined,
    ordering,
    page,
    page_size: PAGE_SIZE,
  }
  const modelsQuery = useQuery({
    queryKey: ['admin', 'pricing', 'list', 'sales-picker', params],
    queryFn: () => listPricingModels(params),
  })
  const batchesQuery = useQuery({
    queryKey: ['admin', 'pricing', 'batches', 'live'],
    queryFn: () => listPricingBatches('live'),
  })
  const categoriesQuery = useQuery({
    queryKey: ['admin', 'categories', 'pricing'],
    queryFn: () => listAdminCategories({ is_active: true, page_size: 100 }),
  })
  const categories = categoriesQuery.data?.results ?? []
  const mainCategories = categories.filter((category) => !category.parent)
  const subcategories = categories.filter((category) => category.parent?.id === categoryId)

  const rows = modelsQuery.data?.results ?? []
  const selectable = rows.filter((row) => row.sale === null)
  const allOnPage = selectable.length > 0 && selectable.every((row) => selected.has(row.id))

  const toggle = (row: PricingRow) => {
    setLimitError(null)
    const next = new Map(selected)
    if (next.has(row.id)) {
      next.delete(row.id)
    } else if (next.size >= MAX_MODELS_PER_ACTION) {
      setLimitError(`Select at most ${MAX_MODELS_PER_ACTION} models at a time.`)
      return
    } else {
      next.set(row.id, row)
    }
    onChange(next)
  }

  const togglePage = () => {
    setLimitError(null)
    const next = new Map(selected)
    if (allOnPage) {
      selectable.forEach((row) => next.delete(row.id))
    } else {
      for (const row of selectable) {
        if (next.size >= MAX_MODELS_PER_ACTION) break
        next.set(row.id, row)
      }
    }
    onChange(next)
  }

  const resetPage = () => setPage(1)

  return (
    <div className="admin-sales__picker">
      <div className="admin-pricing__filters" aria-label="Filters">
        <FormField id={`${idPrefix}-category`} label="Category">
          <select
            id={`${idPrefix}-category`}
            className="ui-input"
            value={categoryId}
            onChange={(event) => { setCategoryId(event.target.value); setSubcategoryId(''); resetPage() }}
          >
            <option value="">All categories</option>
            {mainCategories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </select>
        </FormField>
        <FormField id={`${idPrefix}-subcategory`} label="Subcategory">
          <select
            id={`${idPrefix}-subcategory`}
            className="ui-input"
            value={subcategoryId}
            disabled={!categoryId || subcategories.length === 0}
            onChange={(event) => { setSubcategoryId(event.target.value); resetPage() }}
          >
            <option value="">All subcategories</option>
            {subcategories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </select>
        </FormField>
        <FormField id={`${idPrefix}-search`} label="Search name or model ID">
          <Input
            id={`${idPrefix}-search`}
            value={searchInput}
            onChange={(event) => { setSearchInput(event.target.value); resetPage() }}
          />
        </FormField>
        <FormField id={`${idPrefix}-batch`} label="Upload batch">
          <select
            id={`${idPrefix}-batch`}
            className="ui-input"
            value={batch}
            onChange={(event) => { setBatch(event.target.value); resetPage() }}
          >
            <option value="">All batches</option>
            {(batchesQuery.data ?? []).map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </FormField>
        <FormField id={`${idPrefix}-order`} label="Sort">
          <select
            id={`${idPrefix}-order`}
            className="ui-input"
            value={ordering}
            onChange={(event) => { setOrdering(event.target.value); resetPage() }}
          >
            <option value="name">Name A–Z</option>
            <option value="-created_at">Newest first</option>
            <option value="price">Price low–high</option>
            <option value="-price">Price high–low</option>
          </select>
        </FormField>
      </div>

      <div className="admin-pricing__selection">
        <strong>{selected.size} selected</strong>
        <span className="home-page__subtitle"> (at most {MAX_MODELS_PER_ACTION})</span>
        {selected.size > 0 ? (
          <Button type="button" variant="secondary" onClick={() => onChange(new Map())}>
            Clear selection
          </Button>
        ) : null}
      </div>
      {limitError ? <p className="admin-pricing__row-error" role="alert">{limitError}</p> : null}

      <div className="admin-table-wrap">
        {modelsQuery.isLoading ? <Spinner label="Loading models..." /> : modelsQuery.isError ? (
          <ErrorState
            title="Could not load models"
            description="Try again."
            action={<Button variant="secondary" onClick={() => modelsQuery.refetch()}>Retry</Button>}
          />
        ) : (
          <table className="admin-table admin-pricing__table">
            <thead>
              <tr>
                <th scope="col">
                  <input
                    type="checkbox"
                    aria-label="Select all models on this page"
                    checked={allOnPage}
                    disabled={selectable.length === 0}
                    onChange={togglePage}
                  />
                </th>
                <th scope="col">Model</th>
                <th scope="col">Category</th>
                <th scope="col">Variations and prices</th>
                <th scope="col">Sale</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={selected.has(row.id) ? 'admin-pricing__row--selected' : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.name}`}
                      checked={selected.has(row.id)}
                      disabled={row.sale !== null}
                      onChange={() => toggle(row)}
                    />
                  </td>
                  <td>
                    {row.name}
                    <div className="home-page__subtitle">{row.sku ?? '—'}</div>
                  </td>
                  <td>{row.category.name}</td>
                  <td>
                    <ul className="admin-pricing__packages">
                      {row.packages.map((item) => (
                        <li key={item.kind}>{item.label}: {money(item.price)}</li>
                      ))}
                    </ul>
                  </td>
                  <td>
                    {row.sale ? (
                      <span className="admin-sales__in-sale">In “{row.sale.name}” (−{row.sale.percent}%)</span>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.length === 0 && !modelsQuery.isLoading && !modelsQuery.isError ? (
          <p className="home-page__subtitle">No live paid models match these filters.</p>
        ) : null}
      </div>
      <nav className="plugins-pagination" aria-label={`${idPrefix} models pagination`}>
        <span>{modelsQuery.data?.count ?? 0} models</span>
        <div>
          <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>&lsaquo;</button>
          <span className="plugins-pagination__current" aria-current="page">{page}</span>
          <button type="button" aria-label="Next page" disabled={!modelsQuery.data?.next} onClick={() => setPage(page + 1)}>&rsaquo;</button>
        </div>
      </nav>
    </div>
  )
}
