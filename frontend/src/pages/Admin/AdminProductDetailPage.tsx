import { AdminIcon } from '../../components/admin/AdminIcon'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'

import {
  approveAdminProduct,
  archiveAdminProduct,
  bulkDeleteAdminProducts,
  getAdminProduct,
  rejectAdminProduct,
  requeueAdminProduct,
  updateAdminProduct,
} from '../../api/productsApi'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { FormSkeleton } from '../../components/ui/Skeleton'
import { getApiErrorMessage, isHttpNotFound } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import { sortedPackages } from '../../lib/packages'
import { PRODUCT_ARCHIVE_CONFIRMATION, PRODUCT_ARCHIVE_SUCCESS } from '../../lib/productArchive'
import { MODEL_TYPE_LABELS } from '../../lib/modelDetails'
import type {
  AdminProductUpdatePayload,
  ProductLicenseType,
  ProductModelType,
  ProductStatus,
} from '../../types/product'
import { isLiveUpdate, productStatusLabel } from '../../types/product'
import { ProductFileCheckPanel } from './ProductFileCheckPanel'
import { ProductPriceHistoryPanel } from './ProductPriceHistoryPanel'
import { PendingCategoryActions } from './PendingCategoryActions'
import { ProductMediaSection } from './ProductMediaSection'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { adminCategoryLabel, loadSelectableAdminCategories } from '../../lib/adminCategoryOptions'
import '../../styles/admin-product-detail.css'

