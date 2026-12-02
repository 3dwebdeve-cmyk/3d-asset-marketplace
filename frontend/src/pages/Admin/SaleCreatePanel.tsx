import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import type { FormEvent } from 'react'

import { createSale, previewSale } from '../../api/salesApi'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { getApiErrorMessage } from '../../lib/apiError'
import { formatIst, istInputToIso, isoToIstInput } from '../../lib/saleTime'
import { toast } from '../../lib/toast'
import type { PricingRow } from '../../types/pricing'
import {
  CONFIRM_ABOVE_PERCENT,
  MAX_SALE_PERCENT,
  type SaleJoinResult,
  type SalePreview,
} from '../../types/sales'
import { SaleModelPicker } from './SaleModelPicker'

type Fields = { name: string; percent: string; startsAt: string; endsAt: string; confirm: string }

/** Checks the boxes before asking the server; returns the request parts or the first problem. */
function checkFields(fields: Fields, count: number) {
  const name = fields.name.trim()
  if (name.length < 2) return 'Enter the sale name.'
  if (!/^\d+$/.test(fields.percent.trim())) return 'Enter the percent off as a whole number.'
  const percent = Number(fields.percent)
  if (percent < 1 || percent > MAX_SALE_PERCENT) return `The percent off is from 1 to ${MAX_SALE_PERCENT}.`
  const startsAt = istInputToIso(fields.startsAt)
  const endsAt = istInputToIso(fields.endsAt)
  if (!startsAt) return 'Pick the start date and time.'
  if (!endsAt) return 'Pick the end date and time.'
  if (new Date(endsAt) <= new Date(startsAt)) return 'The end must be after the start.'
  if (new Date(endsAt) <= new Date()) return 'The end must be in the future.'
  if (percent > CONFIRM_ABOVE_PERCENT && fields.confirm.trim() !== String(percent)) {
    return `Over ${CONFIRM_ABOVE_PERCENT}% off: type the percent again to confirm.`
  }
  if (count === 0) return 'Tick at least one model.'
  return { name, percent, startsAt, endsAt }
}

function nowInIst(): string {
  return isoToIstInput(new Date().toISOString())
}

