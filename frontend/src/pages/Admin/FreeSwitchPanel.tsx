import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { makeModelsFree, makeModelsPaid } from '../../api/pricingApi'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { getApiErrorMessage } from '../../lib/apiError'
import { formatIst, istInputToIso } from '../../lib/saleTime'
import { toast } from '../../lib/toast'
import type { PricingRow } from '../../types/pricing'

/** The word typed to confirm making a model free. */
export const FREE_CONFIRM_WORD = 'FREE'

/** "Free since 20 Dec 2026, 00:00 IST" / "Free from …" for a model made free, else null. */
export function freeStatusLabel(row: Pick<PricingRow, 'free_from' | 'made_free'>): string | null {
  if (!row.free_from) return null
  return `${row.made_free ? 'Free since' : 'Free from'} ${formatIst(row.free_from)}`
}

type Props = {
  row: PricingRow
  onClose: () => void
  onSaved: () => Promise<void> | void
}

/** Make one live paid model free (now or from a later IST time), or make it paid again. */
export function FreeSwitchPanel({ row, onClose, onSaved }: Props) {
  return row.free_from ? (
    <MakePaidPanel row={row} onClose={onClose} onSaved={onSaved} />
  ) : (
    <MakeFreePanel row={row} onClose={onClose} onSaved={onSaved} />
  )
}

function MakeFreePanel({ row, onClose, onSaved }: Props) {
  const [when, setWhen] = useState<'now' | 'later'>('now')
  const [startsAt, setStartsAt] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (freeFrom: string | undefined) =>
      makeModelsFree({ product_ids: [row.id], ...(freeFrom ? { free_from: freeFrom } : {}) }),
    onSuccess: async (result) => {
      const later = new Date(result.free_from).getTime() > Date.now() + 60_000
      toast.success(later ? `${row.name} is free from ${formatIst(result.free_from)}.` : `${row.name} is free now.`)
      await onSaved()
      onClose()
    },
    onError: (failure) => setError(getApiErrorMessage(failure, 'Could not make the model free.')),
  })

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    let freeFrom: string | undefined
    if (when === 'later') {
      const iso = istInputToIso(startsAt)
      if (!iso) {
        setError('Pick the date and time it becomes free (IST).')
        return
      }
      if (new Date(iso).getTime() <= Date.now()) {
        setError('Pick a time that has not passed, or choose Now.')
        return
      }
      freeFrom = iso
    }
    if (confirm.trim().toUpperCase() !== FREE_CONFIRM_WORD) {
      setError(`Type ${FREE_CONFIRM_WORD} to confirm.`)
      return
    }
    mutation.mutate(freeFrom)
  }

  const busy = mutation.isPending
  const name = `free-when-${row.id}`
  return (
    <form className="admin-pricing__live-form" onSubmit={onSubmit} noValidate aria-label={`Make ${row.name} free`}>
      <strong>Make {row.name} free?</strong>
      <p className="home-page__subtitle">
        Anyone can download it without paying or signing in until you make it paid again. Its
        prices are kept for then.
      </p>
      {row.sale ? (
        <p className="home-page__subtitle">It leaves the sale “{row.sale.name}” now.</p>
      ) : null}
      <fieldset className="admin-pricing__free-when">
        <legend>When</legend>
        <label>
          <input type="radio" name={name} checked={when === 'now'} onChange={() => setWhen('now')} /> Now
        </label>
        <label>
          <input type="radio" name={name} checked={when === 'later'} onChange={() => setWhen('later')} /> From a
          date and time (IST)
        </label>
        {when === 'later' ? (
          <Input
            type="datetime-local"
            aria-label={`Free from (IST) for ${row.name}`}
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
          />
        ) : null}
      </fieldset>
      <label className="admin-pricing__live-field">
        <span>Type {FREE_CONFIRM_WORD} to confirm</span>
        <Input
          aria-label={`Type ${FREE_CONFIRM_WORD} to confirm for ${row.name}`}
          value={confirm}
          autoComplete="off"
          onChange={(event) => setConfirm(event.target.value)}
        />
      </label>
      {error ? <Alert variant="error" message={error} /> : null}
      <div className="admin-pricing__live-actions">
        <Button type="submit" isLoading={busy} disabled={busy}>
          Make free
        </Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function MakePaidPanel({ row, onClose, onSaved }: Props) {
  const [error, setError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: () => makeModelsPaid([row.id]),
    onSuccess: async () => {
      toast.success(row.made_free ? `${row.name} is paid again.` : `${row.name} stays paid.`)
      await onSaved()
      onClose()
    },
    onError: (failure) => setError(getApiErrorMessage(failure, 'Could not make the model paid.')),
  })
  const busy = mutation.isPending
  const price = `$${row.buyer_pays}`
  return (
    <div className="admin-pricing__live-confirm" role="group" aria-labelledby={`paid-confirm-${row.id}`}>
      <strong id={`paid-confirm-${row.id}`}>
        {row.made_free ? `Make ${row.name} paid again?` : `Cancel the free date of ${row.name}?`}
      </strong>
      <p className="home-page__subtitle">
        {row.made_free
          ? `Buyers pay ${price} again from now. It does not go back into a sale.`
          : `It stays paid at ${price}.`}
      </p>
      {error ? <Alert variant="error" message={error} /> : null}
      <div className="admin-pricing__live-actions">
        <Button type="button" isLoading={busy} disabled={busy} onClick={() => mutation.mutate()}>
          {row.made_free ? 'Make paid' : 'Cancel free date'}
        </Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          Back
        </Button>
      </div>
    </div>
  )
}