export function AdminProductDetailPage() {
  const { productId = '' } = useParams()
  const navigate = useNavigate()
  // The list this page was opened from (AdminProductsPage passes it), with its tab and filters.
  // Only a console products address is accepted, so the state cannot send anyone elsewhere.
  const location = useLocation()
  const cameFrom = (location.state as { from?: unknown } | null)?.from
  const returnTo = typeof cameFrom === 'string' && /^\/console\/(products|archived)(\?|$)/.test(cameFrom)
    ? cameFrom
    : undefined
  const queryClient = useQueryClient()
  const [form, setForm] = useState<AdminProductUpdatePayload>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [qaNotes, setQaNotes] = useState('')
  const [qaError, setQaError] = useState<string | null>(null)
  // Gallery images whose file did not load in this browser (shown in the file check).
  const [failedImageIds, setFailedImageIds] = useState<ReadonlySet<string>>(() => new Set())
  const markImageFailed = useCallback((imageId: string) => {
    setFailedImageIds((current) => (current.has(imageId) ? current : new Set(current).add(imageId)))
  }, [])

  // The description box grows and shrinks with its text, so the whole description shows
  // without an inner scrollbar. It refits when the text changes or the window width changes.
  const descriptionRef = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const textarea = descriptionRef.current
    if (!textarea) {
      return
    }
    const fit = () => {
      textarea.style.height = 'auto'
      // scrollHeight leaves out the borders; add them back for border-box sizing.
      const borders = textarea.offsetHeight - textarea.clientHeight
      textarea.style.height = `${textarea.scrollHeight + borders}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [form.description])

  const productQuery = useQuery({
    queryKey: ['admin', 'products', productId],
    queryFn: () => getAdminProduct(productId),
    enabled: Boolean(productId),
  })

  const categoriesQuery = useQuery({
    queryKey: ['admin', 'categories', 'product-form'],
    queryFn: loadSelectableAdminCategories,
  })

  // Hydrate the form once per product. Refetches after media uploads or QA actions
  // must not overwrite edits the administrator has not saved yet.
  const [hydratedProductId, setHydratedProductId] = useState<string | null>(null)

  useEffect(() => {
    const product = productQuery.data
    if (!product || hydratedProductId === product.id) {
      return
    }
    setHydratedProductId(product.id)
    setForm({
      category_id: product.category.id,
      name: product.name,
      slug: product.slug,
      sku: product.sku,
      import_batch_id: product.import_batch_id,
      import_source: product.import_source,
      glb_checksum: product.glb_checksum,
      has_thumbnail: product.has_thumbnail,
      has_preview: product.has_preview,
      has_package: product.has_package,
      description: product.description,
      short_description: product.short_description,
      currency: product.currency,
      thumbnail: product.thumbnail,
      preview_model: product.preview_model,
      preview_video: product.preview_video,
      polygon_count: product.polygon_count,
      vertex_count: product.vertex_count,
      software_used: product.software_used,
      pbr_ready: product.pbr_ready,
      game_ready: product.game_ready,
      model_type: product.model_type ?? '',
      texture_type: product.texture_type ?? '',
      license_type: product.license_type,
      status: product.status,
    })
  }, [productQuery.data, hydratedProductId])

  const invalidateProduct = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'products', productId] })
    await queryClient.invalidateQueries({ predicate: (query) =>
      typeof query.queryKey[0] === 'string' && /^public-(models|products|product)(-|$)/.test(query.queryKey[0]),
    })
  }

  const saveMutation = useMutation({
    mutationFn: (payload: AdminProductUpdatePayload) =>
      updateAdminProduct(productId, payload),
    onSuccess: async () => {
      toast.success('Product updated')
      setFormError(null)
      await invalidateProduct()
      // Back to the list the administrator came from, not the dashboard.
      navigate(returnTo ?? '/console/products', { replace: true })
    },
    onError: (error) => {
      setFormError(getApiErrorMessage(error, 'Could not update product.'))
    },
  })

  const archiveMutation = useMutation({
    mutationFn: () => archiveAdminProduct(productId),
    onSuccess: async () => {
      toast.success(PRODUCT_ARCHIVE_SUCCESS)
      await invalidateProduct()
      navigate('/console/archived', { replace: true })
    },
    onError: (error) => {
      setFormError(getApiErrorMessage(error, 'Could not archive product.'))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => bulkDeleteAdminProducts([productId]),
    onSuccess: async (result) => {
      if (!result.archived.includes(productId)) {
        setFormError('Product was not found. Refresh the product list and try again.')
        return
      }
      toast.success(PRODUCT_ARCHIVE_SUCCESS)
      await invalidateProduct()
      navigate('/console/products', { replace: true })
    },
    onError: (error) => {
      setFormError(getApiErrorMessage(error, 'Could not delete product.'))
    },
  })

  // A live model uploaded again: still on sale, waiting for review.
  const liveUpdate = productQuery.data ? isLiveUpdate(productQuery.data) : false
  // Only a model with upload_kind "free" is free; anything else goes on to the Pricing page.
  const isPaidUpload = productQuery.data?.upload_kind !== 'free'
  // A model in a category an upload created cannot be approved before the category is.
  const categoryWaiting = Boolean(productQuery.data?.category.pending_approval)

  const approveMutation = useMutation({
    mutationFn: () => approveAdminProduct(productId),
    onSuccess: async () => {
      toast.success(
        liveUpdate
          ? 'Update approved; the model stays on sale'
          : isPaidUpload
            ? 'Approved. The model now waits on the Pricing page.'
            : 'Published as a free download',
      )
      setQaError(null)
      await invalidateProduct()
    },
    onError: (error) => {
      setQaError(getApiErrorMessage(error, 'Could not approve product.'))
    },
  })

  const rejectMutation = useMutation({
    mutationFn: () =>
      rejectAdminProduct(productId, {
        reason: rejectReason.trim(),
        ...(qaNotes.trim() ? { qa_notes: qaNotes.trim() } : {}),
      }),
    onSuccess: async () => {
      toast.success(liveUpdate ? 'Update rejected; the model is off the store' : 'Product rejected')
      setQaError(null)
      setRejectReason('')
      setQaNotes('')
      await invalidateProduct()
    },
    onError: (error) => {
      setQaError(getApiErrorMessage(error, 'Could not reject product.'))
    },
  })

  const requeueMutation = useMutation({
    mutationFn: () => requeueAdminProduct(productId),
    onSuccess: async () => {
      toast.success('Product requeued for review')
      setQaError(null)
      await invalidateProduct()
    },
    onError: (error) => {
      setQaError(getApiErrorMessage(error, 'Could not requeue product.'))
    },
  })

  const qaPending =
    approveMutation.isPending || rejectMutation.isPending || requeueMutation.isPending

  // QA never sets a price: the body is empty and the server decides the next status.
  const onApprove = () => {
    setQaError(null)
    approveMutation.mutate()
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    // The status is sent only when the administrator changed it here. QA actions change it
    // on the server while this form keeps its first value, which must not undo them.
    const current = productQuery.data
    const { status, ...rest } = form
    saveMutation.mutate(
      status !== undefined && current !== undefined && status !== current.status
        ? { ...rest, status }
        : rest,
    )
  }

  const onReject = () => {
    if (!rejectReason.trim()) {
      setQaError('Reject reason is required.')
      return
    }
    setQaError(null)
    rejectMutation.mutate()
  }

  const categoryOptions = categoriesQuery.data?.results ?? []
  const product = productQuery.data
  // Same names as the server's file check: "Primary image", or "Image <position>".
  const failedImageLabels =
    product?.images.flatMap((image, index) =>
      failedImageIds.has(image.id) ? [image.is_primary ? 'Primary image' : `Image ${index + 1}`] : [],
    ) ?? []

  if (!productId || isHttpNotFound(productQuery.error)) {
    return <NotFoundPage />
  }

  // Shared by a new model's review and a live model's update.
  const rejectControls = (
    <>
      <FormField id="qa-reject-reason" label="Reject reason">
        <Input
          id="qa-reject-reason"
          value={rejectReason}
          onChange={(event) => setRejectReason(event.target.value)}
          disabled={qaPending}
          autoComplete="off"
        />
      </FormField>
      <FormField id="qa-notes" label="QA notes (optional)">
        <textarea
          id="qa-notes"
          className="ui-input"
          rows={3}
          value={qaNotes}
          onChange={(event) => setQaNotes(event.target.value)}
          disabled={qaPending}
        />
      </FormField>
      <div className="dashboard-card__actions">
        <Button
          type="button"
          variant="secondary"
          isLoading={rejectMutation.isPending}
          disabled={qaPending}
          onClick={onReject}
        >
          {liveUpdate ? 'Reject and take off the store' : 'Reject'}
        </Button>
      </div>
    </>
  )

  return (
    <main className="dashboard-page admin-product-detail">
      <section className="dashboard-card dashboard-card--wide" aria-labelledby="admin-product-detail-title">
        <header className="admin-product-detail__heading">
          <span className="admin-product-detail__symbol"><AdminIcon name="box" size={36} /></span>
          <div>
            <h1 id="admin-product-detail-title">Manage product</h1>
            <p>Review and update product information, pricing, files, and media.</p>
          </div>
        </header>

        <div className="dashboard-card__actions admin-product-detail__toolbar">
          <Link className="home-page__cta home-page__cta--secondary" to={returnTo ?? (product?.status === 'archived' ? '/console/archived' : '/console/products')}>
            <span aria-hidden="true">{'\u2190'}</span>
            {product?.status === 'archived' ? 'Back to archived products' : 'Back to products'}
          </Link>
          <Link
            className="home-page__cta home-page__cta--secondary"
            to="/console/products?status=pending_review"
          >
            <AdminIcon name="check-square" size={17} /> QA queue
          </Link>
          {product ? <ProductFileCheckPanel productId={productId} failedImageLabels={failedImageLabels} /> : null}
        </div>

        {productQuery.isLoading ? (
          <FormSkeleton label="Loading product..." />
        ) : productQuery.isError ? (
          <ErrorState
            title="Could not load this product"
            error={productQuery.error}
            onRetry={() => void productQuery.refetch()}
          />
        ) : product ? (
          <>
            {(product.status === 'pending_review' ||
              product.status === 'awaiting_price' ||
              product.status === 'rejected' ||
              liveUpdate) && (
              <div className="admin-create-form" aria-labelledby="admin-product-qa-title">
                <h2 id="admin-product-qa-title">
                  {liveUpdate ? (
                    <>
                      Import QA <span className="admin-live-update-badge">Update to a live model</span>
                    </>
                  ) : (
                    'Import QA'
                  )}
                </h2>
                {qaError ? <Alert variant="error" message={qaError} /> : null}

                {categoryWaiting ? (
                  <div className="admin-media-panel" id="admin-product-category-waiting">
                    <p className="admin-media-panel__hint">
                      Category &apos;{product.category.name}&apos;
                      {product.category.code ? ` (code ${product.category.code})` : ''} is{' '}
                      {product.category.rejected_at ? 'rejected' : 'waiting for approval'}.{' '}
                      <Link to={`/console/categories/${product.category.id}`}>Open the category</Link>.
                      Approve it (or merge it) before approving this model.
                    </p>
                    <PendingCategoryActions category={product.category} />
                  </div>
                ) : null}

                {liveUpdate ? (
                  <>
                    <p className="home-page__subtitle">
                      This model is on sale and was uploaded again. The store already shows the
                      new files (renders, preview, download); its text and price are unchanged.
                      Check the files, then approve to keep it on sale, or reject to take it off
                      the store. Buyers keep their downloads either way.
                    </p>
                    {product.qa_notes ? (
                      <p className="home-page__subtitle">QA notes: {product.qa_notes}</p>
                    ) : null}
                    <div className="dashboard-card__actions">
                      <Button
                        type="button"
                        isLoading={approveMutation.isPending}
                        disabled={qaPending || categoryWaiting}
                        aria-describedby={categoryWaiting ? 'admin-product-category-waiting' : undefined}
                        onClick={onApprove}
                      >
                        Approve update
                      </Button>
                    </div>
                    {rejectControls}
                  </>
                ) : null}

                {product.status === 'pending_review' ? (
                  <>
                    <p className="home-page__subtitle">
                      This product is pending review.{' '}
                      {isPaidUpload
                        ? 'Check the quality, then approve to send it to the Pricing page.'
                        : 'Approve to publish it as a free download.'}{' '}
                      Reject requires a reason.
                    </p>
                    <p className="home-page__subtitle">
                      <strong>{isPaidUpload ? 'Paid' : 'Free'}</strong>
                    </p>
                    {product.qa_notes ? (
                      <p className="home-page__subtitle">QA notes: {product.qa_notes}</p>
                    ) : null}
                    <div className="dashboard-card__actions">
                      <Button
                        type="button"
                        isLoading={approveMutation.isPending}
                        disabled={qaPending || categoryWaiting}
                        aria-describedby={categoryWaiting ? 'admin-product-category-waiting' : undefined}
                        onClick={onApprove}
                      >
                        {isPaidUpload ? 'Approve quality → send to Pricing' : 'Publish as free'}
                      </Button>
                    </div>
                    {product.reject_reason ? (
                      <p className="home-page__subtitle">
                        Prior reject reason: {product.reject_reason}
                      </p>
                    ) : null}
                    {rejectControls}
                  </>
                ) : null}

                {product.status === 'awaiting_price' ? (
                  <>
                    <p className="home-page__subtitle">
                      Waiting for price. Set a price for each package on the{' '}
                      <Link to="/console/pricing">Pricing page</Link>.
                    </p>
                    {rejectControls}
                  </>
                ) : null}

                {product.status === 'rejected' ? (
                  <>
                    {product.reject_reason ? (
                      <p className="home-page__subtitle">
                        Reject reason: {product.reject_reason}
                      </p>
                    ) : null}
                    {product.qa_notes ? (
                      <p className="home-page__subtitle">QA notes: {product.qa_notes}</p>
                    ) : null}
                    <div className="dashboard-card__actions">
                      <Button
                        type="button"
                        isLoading={requeueMutation.isPending}
                        disabled={qaPending}
                        onClick={() => {
                          setQaError(null)
                          requeueMutation.mutate()
                        }}
                      >
                        Requeue
                      </Button>
                    </div>
                  </>
                ) : null}

                {product.reviewed_at ? (
                  <p className="home-page__subtitle">
                    Reviewed at: {new Date(product.reviewed_at).toLocaleString()}
                    {product.reviewed_by ? ` · Reviewer: ${product.reviewed_by}` : ''}
                  </p>
                ) : null}
              </div>
            )}

            <ProductPriceHistoryPanel productId={productId} />

            <form className="admin-create-form admin-product-form" onSubmit={onSubmit} noValidate>
              {formError ? <Alert variant="error" message={formError} /> : null}

              <section className="admin-product-form__section" aria-labelledby="admin-product-details-title">
                <h2 id="admin-product-details-title" className="admin-product-form__title">
                  <AdminIcon name="box" size={22} /> Product details
                </h2>
                <div className="admin-product-form__grid">
                  <FormField id="detail-category" label="Category">
                    <select
                      id="detail-category"
                      className="ui-input"
                      value={form.category_id ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          category_id: event.target.value,
                        }))
                      }
                    >
                      {categoryOptions.map((category) => (
                        <option key={category.id} value={category.id}>
                          {adminCategoryLabel(category)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField id="detail-name" label="Name">
                    <Input
                      id="detail-name"
                      value={form.name ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, name: event.target.value }))
                      }
                    />
                  </FormField>
                  <FormField id="detail-sku" label="SKU / Model ID">
                    <Input
                      id="detail-sku"
                      value={form.sku ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          sku: event.target.value || null,
                        }))
                      }
                      placeholder="MDL-000142"
                      autoComplete="off"
                    />
                  </FormField>
                  <FormField id="detail-slug" label="Slug">
                    <Input
                      id="detail-slug"
                      value={form.slug ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, slug: event.target.value }))
                      }
                    />
                  </FormField>
                  <FormField id="detail-import-batch" label="Import batch ID">
                    <Input
                      id="detail-import-batch"
                      value={form.import_batch_id ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          import_batch_id: event.target.value,
                        }))
                      }
                      autoComplete="off"
                    />
                  </FormField>
                  <FormField id="detail-glb-checksum" label="GLB checksum (SHA256)">
                    <Input
                      id="detail-glb-checksum"
                      value={form.glb_checksum ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          glb_checksum: event.target.value,
                        }))
                      }
                      autoComplete="off"
                    />
                  </FormField>
                  <FormField id="detail-description" label="Description" className="admin-product-form__full">
                    <textarea
                      id="detail-description"
                      ref={descriptionRef}
                      className="ui-input admin-product-form__textarea"
                      rows={6}
                      value={form.description ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                    />
                  </FormField>
                </div>
              </section>

              <section className="admin-product-form__section" aria-labelledby="admin-product-pricing-title">
                <h2 id="admin-product-pricing-title" className="admin-product-form__title">
                  <AdminIcon name="tag" size={22} /> Pricing
                </h2>
                <div className="admin-product-form__grid">
                  <div className="admin-product-form__full">
                    <p className="home-page__subtitle admin-product-form__note">
                      {product.upload_kind === 'free'
                        ? 'Free upload: every package is a free download.'
                        : 'Paid upload. '}
                      Prices and sales are set per package on the{' '}
                      <Link to="/console/pricing">Pricing page</Link>.
                    </p>
                    {sortedPackages(product.files).length ? (
                      <table className="admin-packages-table" aria-label="Package prices">
                        <thead>
                          <tr>
                            <th scope="col">Package</th>
                            <th scope="col">Price</th>
                            <th scope="col">Sale</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sortedPackages(product.files).map((file) => (
                            <tr key={file.id}>
                              <th scope="row">{file.package_label}</th>
                              <td>
                                {file.price !== null ? (
                                  `${product.currency} ${file.price}`
                                ) : file.package_kind === 'whole' && new Set(product.files.filter((other) => !other.is_preview && other.package_kind !== '' && other.package_kind !== 'whole').map((other) => other.package_kind)).size >= 2 ? (
                                  <em>Sold in All variations</em>
                                ) : (
                                  <em>Not set</em>
                                )}
                              </td>
                              <td>{file.discount_price ? `${product.currency} ${file.discount_price}` : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="home-page__subtitle">No packages yet.</p>
                    )}
                  </div>
                  <FormField id="detail-currency" label="Currency">
                    <Input
                      id="detail-currency"
                      value={form.currency ?? 'USD'}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, currency: event.target.value }))
                      }
                    />
                  </FormField>
                </div>
              </section>

              <section className="admin-product-form__section" aria-labelledby="admin-product-settings-title">
                <h2 id="admin-product-settings-title" className="admin-product-form__title">
                  <AdminIcon name="settings" size={22} /> Settings
                </h2>
                <div className="admin-product-form__grid">
                  <FormField id="detail-software" label="Software used">
                    <Input
                      id="detail-software"
                      value={form.software_used ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          software_used: event.target.value,
                        }))
                      }
                    />
                  </FormField>
                  <FormField id="detail-license" label="License type">
                    <select
                      id="detail-license"
                      className="ui-input"
                      value={form.license_type ?? 'standard'}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          license_type: event.target.value as ProductLicenseType,
                        }))
                      }
                    >
                      <option value="standard">Standard</option>
                      <option value="extended">Extended</option>
                      <option value="editorial">Editorial</option>
                    </select>
                  </FormField>
                  <FormField id="detail-status" label="Status">
                    <select
                      id="detail-status"
                      className="ui-input"
                      value={form.status ?? 'draft'}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          status: event.target.value as ProductStatus,
                        }))
                      }
                    >
                      {/* Published and Waiting for price are set by QA and the Pricing page only;
                          shown (read-only) when the model already has that status. */}
                      {form.status === 'published' || form.status === 'awaiting_price' ? (
                        <option value={form.status} disabled>
                          {productStatusLabel(form.status)}
                        </option>
                      ) : null}
                      <option value="draft">Draft</option>
                      <option value="pending_review">Pending review</option>
                      <option value="rejected">Rejected</option>
                      <option value="archived">Archived</option>
                    </select>
                  </FormField>
                  <FormField id="detail-model-type" label="Model type">
                    <select
                      id="detail-model-type"
                      className="ui-input"
                      value={form.model_type ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          model_type: event.target.value as ProductModelType | '',
                        }))
                      }
                    >
                      <option value="">Not set</option>
                      {Object.entries(MODEL_TYPE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField id="detail-texture-type" label="Texture type">
                    <Input
                      id="detail-texture-type"
                      placeholder="PBR, VRay Shader"
                      maxLength={64}
                      value={form.texture_type ?? ''}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          texture_type: event.target.value,
                        }))
                      }
                    />
                  </FormField>
                  <fieldset className="admin-product-form__full admin-product-form__flags">
                    <legend className="form-field__label">Model features</legend>
                    <label className="ui-input">
                      <input
                        type="checkbox"
                        checked={form.pbr_ready ?? false}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            pbr_ready: event.target.checked,
                          }))
                        }
                      />{' '}
                      PBR ready
                    </label>
                    <label className="ui-input">
                      <input
                        type="checkbox"
                        checked={form.game_ready ?? false}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            game_ready: event.target.checked,
                          }))
                        }
                      />{' '}
                      Game ready
                    </label>
                  </fieldset>
                </div>
              </section>

              <div className="dashboard-card__actions admin-product-form__actions">
                <Button type="submit" isLoading={saveMutation.isPending}>
                  <AdminIcon name="check-square" size={22} /> Save changes
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  isLoading={archiveMutation.isPending}
                  disabled={product.status === 'archived' || deleteMutation.isPending}
                  onClick={() => window.confirm(PRODUCT_ARCHIVE_CONFIRMATION) && archiveMutation.mutate()}
                >
                  <AdminIcon name="archive" size={22} />
                  {product.status === 'archived' ? 'Archived' : 'Archive'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="admin-product-form__delete"
                  isLoading={deleteMutation.isPending}
                  disabled={product.status === 'archived' || archiveMutation.isPending}
                  onClick={() =>
                    window.confirm(
                      PRODUCT_ARCHIVE_CONFIRMATION,
                    ) && deleteMutation.mutate()
                  }
                >
                  <AdminIcon name="trash" size={22} /> Delete
                </Button>
              </div>
            </form>

            <ProductMediaSection
              productId={productId}
              product={product}
              failedImageIds={failedImageIds}
              onImageLoadError={markImageFailed}
            />
          </>
        ) : null}
      </section>
    </main>
  )
}