/** New sale: tick live models, name, percent, start and end (IST), Preview, then Create. */
export function SaleCreatePanel({ onCreated }: { onCreated: (result: SaleJoinResult) => void }) {
  const queryClient = useQueryClient()
  const [fields, setFields] = useState<Fields>(() => ({
    name: '',
    percent: '',
    startsAt: nowInIst(),
    endsAt: '',
    confirm: '',
  }))
  const [selected, setSelected] = useState<Map<string, PricingRow>>(() => new Map())
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ percent: number; ids: string[]; result: SalePreview } | null>(null)
  const [confirming, setConfirming] = useState(false)

  const clearPreview = () => {
    setPreview(null)
    setConfirming(false)
  }
  const setField = (key: keyof Fields, value: string) => {
    setFields((current) => ({ ...current, [key]: value }))
    setError(null)
    // The prices depend on the percent only; the name and the times are sent on create.
    if (key === 'percent') clearPreview()
  }

  const previewMutation = useMutation({
    mutationFn: (body: { product_ids: string[]; percent: number }) => previewSale(body),
    onSuccess: (result, body) => setPreview({ percent: body.percent, ids: body.product_ids, result }),
    onError: (failure) => setError(getApiErrorMessage(failure, 'Could not preview the sale.')),
  })

  const createMutation = useMutation({
    mutationFn: () => {
      const checked = checkFields(fields, selected.size)
      if (typeof checked === 'string' || !preview) throw new Error(typeof checked === 'string' ? checked : 'Preview first.')
      return createSale({
        name: checked.name,
        percent: checked.percent,
        starts_at: checked.startsAt,
        ends_at: checked.endsAt,
        product_ids: preview.ids,
        preview_token: preview.result.preview_token,
        confirm_percent: checked.percent > CONFIRM_ABOVE_PERCENT ? fields.confirm.trim() : undefined,
      })
    },
    onSuccess: async (result) => {
      toast.success(`“${result.sale.name}” created with ${result.added.length} model${result.added.length === 1 ? '' : 's'}.`)
      await queryClient.invalidateQueries({ queryKey: ['admin', 'sales'] })
      await queryClient.invalidateQueries({ queryKey: ['admin', 'pricing'] })
      onCreated(result)
    },
    onError: (failure) => {
      setConfirming(false)
      if (isAxiosError(failure) && failure.response?.status === 409) {
        setPreview(null)
        setError('Prices or sales changed since the preview. Preview again.')
        return
      }
      setError(getApiErrorMessage(failure, 'Could not create the sale.'))
    },
  })

  const onPreview = (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const checked = checkFields(fields, selected.size)
    if (typeof checked === 'string') {
      setError(checked)
      return
    }
    previewMutation.mutate({ product_ids: [...selected.keys()], percent: checked.percent })
  }

  const percentNumber = Number(fields.percent)
  const needsConfirm = /^\d+$/.test(fields.percent.trim()) && percentNumber > CONFIRM_ABOVE_PERCENT
  const summary = preview?.result.summary
  const startIso = istInputToIso(fields.startsAt)
  const endIso = istInputToIso(fields.endsAt)
  const busy = previewMutation.isPending || createMutation.isPending

  return (
    <section className="admin-sales__panel" aria-labelledby="new-sale-title">
      <h2 id="new-sale-title">New sale</h2>
      <form className="admin-sales__form" onSubmit={onPreview} noValidate>
        <FormField id="sale-name" label="Sale name">
          <Input
            id="sale-name"
            placeholder="Christmas Sale"
            maxLength={80}
            value={fields.name}
            onChange={(event) => setField('name', event.target.value)}
          />
        </FormField>
        <FormField id="sale-percent" label="Percent off">
          <span className="admin-pricing__percent">
            <Input
              id="sale-percent"
              inputMode="numeric"
              className="admin-pricing__number"
              value={fields.percent}
              onChange={(event) => setField('percent', event.target.value)}
            />
            <span aria-hidden="true">%</span>
          </span>
        </FormField>
        <FormField id="sale-start" label="Starts (IST)">
          <Input
            id="sale-start"
            type="datetime-local"
            value={fields.startsAt}
            onChange={(event) => setField('startsAt', event.target.value)}
          />
        </FormField>
        <FormField id="sale-end" label="Ends (IST)">
          <Input
            id="sale-end"
            type="datetime-local"
            value={fields.endsAt}
            onChange={(event) => setField('endsAt', event.target.value)}
          />
        </FormField>
        {needsConfirm ? (
          <FormField id="sale-confirm" label={`Over ${CONFIRM_ABOVE_PERCENT}% off: type ${percentNumber} again`}>
            <Input
              id="sale-confirm"
              inputMode="numeric"
              className="admin-pricing__number"
              value={fields.confirm}
              onChange={(event) => setField('confirm', event.target.value)}
            />
          </FormField>
        ) : null}
        <p className="home-page__subtitle admin-sales__hint">
          A start in the past starts the sale now. Sale prices round to whole dollars.
        </p>
        <h3>Models</h3>
        <SaleModelPicker
          idPrefix="new-sale"
          selected={selected}
          onChange={(next) => { setSelected(next); setError(null); clearPreview() }}
        />
        {error ? <Alert variant="error" message={error} /> : null}
        <div className="admin-sales__actions">
          <Button type="submit" variant="secondary" isLoading={previewMutation.isPending} disabled={busy}>
            Preview sale prices ({selected.size})
          </Button>
        </div>
      </form>

      {preview && summary ? (
        <section className="admin-pricing__preview" aria-labelledby="sale-preview-title">
          <h3 id="sale-preview-title">
            {summary.ok} of {summary.models} model{summary.models === 1 ? '' : 's'} can join at {summary.percent}% off
          </h3>
          <table className="admin-table admin-pricing__table">
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Prices → sale prices</th>
              </tr>
            </thead>
            <tbody>
              {preview.result.rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.name}
                    <div className="home-page__subtitle">{row.sku ?? '—'}</div>
                  </td>
                  <td>
                    {row.error ? (
                      <p className="admin-pricing__row-error">{row.error}</p>
                    ) : (
                      <ul className="admin-pricing__packages">
                        {row.packages.map((item) => (
                          <li key={item.kind}>
                            {item.label}: ${item.price}{' '}
                            {item.sale_price ? (
                              <strong className="admin-pricing__new-price">→ ${item.sale_price}</strong>
                            ) : (
                              <span className="home-page__subtitle">(no discount after rounding)</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {confirming ? (
            <div className="admin-sales__confirm" role="group" aria-labelledby="sale-confirm-title">
              <strong id="sale-confirm-title">Create “{fields.name.trim()}”?</strong>
              <p>
                {summary.percent}% off {summary.ok} model{summary.ok === 1 ? '' : 's'}
                {startIso && endIso ? `, ${formatIst(startIso)} → ${formatIst(endIso)}` : ''}.
                {summary.errors > 0 ? ` ${summary.errors} model${summary.errors === 1 ? '' : 's'} cannot join and will be left out.` : ''}
              </p>
              <p className="home-page__subtitle">Buyers see the sale prices on the store from the start time.</p>
              <div className="admin-sales__actions">
                <Button type="button" isLoading={createMutation.isPending} disabled={busy} onClick={() => createMutation.mutate()}>
                  Confirm
                </Button>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
                  Back
                </Button>
              </div>
            </div>
          ) : (
            <div className="admin-sales__actions">
              <Button
                type="button"
                disabled={busy || summary.ok === 0}
                onClick={() => {
                  const checked = checkFields(fields, selected.size)
                  if (typeof checked === 'string') {
                    setError(checked)
                    return
                  }
                  setConfirming(true)
                }}
              >
                Create sale
              </Button>
            </div>
          )}
        </section>
      ) : null}
    </section>
  )
}
