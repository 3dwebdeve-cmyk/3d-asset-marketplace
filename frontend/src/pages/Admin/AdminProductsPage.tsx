import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import {
  bulkDeleteAdminProducts,
  createAdminProduct,
  getAdminProductCounts,
  listAdminProducts,
  purgeAdminProduct,
  restoreAdminProduct,
} from '../../api/productsApi'
import { AdminIcon } from '../../components/admin/AdminIcon'
import '../../styles/admin-products.css'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { getApiErrorMessage } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import {
  PRODUCT_ARCHIVE_CONFIRMATION,
  PRODUCT_PURGE_CONFIRMATION,
  PRODUCT_PURGE_SUCCESS,
  PRODUCTS_ARCHIVE_CONFIRMATION,
  PRODUCT_RESTORE_CONFIRMATION,
} from '../../lib/productArchive'
import { adminPriceLabel, isLiveUpdate, productStatusLabel } from '../../types/product'
import type { AdminProductCreatePayload, ProductStatus, ProductUploadKind } from '../../types/product'
import { UploaderImportsPanel } from './UploaderImportsPanel'
import { adminCategoryLabel, loadSelectableAdminCategories } from '../../lib/adminCategoryOptions'

/** How often an open QA queue checks for models the uploader sent. */
const QA_REFRESH_MS = 30_000

/** The QA queue's sections. "All" is the default, so no waiting model is ever hidden by a tab. */
type QaSection = 'all' | ProductUploadKind

function readQaSection(value: string | null): QaSection {
  return value === 'free' || value === 'paid' ? value : 'all'
}

const emptyCreateForm: AdminProductCreatePayload = {
  category_id: '',
  name: '',
  sku: '',
  short_description: '',
  currency: 'USD',
  status: 'draft',
}

