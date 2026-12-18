import { useState } from 'react'

import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

/** Asks where an address goes once its page is deleted; empty: nowhere (it answers 404). */
export function DeleteWithRedirect({ label, busy, onDelete, onCancel }: {
  label: string
  busy: boolean
  onDelete: (redirectTo: string) => void
  onCancel: () => void
}) {
  const [target, setTarget] = useState('/blog')
  return (
    <div className="seo-confirm" role="alertdialog" aria-label={`Delete ${label}`}>
      <p className="seo-confirm__text">Delete {label}? Send its address to another page so visitors and search engines are not lost (301):</p>
      <Input aria-label="Send the old address to" value={target} placeholder="Leave empty for no redirect" onChange={(event) => setTarget(event.target.value)} />
      <span className="seo-history__actions">
        <Button isLoading={busy} onClick={() => onDelete(target.trim())}>Delete</Button>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      </span>
    </div>
  )
}

/** A labelled text box or text area with its hint and error. */
export function Field({ id, label, value, error, hint, placeholder, prefix, multiline, onChange }: {
  id: string
  label: string
  value: string
  error?: string
  hint?: string
  placeholder?: string
  prefix?: string
  multiline?: boolean
  onChange: (value: string) => void
}) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className="seo-field">
      <label htmlFor={id} className="form-field__label">{label}</label>
      {multiline ? (
        <textarea id={id} className={`ui-input seo-field__textarea${error ? ' ui-input--error' : ''}`} rows={3} value={value}
          placeholder={placeholder} aria-describedby={describedBy} aria-invalid={Boolean(error)} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <span className={prefix ? 'seo-blog__prefixed' : undefined}>
          {prefix ? <span className="seo-blog__prefix">{prefix}</span> : null}
          <Input id={id} value={value} placeholder={placeholder} hasError={Boolean(error)} aria-describedby={describedBy}
            aria-invalid={Boolean(error)} onChange={(event) => onChange(event.target.value)} />
        </span>
      )}
      {hint ? <p id={`${id}-hint`} className="seo-field__hint">{hint}</p> : null}
      {error ? <p id={`${id}-error`} className="form-field__error" role="alert">{error}</p> : null}
    </div>
  )
}
