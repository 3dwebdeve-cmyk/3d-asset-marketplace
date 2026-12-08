import { useMutation } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { editLivePrices } from '../../api/pricingApi'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { getApiErrorMessage } from '../../lib/apiError'
import { wholeDollarSalePrice } from '../../lib/saleTime'
import { toast } from '../../lib/toast'
import type { PackageKind } from '../../lib/packages'
import type { PricingRow } from '../../types/pricing'

/** Prices typed by hand are whole dollars, from 1 to MAX_LIVE_PRICE (the server checks too). */
const WHOLE_DOLLARS = /^\d+$/
export const MAX_LIVE_PRICE = 100_000

type Change = { kind: PackageKind; label: string; oldPrice: string | null; price: string }

function shown(value: string | null): string {
  return value === null ? 'not set' : `$${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
}

/** The sale price a new price gets in the model's sale (whole dollars). */
function saleNote(price: number, percent: number): string {
  const value = wholeDollarSalePrice(price, percent)
  return value === null ? 'no sale discount after rounding' : `sale ${shown(String(value))}`
}

/** The draft starts at the current prices, written as typed ("9", not "9.00"). */
function startDraft(row: PricingRow): Record<string, string> {
  return Object.fromEntries(
    row.packages.map((item) => [item.kind, item.price === null ? '' : String(Number(item.price))]),
  )
}

/** Edit one live model's package prices by hand: type, Save, confirm. The model stays live. */
export function LivePriceEditor({
  row,
  onClose,
  onSaved,
}: {
  row: PricingRow
  onClose: () => void
  onSaved: () => Promise<void> | void
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() => startDraft(row))
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Change[] | null>(null)

  // Only the packages whose number differs from the stored price are sent.
  const changes: Change[] = row.packages.flatMap((item) => {
    const typed = (draft[item.kind] ?? '').trim()
    if (typed === '' && item.price === null) return []
    if (item.price !== null && typed !== '' && Number(typed) === Number(item.price)) return []
    return [{ kind: item.kind, label: item.label, oldPrice: item.price, price: typed }]
  })

  const saveMutation = useMutation({
    mutationFn: (list: Change[]) =>
      editLivePrices({
        product_id: row.id,
        prices: Object.fromEntries(list.map((change) => [change.kind, change.price])),
        expected: Object.fromEntries(list.map((change) => [change.kind, change.oldPrice])),
      }),
    onSuccess: async (result) => {
      toast.success(
        `${row.name}: ${result.changed.length} price${result.changed.length === 1 ? '' : 's'} changed.`,
      )
      await onSaved()
      onClose()
    },
    onError: async (failure) => {
      setConfirming(null)
      if (isAxiosError(failure) && failure.response?.status === 409) {
        toast.error('Prices changed since the page loaded. The list is reloaded: try again.')
        onClose()
        await onSaved()
        return
      }
      setError(getApiErrorMessage(failure, 'Could not save the prices.'))
    },
  })

  const onSave = (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    if (changes.length === 0) {
      setError('No price changed.')
      return
    }
    for (const change of changes) {
      const value = Number(change.price)
      if (!WHOLE_DOLLARS.test(change.price) || value < 1 || value > MAX_LIVE_PRICE) {
        setError(`${change.label}: enter whole dollars from 1 to ${MAX_LIVE_PRICE.toLocaleString('en-US')}.`)
        return
      }
    }
    setConfirming(changes)
  }

  const busy = saveMutation.isPending

  if (confirming) {
    return (
      <div className="admin-pricing__live-confirm" role="group" aria-labelledby={`live-confirm-${row.id}`}>
        <strong id={`live-confirm-${row.id}`}>Change prices for {row.name}?</strong>
        <ul className="admin-pricing__packages">
          {confirming.map((change) => (
            <li key={change.kind}>
              {change.label}: {shown(change.oldPrice)} → <strong>{shown(change.price)}</strong>
              {row.sale ? <> · {saleNote(Number(change.price), row.sale.percent)}</> : null}
            </li>
          ))}
        </ul>
        <p className="home-page__subtitle">The new prices are live on the store straight away.</p>
        {row.sale ? (
          <p className="home-page__subtitle">
            The model stays in “{row.sale.name}” at {row.sale.percent}% off the new price.
          </p>
        ) : null}
        <div className="admin-pricing__live-actions">
          <Button type="button" isLoading={busy} disabled={busy} onClick={() => saveMutation.mutate(confirming)}>
            Confirm
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirming(null)}>
            Back
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form className="admin-pricing__live-form" onSubmit={onSave} noValidate>
      <div className="admin-pricing__live-fields">
        {row.packages.map((item) => (
          <label key={item.kind} className="admin-pricing__live-field">
            <span>{item.label}</span>
            <span className="admin-pricing__percent">
              <span aria-hidden="true">$</span>
              <Input
                aria-label={`${item.label} price for ${row.name}`}
                inputMode="numeric"
                className="admin-pricing__number"
                value={draft[item.kind] ?? ''}
                onChange={(event) => {
                  setError(null)
                  setDraft((current) => ({ ...current, [item.kind]: event.target.value }))
                }}
              />
            </span>
          </label>
        ))}
      </div>
      {error ? <Alert variant="error" message={error} /> : null}
      <div className="admin-pricing__live-actions">
        <Button type="submit" disabled={changes.length === 0}>
          Save
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
