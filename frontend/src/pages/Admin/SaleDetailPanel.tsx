import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent } from 'react'

import {
  addSaleModels,
  cancelSale,
  endSale,
  getSale,
  removeSaleModels,
  updateSale,
} from '../../api/salesApi'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { Spinner } from '../../components/ui/Spinner'
import { getApiErrorMessage } from '../../lib/apiError'
import { formatIst, istInputToIso, isoToIstInput } from '../../lib/saleTime'
import { toast } from '../../lib/toast'
import type { PricingRow } from '../../types/pricing'
import {
  CONFIRM_ABOVE_PERCENT,
  MAX_SALE_PERCENT,
  type SaleDetail,
  type SaleSkipped,
  type SaleUpdateRequest,
} from '../../types/sales'
import { SaleModelPicker } from './SaleModelPicker'
import { SaleStatusBadge } from './SaleStatusBadge'

/** The edit form: name and end; percent and start while the sale is scheduled. */
function SaleEditForm({ sale, onSaved }: { sale: SaleDetail; onSaved: () => Promise<void> }) {
  const scheduled = sale.status === 'scheduled'
  const [name, setName] = useState(sale.name)
  const [percent, setPercent] = useState(String(sale.percent))
  const [confirm, setConfirm] = useState('')
  const [startsAt, setStartsAt] = useState(isoToIstInput(sale.starts_at))
  const [endsAt, setEndsAt] = useState(isoToIstInput(sale.ends_at))
  const [error, setError] = useState<string | null>(null)

  const body = (): SaleUpdateRequest | string => {
    const next: SaleUpdateRequest = {}
    if (name.trim() !== sale.name) {
      if (name.trim().length < 2) return 'Enter the sale name.'
      next.name = name.trim()
    }
    if (endsAt !== isoToIstInput(sale.ends_at)) {
      const iso = istInputToIso(endsAt)
      if (!iso) return 'Pick the end date and time.'
      next.ends_at = iso
    }
    if (scheduled && startsAt !== isoToIstInput(sale.starts_at)) {
      const iso = istInputToIso(startsAt)
      if (!iso) return 'Pick the start date and time.'
      next.starts_at = iso
    }
    if (scheduled && percent.trim() !== String(sale.percent)) {
      if (!/^\d+$/.test(percent.trim())) return 'Enter the percent off as a whole number.'
      const value = Number(percent)
      if (value < 1 || value > MAX_SALE_PERCENT) return `The percent off is from 1 to ${MAX_SALE_PERCENT}.`
      if (value > CONFIRM_ABOVE_PERCENT && confirm.trim() !== String(value)) {
        return `Over ${CONFIRM_ABOVE_PERCENT}% off: type the percent again to confirm.`
      }
      next.percent = value
      if (value > CONFIRM_ABOVE_PERCENT) next.confirm_percent = confirm.trim()
    }
    if (Object.keys(next).length === 0) return 'Nothing changed.'
    return next
  }

  const mutation = useMutation({
    mutationFn: (request: SaleUpdateRequest) => updateSale(sale.id, request),
    onSuccess: async () => {
      toast.success('Sale saved.')
      await onSaved()
    },
    onError: (failure) => setError(getApiErrorMessage(failure, 'Could not save the sale.')),
  })

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const request = body()
    if (typeof request === 'string') {
      setError(request)
      return
    }
    mutation.mutate(request)
  }

  const percentChanged = scheduled && percent.trim() !== String(sale.percent)
  const needsConfirm = percentChanged && Number(percent) > CONFIRM_ABOVE_PERCENT

  return (
    <form className="admin-sales__form" onSubmit={onSubmit} noValidate aria-label="Edit sale">
      <FormField id="edit-sale-name" label="Sale name">
        <Input id="edit-sale-name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
      </FormField>
      <FormField id="edit-sale-percent" label={scheduled ? 'Percent off' : 'Percent off (locked while running)'}>
        <span className="admin-pricing__percent">
          <Input
            id="edit-sale-percent"
            inputMode="numeric"
            className="admin-pricing__number"
            value={percent}
            disabled={!scheduled}
            onChange={(event) => setPercent(event.target.value)}
          />
          <span aria-hidden="true">%</span>
        </span>
      </FormField>
      <FormField id="edit-sale-start" label={scheduled ? 'Starts (IST)' : 'Started (IST, locked)'}>
        <Input
          id="edit-sale-start"
          type="datetime-local"
          value={startsAt}
          disabled={!scheduled}
          onChange={(event) => setStartsAt(event.target.value)}
        />
      </FormField>
      <FormField id="edit-sale-end" label="Ends (IST)">
        <Input id="edit-sale-end" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
      </FormField>
      {needsConfirm ? (
        <FormField id="edit-sale-confirm" label={`Over ${CONFIRM_ABOVE_PERCENT}% off: type ${percent.trim()} again`}>
          <Input
            id="edit-sale-confirm"
            inputMode="numeric"
            className="admin-pricing__number"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </FormField>
      ) : null}
      {error ? <Alert variant="error" message={error} /> : null}
      <div className="admin-sales__actions">
        <Button type="submit" variant="secondary" isLoading={mutation.isPending} disabled={mutation.isPending}>
          Save changes
        </Button>
      </div>
    </form>
  )
}