export function AdminProductsPage({ archived = false }: { archived?: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  // Search and folder live in the address, so Manage → Back returns to the same filtered list.
  const search = searchParams.get('q') ?? ''
  const categoryId = searchParams.get('category') ?? ''
  const [folderSearch, setFolderSearch] = useState('')
  const [showAllCategories, setShowAllCategories] = useState(false)
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const pageSize = Number(searchParams.get('page_size')) || 10
  const setPagination = (nextPage: number, size = pageSize) => {
    const params = new URLSearchParams(searchParams)
    params.set('page', String(nextPage))
    params.set('page_size', String(size))
    setSearchParams(params)
  }
  /** Sets one list filter in the address and goes back to the first page. */
  const setListParam = (name: 'q' | 'category', value: string) => {
    const params = new URLSearchParams(searchParams)
    if (value) params.set(name, value)
    else params.delete(name)
    params.delete('page')
    setSearchParams(params, { replace: name === 'q' })
  }
  const statusFilter = archived ? 'archived' : searchParams.get('status')?.trim() ?? ''
  const isQaQueue = statusFilter === 'pending_review'
  // Models arrive from the uploader program, which this page never hears about. The app-wide
  // 60 s cache kept showing an empty QA queue after an upload, so these lists ask again on every
  // open, filter change and return to the window, and the QA queue also checks every 30 s.
  const freshList = { staleTime: 0, refetchOnWindowFocus: true } as const
  const qaPolling = { refetchInterval: isQaQueue ? QA_REFRESH_MS : false } as const
  // The QA queue shows every waiting model, with Free and Paid sections to narrow it
  // (docs/PRICING_PIPELINE.md). It used to open on Free, which hid every paid model.
  const qaSection = readQaSection(searchParams.get('kind'))
  const qaKind: ProductUploadKind | undefined = isQaQueue && qaSection !== 'all' ? qaSection : undefined
  const importBatchFilter = searchParams.get('import_batch_id')?.trim() ?? ''
  const [batchInput, setBatchInput] = useState(importBatchFilter)
  const [showCreate, setShowCreate] = useState(false)
  const [createForm, setCreateForm] = useState<AdminProductCreatePayload>(emptyCreateForm)
  const [createError, setCreateError] = useState<string | null>(null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [purgeError, setPurgeError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  const productsQuery = useQuery({
    queryKey: [
      'admin',
      'products',
      {
        search,
        status: statusFilter,
        kind: qaKind,
        import_batch_id: importBatchFilter,
        categoryId,
        page,
        pageSize,
      },
    ],
    queryFn: () =>
      listAdminProducts({
        search: search || undefined,
        status: (statusFilter || undefined) as ProductStatus | undefined,
        kind: qaKind,
        import_batch_id: importBatchFilter || undefined,
        category_id: categoryId || undefined,
        page,
        page_size: pageSize,
        ordering: '-created_at',
      }),
    ...freshList,
    ...qaPolling,
  })

  const categoriesQuery = useQuery({
    queryKey: ['admin', 'categories', 'product-form'],
    queryFn: loadSelectableAdminCategories,
  })

  // Summary cards, folder counts and QA tab counts in one request. Asking for each number on
  // its own (one per category folder too) made about 26 requests a visit, which used up the
  // admin read limit after browsing a few products; the page then showed "no products".
  const countsQuery = useQuery({
    // The status is in the key so changing the filter (or opening the QA queue) counts again.
    queryKey: ['admin', 'products', 'counts', archived, statusFilter],
    queryFn: () => getAdminProductCounts(archived),
    ...freshList,
    ...qaPolling,
  })
  const counts = countsQuery.data

  const createMutation = useMutation({
    mutationFn: createAdminProduct,
    onSuccess: async () => {
      toast.success('Product created')
      setCreateForm(emptyCreateForm)
      setShowCreate(false)
      setCreateError(null)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] })
      navigate('/console', { replace: true })
    },
    onError: (error) => {
      setCreateError(getApiErrorMessage(error, 'Could not create product.'))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (productIds: string[]) => bulkDeleteAdminProducts(productIds),
    onSuccess: async (result) => {
      if (result.archived.length) {
        toast.success(`${result.archived.length} moved to Archived. Existing buyers keep their downloads.`)
      }
      if (result.not_found.length) toast.error(`${result.not_found.length} products were not found.`)
      setSelectedIds(new Set())
      await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] })
      await queryClient.invalidateQueries({ predicate: (query) =>
        typeof query.queryKey[0] === 'string' && /^public-(models|products|product)(-|$)/.test(query.queryKey[0]),
      })
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not delete the selected products.'))
    },
  })

  const restoreMutation = useMutation({
    mutationFn: (productId: string) => restoreAdminProduct(productId),
    onSuccess: async () => {
      setRestoreError(null)
      toast.success('Product restored to Products as a Draft. Review it before publishing.')
      await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] })
    },
    onError: (error) => setRestoreError(getApiErrorMessage(error, 'Could not restore product. Please try again.')),
  })

  const purgeMutation = useMutation({
    mutationFn: (productId: string) => purgeAdminProduct(productId),
    onSuccess: async () => {
      setPurgeError(null)
      toast.success(PRODUCT_PURGE_SUCCESS)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] })
    },
    onError: (error) => setPurgeError(getApiErrorMessage(error, 'Could not delete the model. Please try again.')),
  })

  const confirmDelete = (ids: string[]) => {
    if (ids.length === 0) {
      return
    }
    if (
      window.confirm(ids.length === 1 ? PRODUCT_ARCHIVE_CONFIRMATION : PRODUCTS_ARCHIVE_CONFIRMATION)
    ) {
      deleteMutation.mutate(ids)
    }
  }

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const updateFilters = (next: { status?: string; import_batch_id?: string }) => {
    const params = new URLSearchParams(searchParams)
    if (next.status !== undefined) {
      if (next.status) {
        params.set('status', next.status)
      } else {
        params.delete('status')
      }
    }
    if (next.import_batch_id !== undefined) {
      const batch = next.import_batch_id.trim()
      if (batch) {
        params.set('import_batch_id', batch)
      } else {
        params.delete('import_batch_id')
      }
    }
    params.delete('page')
    setSearchParams(params)
  }

  const onCreateSubmit = (event: FormEvent) => {
    event.preventDefault()
    setCreateError(null)
    createMutation.mutate({
      ...createForm,
      sku: createForm.sku?.trim() ? createForm.sku.trim() : null,
    })
  }

  const onBatchFilterSubmit = (event: FormEvent) => {
    event.preventDefault()
    updateFilters({ import_batch_id: batchInput })
  }

  const categoryOptions = categoriesQuery.data?.results ?? []
  // New categories from an upload stay hidden on the site until they are approved.
  const waitingCategories = categoryOptions.filter((category) => category.pending_approval).length
  const visibleProducts = productsQuery.data?.results ?? []
  // Only rows on screen can be selected; a filter change drops hidden ones from the count.
  const visibleSelectedIds = visibleProducts
    .map((product) => product.id)
    .filter((id) => selectedIds.has(id))
  const allVisibleSelected =
    visibleProducts.length > 0 && visibleSelectedIds.length === visibleProducts.length

  if (!archived && statusFilter === 'archived') {
    const params = new URLSearchParams(searchParams)
    params.delete('status')
    return <Navigate to={`/console/archived${params.size ? `?${params}` : ''}`} replace />
  }

  return (
    <main className="dashboard-page admin-products-page">
      <section
        className="dashboard-card dashboard-card--wide"
        aria-labelledby="admin-products-title"
      >
        <header className="products-heading">
        <span className="products-heading__icon"><AdminIcon name="box" size={32} /></span>
        <div>
        <h1 id="admin-products-title">
          {archived ? 'Archived products' : isQaQueue ? 'QA queue' : 'Products'}
        </h1>
        <p className="home-page__subtitle">
          {archived
            ? 'Products removed from the website. Restore to Products brings them back as Drafts for review. Existing buyers keep their purchases and downloads.'
            : isQaQueue
              ? 'Review imported products pending approve or reject.'
              : 'Create and manage marketplace 3D assets.'}
        </p>

        </div>
        <div className="dashboard-card__actions products-heading__actions">
          {archived ? (
            <Link className="home-page__cta home-page__cta--secondary" to="/console/products">Back to products</Link>
          ) : (
            <>
              <Link className="home-page__cta home-page__cta--secondary" to="/console/archived">
                <AdminIcon name="archive" size={16} /> View archived products
              </Link>
              <Button
                type="button"
                variant="secondary"
                onClick={() => updateFilters({ status: isQaQueue ? '' : 'pending_review' })}
              >
                <AdminIcon name="check-square" size={16} /> {isQaQueue ? 'All products' : 'QA queue'}
              </Button>
              <Button type="button" onClick={() => setShowCreate((value) => !value)}>
                <AdminIcon name="plus-circle" size={16} /> {showCreate ? 'Hide create form' : 'Create product'}
              </Button>
            </>
          )}
        </div>

        </header>
        <div className="products-summary">
          {([
            ['box', counts?.total, 'Total products', 'blue'],
            ['check-circle', counts?.published, 'Published', 'green'],
            ['clock', counts?.draft, 'Draft', 'amber'],
            ['archive', counts?.archived, 'Archived', 'purple'],
            ['layers', categoriesQuery.data?.count, 'Categories', 'blue'],
          ] as const).map(([icon, count, label, tone]) => (
            <div className={`products-summary__card products-summary__card--${tone}`} key={label}>
              <span className="products-summary__icon"><AdminIcon name={icon} size={28} /></span>
              <div><strong>{count ?? '\u2014'}</strong><span>{label}</span></div>
            </div>
          ))}
        </div>
        {isQaQueue ? <UploaderImportsPanel /> : null}
        {isQaQueue ? (
          <div className="admin-qa-sections" role="tablist" aria-label="QA sections">
            {(
              [
                ['all', 'All waiting', counts ? counts.qa.free + counts.qa.paid : undefined],
                ['free', 'Free models', counts?.qa.free],
                ['paid', 'Paid models', counts?.qa.paid],
              ] as const
            ).map(([section, label, count]) => (
              <button
                key={section}
                type="button"
                role="tab"
                aria-selected={qaSection === section}
                className={`admin-qa-sections__tab${qaSection === section ? ' admin-qa-sections__tab--active' : ''}`}
                onClick={() => {
                  const params = new URLSearchParams(searchParams)
                  if (section === 'all') params.delete('kind')
                  else params.set('kind', section)
                  params.delete('page')
                  setSearchParams(params)
                }}
              >
                {label} <span className="products-count">{count ?? '—'}</span>
              </button>
            ))}
            <p className="home-page__subtitle">
              {qaSection === 'free'
                ? 'Approving a free model publishes it as a free download.'
                : qaSection === 'paid'
                  ? 'Approving a paid model checks its quality and sends it to the Pricing page, where it gets its price and is published.'
                  : 'Every model waiting for review. Free models publish when approved; paid models go on to the Pricing page.'}
            </p>
          </div>
        ) : null}
        {restoreError ? <Alert variant="error" message={restoreError} /> : null}
        {purgeError ? <Alert variant="error" message={purgeError} /> : null}
        {!archived && showCreate ? (
          <form className="admin-create-form" onSubmit={onCreateSubmit} noValidate>
            {createError ? <Alert variant="error" message={createError} /> : null}
            <FormField id="create-category" label="Category">
              <select
                id="create-category"
                className="ui-input"
                value={createForm.category_id}
                onChange={(event) =>
                  setCreateForm((current) => ({
                    ...current,
                    category_id: event.target.value,
                  }))
                }
                required
              >
                <option value="">Select a category</option>
                {categoryOptions.map((category) => (
                  <option key={category.id} value={category.id}>
                    {adminCategoryLabel(category)}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="create-name" label="Name">
              <Input
                id="create-name"
                value={createForm.name}
                onChange={(event) =>
                  setCreateForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
              />
            </FormField>
            <FormField id="create-sku" label="SKU / Model ID (optional)">
              <Input
                id="create-sku"
                value={createForm.sku ?? ''}
                onChange={(event) =>
                  setCreateForm((current) => ({
                    ...current,
                    sku: event.target.value,
                  }))
                }
                placeholder="MDL-000142"
                autoComplete="off"
              />
            </FormField>
            <FormField id="create-short-description" label="Short description">
              <Input
                id="create-short-description"
                value={createForm.short_description ?? ''}
                onChange={(event) =>
                  setCreateForm((current) => ({
                    ...current,
                    short_description: event.target.value,
                  }))
                }
              />
            </FormField>
            <p className="home-page__subtitle">
              Prices are set per package on the Pricing page, after the model&apos;s files are added.
            </p>
            <FormField id="create-status" label="Status">
              <select
                id="create-status"
                className="ui-input"
                value={createForm.status ?? 'draft'}
                onChange={(event) =>
                  setCreateForm((current) => ({
                    ...current,
                    status: event.target.value as ProductStatus,
                  }))
                }
              >
                <option value="draft">Draft</option>
                <option value="pending_review">Pending review</option>
                <option value="rejected">Rejected</option>
                <option value="archived">Archived</option>
              </select>
            </FormField>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create product
            </Button>
          </form>
        ) : null}

        <div className="products-workspace">
          <aside className="products-folders" aria-label="Product folders">
            <div className="products-folders__heading"><h2><AdminIcon name="folder" /> Categories <span className="products-count">{categoriesQuery.data?.count ?? 0}</span></h2><Link to="/console/categories" aria-label="Open categories" className="products-add-folder">+</Link></div>
            {waitingCategories > 0 ? (
              <Link className="products-folders__waiting" to="/console/categories?status=pending">
                {waitingCategories === 1 ? '1 new category is' : `${waitingCategories} new categories are`} waiting for approval
              </Link>
            ) : null}
            <label className="products-folder-search"><AdminIcon name="search" size={17} /><Input aria-label="Search folders" placeholder="Search folder..." value={folderSearch} onChange={(event) => setFolderSearch(event.target.value)} /></label>
            <button type="button" className={`products-folder ${!categoryId ? 'is-active' : ''}`} onClick={() => setListParam('category', '')}><AdminIcon name="box" size={18} /><span>All Products</span><span className="products-folder__count">{(archived ? counts?.archived : counts?.total) ?? '\u2014'}</span></button>
            {categoryOptions.filter((category) => category.name.toLowerCase().includes(folderSearch.toLowerCase())).slice(0, showAllCategories ? undefined : 10).map((category) => (
              <button type="button" key={category.id} className={`products-folder ${categoryId === category.id ? 'is-active' : ''}`} onClick={() => setListParam('category', category.id)}><AdminIcon name="folder" size={18} /><span>{adminCategoryLabel(category)}</span><span className="products-folder__count">{counts ? counts.by_category[category.id] ?? 0 : '\u2014'}</span></button>
            ))}
            {categoriesQuery.isError ? <p role="alert">Could not load folders.</p> : null}
            <button type="button" className="products-show-folders" onClick={() => setShowAllCategories(!showAllCategories)}>{showAllCategories ? 'Show fewer categories' : 'Show all categories'}<AdminIcon name="chevron-down" size={16} /></button>
          </aside>
          <div className="products-workspace__main">
        <div className="admin-filters products-filters">
          <label className="products-filter-search">
            <AdminIcon name="search" size={18} />
            <Input
              aria-label="Search products"
              placeholder="Search name, SKU, or description"
              value={search}
              onChange={(event) => setListParam('q', event.target.value)}
            />
          </label>
          {!archived ? (
            <select
              className="ui-input"
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => updateFilters({ status: event.target.value })}
            >
              <option value="">All current statuses</option>
              <option value="draft">Draft</option>
              <option value="pending_review">Pending review</option>
              <option value="awaiting_price">Waiting for price</option>
              <option value="published">Published</option>
              <option value="rejected">Rejected</option>
            </select>
          ) : null}
          <form className="admin-filters" onSubmit={onBatchFilterSubmit}>
            <Input
              aria-label="Filter by import batch ID"
              placeholder="Import batch ID"
              value={batchInput}
              onChange={(event) => setBatchInput(event.target.value)}
              autoComplete="off"
            />
            <Button type="submit" variant="secondary">
              <AdminIcon name="filter" size={16} /> Filter batch
            </Button>
          </form>
        </div>

        {productsQuery.isLoading ? (
          <TableSkeleton label="Loading products..." />
        ) : productsQuery.isError ? (
          <ErrorState
            title="Could not load products"
            error={productsQuery.error}
            onRetry={() => void productsQuery.refetch()}
          />
        ) : (
          <div className="admin-table-wrap products-table-panel">
            <div className="products-table-heading"><h2>{archived ? 'Archived products' : 'Products'} <span className="products-count">{productsQuery.data?.count ?? 0}</span></h2>
            {!archived ? <div className="dashboard-card__actions">
              <Button
                type="button"
                variant="secondary"
                disabled={visibleSelectedIds.length === 0}
                isLoading={deleteMutation.isPending}
                onClick={() => confirmDelete(visibleSelectedIds)}
              >
                Delete selected ({visibleSelectedIds.length})
              </Button>
            </div> : null}
            </div>
            <table className="admin-table">
              <thead>
                <tr>
                  {!archived ? <th scope="col">
                    <input
                      type="checkbox"
                      aria-label="Select all products on this page"
                      checked={allVisibleSelected}
                      onChange={() =>
                        setSelectedIds(
                          allVisibleSelected
                            ? new Set()
                            : new Set(visibleProducts.map((product) => product.id)),
                        )
                      }
                    />
                  </th> : null}
                  <th scope="col">Product</th>
                  <th scope="col">SKU</th>
                  <th scope="col">Status</th>
                  <th scope="col">Import batch</th>
                  <th scope="col">Price</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleProducts.map((product) => (
                  <tr key={product.id}>
                    {!archived ? <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${product.name}`}
                        checked={selectedIds.has(product.id)}
                        onChange={() => toggleSelected(product.id)}
                      />
                    </td> : null}
                    <td><span className="products-product"><span className="products-thumbnail">{product.thumbnail ? <img src={product.thumbnail} alt="" loading="lazy" /> : <AdminIcon name="box" size={24} />}</span><span>{product.name}</span></span></td>
                    <td><span className="products-sku">{product.sku ?? "\u2014"}</span></td>
                    <td><span className={`products-status products-status--${product.status}`}>{product.status === 'published' ? <AdminIcon name="check" size={14} /> : null}{productStatusLabel(product.status)}</span>{isLiveUpdate(product) ? <span className="admin-live-update-badge">Update to a live model</span> : null}{isQaQueue && product.upload_kind ? <span className={`admin-kind-badge admin-kind-badge--${product.upload_kind}`}>{product.upload_kind === 'free' ? 'Free' : 'Paid'}</span> : null}</td>
                    <td>{product.import_batch_id || '—'}</td>
                    <td>
                      {adminPriceLabel(product)}
                    </td>
                    <td>
                      <div className="products-actions">
                      <Link
                        className="products-action products-action--manage"
                        to={`/console/${archived ? 'archived' : 'products'}/${product.id}`}
                        // The product page's Back link and Save return to this exact list.
                        state={{ from: `${location.pathname}${location.search}` }}
                      >
                        <AdminIcon name="settings" size={15} /> Manage
                      </Link>
                      {archived ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className="products-action products-action--restore"
                          disabled={restoreMutation.isPending}
                          isLoading={restoreMutation.isPending && restoreMutation.variables === product.id}
                          onClick={() => {
                            if (window.confirm(PRODUCT_RESTORE_CONFIRMATION)) {
                              setRestoreError(null)
                              restoreMutation.mutate(product.id)
                            }
                          }}
                        >
                          Restore to Products
                        </Button>
                      ) : null}
                      {archived ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className="products-action products-action--delete"
                          disabled={purgeMutation.isPending}
                          isLoading={purgeMutation.isPending && purgeMutation.variables === product.id}
                          aria-label={`Delete ${product.name} permanently`}
                          onClick={() => {
                            if (window.confirm(PRODUCT_PURGE_CONFIRMATION)) {
                              setPurgeError(null)
                              purgeMutation.mutate(product.id)
                            }
                          }}
                        >
                          <AdminIcon name="trash" size={15} /> Delete
                        </Button>
                      ) : null}
                      {!archived ? <Button
                        type="button"
                        variant="secondary"
                        className="products-action products-action--delete"
                        disabled={deleteMutation.isPending}
                        onClick={() => confirmDelete([product.id])}
                        aria-label={`Delete ${product.name}`}
                      >
                        <AdminIcon name="trash" size={15} /> Delete
                      </Button> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {productsQuery.data?.results.length === 0 ? (
              <p className="home-page__subtitle">{archived ? 'No archived products match your filters.' : 'No products match your filters.'}</p>
            ) : null}
            <div className="products-pagination">
              <span>Showing {visibleProducts.length ? (page - 1) * pageSize + 1 : 0}&ndash;{Math.min(page * pageSize, productsQuery.data?.count ?? 0)} of {productsQuery.data?.count ?? 0} products</span>
              <div><label>Rows per page <select aria-label="Rows per page" value={pageSize} onChange={(event) => setPagination(1, Number(event.target.value))}>{[10, 25, 50].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
              <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPagination(page - 1)}>&lsaquo;</button><span className="products-pagination__current">{page}</span><button type="button" aria-label="Next page" disabled={!productsQuery.data?.next} onClick={() => setPagination(page + 1)}>&rsaquo;</button></div>
            </div>
          </div>
        )}
          </div>
        </div>
      </section>
    </main>
  )
}