function SkippedList({ skipped }: { skipped: SaleSkipped[] }) {
  if (skipped.length === 0) return null
  return (
    <div className="admin-sales__skipped" role="status">
      <strong>{skipped.length} model{skipped.length === 1 ? '' : 's'} could not join:</strong>
      <ul>
        {skipped.map((row) => (
          <li key={row.id}>{row.name}: {row.reason}</li>
        ))}
      </ul>
    </div>
  )
}

/** One sale: its dates and models; while it is open, edit, add or remove models, end or cancel. */
export function SaleDetailPanel({
  saleId,
  skippedOnCreate = [],
  onClose,
}: {
  saleId: string
  skippedOnCreate?: SaleSkipped[]
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const saleQuery = useQuery({ queryKey: ['admin', 'sales', 'detail', saleId], queryFn: () => getSale(saleId) })
  const [error, setError] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [toAdd, setToAdd] = useState<Map<string, PricingRow>>(() => new Map())
  const [skipped, setSkipped] = useState<SaleSkipped[]>(skippedOnCreate)

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'sales'] })
    await queryClient.invalidateQueries({ queryKey: ['admin', 'pricing'] })
  }

  const closeMutation = useMutation({
    mutationFn: (kind: 'end' | 'cancel') => (kind === 'end' ? endSale(saleId) : cancelSale(saleId)),
    onSuccess: async (result) => {
      setClosing(false)
      toast.success(result.status === 'cancelled' ? 'Sale cancelled.' : 'Sale ended. The models are back to their normal prices.')
      await refresh()
    },
    onError: (failure) => {
      setClosing(false)
      setError(getApiErrorMessage(failure, 'Could not change the sale.'))
    },
  })

  const removeMutation = useMutation({
    mutationFn: (productId: string) => removeSaleModels(saleId, [productId]),
    onSuccess: async () => {
      setRemoving(null)
      toast.success('Model taken off the sale.')
      await refresh()
    },
    onError: (failure) => {
      setRemoving(null)
      setError(getApiErrorMessage(failure, 'Could not remove the model.'))
    },
  })

  const addMutation = useMutation({
    mutationFn: () => addSaleModels(saleId, [...toAdd.keys()]),
    onSuccess: async (result) => {
      setSkipped(result.skipped)
      setToAdd(new Map())
      setAdding(false)
      toast.success(`${result.added.length} model${result.added.length === 1 ? '' : 's'} added.`)
      await refresh()
    },
    onError: (failure) => setError(getApiErrorMessage(failure, 'Could not add the models.')),
  })

  if (saleQuery.isLoading) return <Spinner label="Loading sale..." />
  if (saleQuery.isError || !saleQuery.data) {
    return (
      <ErrorState
        title="Could not load the sale"
        description="It may have been removed."
        action={<Button variant="secondary" onClick={onClose}>Back to sales</Button>}
      />
    )
  }

  const sale = saleQuery.data
  const open = sale.status === 'scheduled' || sale.status === 'running'
  const busy = closeMutation.isPending || removeMutation.isPending || addMutation.isPending

  return (
    <section className="admin-sales__panel" aria-labelledby="sale-detail-title">
      <div className="admin-sales__detail-head">
        <h2 id="sale-detail-title">
          {sale.name} <SaleStatusBadge status={sale.status} />
        </h2>
        <Button type="button" variant="secondary" onClick={onClose}>Back to sales</Button>
      </div>
      <p>
        <strong>{sale.percent}% off</strong> · {formatIst(sale.starts_at)} → {formatIst(sale.ended_early_at ?? sale.ends_at)}
        {sale.ended_early_at ? ' (ended early)' : ''} · {sale.models} model{sale.models === 1 ? '' : 's'}
      </p>
      {error ? <Alert variant="error" message={error} /> : null}
      <SkippedList skipped={skipped} />

      {open ? (
        <>
          <SaleEditForm key={`${sale.id}-${sale.status}-${sale.percent}-${sale.ends_at}-${sale.name}`} sale={sale} onSaved={refresh} />
          <div className="admin-sales__actions">
            {closing ? (
              <div className="admin-sales__confirm" role="group" aria-labelledby="sale-close-title">
                <strong id="sale-close-title">
                  {sale.status === 'running' ? `End “${sale.name}” now?` : `Cancel “${sale.name}”?`}
                </strong>
                <p>
                  {sale.status === 'running'
                    ? 'Its models go back to their normal prices at once.'
                    : 'It never starts and its models keep their normal prices.'}
                </p>
                <div className="admin-sales__actions">
                  <Button
                    type="button"
                    isLoading={closeMutation.isPending}
                    disabled={busy}
                    onClick={() => closeMutation.mutate(sale.status === 'running' ? 'end' : 'cancel')}
                  >
                    {sale.status === 'running' ? 'End sale now' : 'Cancel sale'}
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => setClosing(false)}>
                    Back
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => { setError(null); setClosing(true) }}>
                {sale.status === 'running' ? 'End now…' : 'Cancel sale…'}
              </Button>
            )}
          </div>
        </>
      ) : (
        <p className="home-page__subtitle">This sale is over; it is kept here as history.</p>
      )}

      <h3>Models in this sale</h3>
      <div className="admin-table-wrap">
        <table className="admin-table admin-pricing__table">
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Category</th>
              <th scope="col">Prices → sale prices</th>
              {open ? <th scope="col"><span className="visually-hidden">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {sale.items.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.name}
                  <div className="home-page__subtitle">{item.sku ?? '—'}</div>
                </td>
                <td>{item.category}</td>
                <td>
                  <ul className="admin-pricing__packages">
                    {item.packages.map((pkg) => (
                      <li key={pkg.kind}>
                        {pkg.label}: {pkg.price ? `$${pkg.price}` : 'Not set'}
                        {pkg.sale_price ? <strong className="admin-pricing__new-price"> → ${pkg.sale_price}</strong> : null}
                      </li>
                    ))}
                  </ul>
                </td>
                {open ? (
                  <td>
                    {removing === item.id ? (
                      <span className="admin-sales__actions">
                        <Button
                          type="button"
                          isLoading={removeMutation.isPending}
                          disabled={busy}
                          aria-label={`Confirm removing ${item.name}`}
                          onClick={() => removeMutation.mutate(item.id)}
                        >
                          Remove
                        </Button>
                        <Button type="button" variant="secondary" disabled={busy} onClick={() => setRemoving(null)}>
                          Keep
                        </Button>
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        aria-label={`Remove ${item.name} from the sale`}
                        onClick={() => { setError(null); setRemoving(item.id) }}
                      >
                        Remove…
                      </Button>
                    )}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {sale.items.length === 0 ? <p className="home-page__subtitle">No models in this sale.</p> : null}
      </div>

      {open ? (
        adding ? (
          <section className="admin-sales__add" aria-labelledby="sale-add-title">
            <h3 id="sale-add-title">Add models at {sale.percent}% off</h3>
            <SaleModelPicker idPrefix="add-sale" selected={toAdd} onChange={setToAdd} />
            <div className="admin-sales__actions">
              <Button
                type="button"
                isLoading={addMutation.isPending}
                disabled={busy || toAdd.size === 0}
                onClick={() => addMutation.mutate()}
              >
                Add {toAdd.size} model{toAdd.size === 1 ? '' : 's'}
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => { setAdding(false); setToAdd(new Map()) }}>
                Cancel
              </Button>
            </div>
          </section>
        ) : (
          <div className="admin-sales__actions">
            <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
              Add models…
            </Button>
          </div>
        )
      ) : null}
    </section>
  )
}
