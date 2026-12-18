import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import type { FormEvent, KeyboardEvent, ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { getSeoPage, getSeoPageHistory, restoreSeoPageVersion, saveSeoPage } from '../../api/seoApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Input } from '../../components/ui/Input'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { SEO_PAGES } from '../../config/adminPaths'
import { getApiErrorMessage } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import type { SeoApiError, SeoPageDetail, SeoPageVersion, SeoTagValues } from '../../types/seo'
import { GooglePreview, SharePreview } from './SeoPreviews'
import { fixedPageName, loadPageDefaults, type SeoPageDefaults } from './seoPageDefaults'
import { SeoLibraryPicker } from './SeoLibraryPicker'
import '../../styles/seo-console.css'

const EMPTY: SeoTagValues = {
  title: '',
  description: '',
  keywords: [],
  og_title: '',
  og_description: '',
  og_image: '',
  og_image_alt: '',
  noindex: false,
  canonical_path: '',
}
const TITLE_GOAL = 60
const DESCRIPTION_GOAL = 155
const CONFIRM_WORD = 'noindex'

type FieldErrors = SeoApiError['errors']

function valuesOf(detail: SeoPageDetail | undefined): SeoTagValues {
  if (!detail?.override) return EMPTY
  const { updated_at: _at, updated_by_name: _by, ...values } = detail.override
  return { ...EMPTY, ...values }
}

function sameValues(a: SeoTagValues, b: SeoTagValues): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function apiError(error: unknown): SeoApiError | undefined {
  return isAxiosError<SeoApiError>(error) ? error.response?.data : undefined
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function absolute(origin: string, pathOrUrl: string): string {
  try {
    return new URL(pathOrUrl, `${origin}/`).toString()
  } catch {
    return pathOrUrl
  }
}

interface CounterProps { length: number; goal: number }

function Counter({ length, goal }: CounterProps) {
  return <span className={`seo-field__count${length > goal ? ' seo-field__count--over' : ''}`}>{length} / {goal}</span>
}

interface TagFieldProps {
  id: string
  label: string
  hint?: ReactNode
  value: string
  placeholder?: string
  goal?: number
  multiline?: boolean
  error?: string
  onChange: (value: string) => void
}

/** One text tag with its counter, built-in text as the placeholder, and "Reset to default". */
function TagField({ id, label, hint, value, placeholder, goal, multiline, error, onChange }: TagFieldProps) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className="seo-field">
      <div className="seo-field__head">
        <label htmlFor={id} className="form-field__label">{label}</label>
        <span className="seo-field__tools">
          {goal ? <Counter length={(value || placeholder || '').length} goal={goal} /> : null}
          {value ? <button type="button" className="seo-field__reset" onClick={() => onChange('')}>Reset to default</button> : null}
        </span>
      </div>
      {multiline ? (
        <textarea id={id} className={`ui-input seo-field__textarea${error ? ' ui-input--error' : ''}`} rows={3} value={value}
          placeholder={placeholder} aria-describedby={describedBy} aria-invalid={Boolean(error)} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <Input id={id} value={value} placeholder={placeholder} hasError={Boolean(error)} aria-describedby={describedBy}
          aria-invalid={Boolean(error)} onChange={(event) => onChange(event.target.value)} />
      )}
      {hint ? <p id={`${id}-hint`} className="seo-field__hint">{hint}</p> : null}
      {error ? <p id={`${id}-error`} className="form-field__error" role="alert">{error}</p> : null}
    </div>
  )
}

interface KeywordsFieldProps {
  value: string[]
  placeholder: string[]
  error?: string
  onChange: (value: string[]) => void
}

/** Keywords as chips: Enter or a comma adds one, × removes it. No duplicates, whatever the case. */
function KeywordsField({ value, placeholder, error, onChange }: KeywordsFieldProps) {
  const [draft, setDraft] = useState('')
  const add = (raw: string) => {
    const words = raw.split(',').map((word) => word.trim()).filter(Boolean)
    const next = [...value]
    for (const word of words) {
      if (!next.some((item) => item.toLowerCase() === word.toLowerCase())) next.push(word)
    }
    onChange(next)
    setDraft('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      add(draft)
    } else if (event.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1))
    }
  }
  return (
    <div className="seo-field">
      <div className="seo-field__head">
        <label htmlFor="seo-keywords" className="form-field__label">Keywords</label>
        {value.length ? <button type="button" className="seo-field__reset" onClick={() => onChange([])}>Reset to default</button> : null}
      </div>
      <div className={`seo-chips${error ? ' seo-chips--error' : ''}`}>
        {value.map((word) => (
          <span key={word} className="seo-chip">
            {word}
            <button type="button" aria-label={`Remove ${word}`} onClick={() => onChange(value.filter((item) => item !== word))}>×</button>
          </span>
        ))}
        <input id="seo-keywords" className="seo-chips__input" value={draft} aria-describedby="seo-keywords-hint"
          placeholder={value.length ? '' : placeholder.join(', ') || 'Type a keyword and press Enter'}
          onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} onBlur={() => draft.trim() && add(draft)} />
      </div>
      <p id="seo-keywords-hint" className="seo-field__hint">Press Enter or type a comma after each keyword.</p>
      {error ? <p className="form-field__error" role="alert">{error}</p> : null}
    </div>
  )
}

interface HistoryProps {
  path: string
  onRestore: (version: SeoPageVersion) => void
  restoring: string | null
}

function summary(values: SeoTagValues): string {
  const set = [
    values.title && 'title',
    values.description && 'description',
    values.keywords?.length && 'keywords',
    (values.og_title || values.og_description || values.og_image || values.og_image_alt) && 'sharing',
    values.noindex && 'noindex',
    values.canonical_path && `canonical ${values.canonical_path}`,
  ].filter(Boolean)
  return set.length ? `Set: ${set.join(', ')}` : 'Everything back to the built-in text'
}

function PageHistory({ path, onRestore, restoring }: HistoryProps) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const historyQuery = useQuery({ queryKey: ['seo', 'page-history', path], queryFn: () => getSeoPageHistory(path) })
  if (historyQuery.isLoading) return <p className="seo-field__hint">Loading history…</p>
  if (historyQuery.isError) return <ErrorState title="Could not load the history" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
  const versions = historyQuery.data ?? []
  if (!versions.length) return <p className="seo-field__hint">No saves yet. Every save will be listed here, and any of them can be put back.</p>
  return (
    <ol className="seo-history">
      {versions.map((version, index) => (
        <li key={version.id} className="seo-history__item">
          <div>
            <strong>{formatWhen(version.created_at)}</strong>
            <span className="seo-history__who">
              {version.action === 'restore' ? 'Restored' : 'Saved'}{version.saved_by_name ? ` by ${version.saved_by_name}` : ''}
              {index === 0 ? ' · current' : ''}
            </span>
            <span className="seo-history__what">{summary(version.values)}</span>
          </div>
          {index === 0 ? null : confirming === version.id ? (
            <span className="seo-history__actions">
              <Button variant="primary" isLoading={restoring === version.id} onClick={() => { onRestore(version); setConfirming(null) }}>Confirm restore</Button>
              <Button variant="secondary" onClick={() => setConfirming(null)}>Cancel</Button>
            </span>
          ) : (
            <Button variant="secondary" onClick={() => setConfirming(version.id)}>Restore</Button>
          )}
        </li>
      ))}
    </ol>
  )
}

interface EditorProps {
  detail: SeoPageDetail
  defaults: SeoPageDefaults | undefined
}

function PageTagsEditor({ detail, defaults }: EditorProps) {
  const queryClient = useQueryClient()
  const path = detail.page.path
  const saved = valuesOf(detail)
  const [form, setForm] = useState<SeoTagValues>(saved)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const dirty = !sameValues(form, saved)
  const needsConfirm = detail.key_page && form.noindex && !saved.noindex
  const set = <K extends keyof SeoTagValues>(key: K, value: SeoTagValues[K]) => setForm((current) => ({ ...current, [key]: value }))

  const settle = async (next: SeoPageDetail, message: string) => {
    queryClient.setQueryData(['seo', 'page', path], next)
    setForm(valuesOf(next))
    setErrors({})
    setFormError(null)
    setConfirmText('')
    toast.success(next.changed === false ? 'Nothing changed.' : message)
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['seo', 'page-history', path] }),
      queryClient.invalidateQueries({ queryKey: ['seo', 'pages'] }),
    ])
  }
  const fail = (error: unknown, fallback: string) => {
    const body = apiError(error)
    setErrors(body?.errors ?? {})
    setFormError(body?.errors && Object.keys(body.errors).length ? 'Please check the fields marked below.' : getApiErrorMessage(error, fallback))
  }

  const saveMutation = useMutation({
    mutationFn: () => saveSeoPage({ ...form, path, ...(needsConfirm ? { confirm_noindex: confirmText } : {}) }),
    onSuccess: (next) => settle(next, 'Saved. The live page shows the change within a few seconds.'),
    onError: (error) => fail(error, 'Could not save the page tags.'),
  })
  const restoreMutation = useMutation({
    mutationFn: (version: SeoPageVersion) => restoreSeoPageVersion(version.id, confirmText || undefined),
    onSuccess: (next) => settle(next, 'Restored. The live page shows it within a few seconds.'),
    onError: (error) => fail(error, 'Could not restore that version.'),
  })

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    saveMutation.mutate()
  }

  const origin = detail.site_origin
  const host = (() => { try { return new URL(origin).host } catch { return origin } })()
  const title = form.title || defaults?.title || ''
  const description = form.description || defaults?.description || ''
  const shareImage = form.og_image || defaults?.image || ''
  const canonicalShown = form.canonical_path ? absolute(origin, form.canonical_path) : absolute(origin, path)

  return (
    <form className="seo-editor" onSubmit={onSubmit} noValidate>
      <div className="seo-editor__main">
        {formError ? <Alert variant="error" message={formError} /> : null}

        <section className="seo-section" aria-labelledby="seo-search-heading">
          <h2 id="seo-search-heading" className="seo-section__title">Search</h2>
          <TagField id="seo-title" label="SEO title" goal={TITLE_GOAL} value={form.title} placeholder={defaults?.title}
            error={errors?.title} onChange={(value) => set('title', value)}
            hint="Shown as the blue link in Google. About 60 characters fit; the rest is cut." />
          <TagField id="seo-description" label="Meta description" goal={DESCRIPTION_GOAL} multiline value={form.description}
            placeholder={defaults?.description} error={errors?.description} onChange={(value) => set('description', value)}
            hint="The text under the link in Google. About 155 characters fit." />
          <KeywordsField value={form.keywords} placeholder={defaults?.keywords ?? []} error={errors?.keywords} onChange={(value) => set('keywords', value)} />
        </section>

        <section className="seo-section" aria-labelledby="seo-share-heading">
          <h2 id="seo-share-heading" className="seo-section__title">Sharing</h2>
          <TagField id="seo-og-title" label="Share title" value={form.og_title} placeholder={form.title || defaults?.ogTitle}
            error={errors?.og_title} onChange={(value) => set('og_title', value)} />
          <TagField id="seo-og-description" label="Share description" multiline value={form.og_description}
            placeholder={form.description || defaults?.ogDescription} error={errors?.og_description} onChange={(value) => set('og_description', value)} />
          <TagField id="seo-og-image" label="Share image address" value={form.og_image} placeholder={defaults?.image}
            error={errors?.og_image} onChange={(value) => set('og_image', value)}
            hint="A picture 1200 × 630 pixels: a full https:// address, or one on this site starting with /." />
          <SeoLibraryPicker onPick={(image) => setForm((current) => ({
            ...current,
            og_image: image.file_url,
            // The library's alt text comes along unless this page already has its own.
            og_image_alt: current.og_image_alt || image.alt_text,
          }))} />
          <TagField id="seo-og-image-alt" label="Share image alt text" value={form.og_image_alt} placeholder={form.og_image ? '' : defaults?.imageAlt}
            error={errors?.og_image_alt} onChange={(value) => set('og_image_alt', value)}
            hint="Describes the picture for people who cannot see it." />
        </section>

        <section className="seo-section" aria-labelledby="seo-index-heading">
          <h2 id="seo-index-heading" className="seo-section__title">Indexing</h2>
          <label className="seo-switch">
            <input type="checkbox" checked={form.noindex} onChange={(event) => set('noindex', event.target.checked)} />
            <span>
              <strong>Noindex</strong>: ask search engines not to list this page. It also leaves the sitemap.
            </span>
          </label>
          {errors?.noindex ? <p className="form-field__error" role="alert">{errors.noindex}</p> : null}
          {defaults?.hiddenByCode && !form.noindex ? (
            <p className="seo-field__hint">The site already keeps this page out of search by itself (for example, it has too little on it yet).</p>
          ) : null}
          {needsConfirm ? (
            <div className="seo-confirm">
              <label htmlFor="seo-confirm-noindex" className="form-field__label">
                This page brings most visitors from search. Type “{CONFIRM_WORD}” to confirm.
              </label>
              <Input id="seo-confirm-noindex" value={confirmText} autoComplete="off" onChange={(event) => setConfirmText(event.target.value)} />
            </div>
          ) : null}
          <TagField id="seo-canonical" label="Canonical URL" value={form.canonical_path} placeholder={absolute(origin, path)}
            error={errors?.canonical_path} onChange={(value) => set('canonical_path', value)}
            hint={<>Leave empty for this page’s own address. To name another page as the original, give its address on {host}, for example {absolute(origin, '/3d-models')}.</>} />
        </section>

        <div className="seo-editor__actions">
          <Button type="submit" isLoading={saveMutation.isPending} disabled={!dirty || (needsConfirm && confirmText.trim().toLowerCase() !== CONFIRM_WORD)}>Save</Button>
          <Button variant="secondary" disabled={sameValues(form, EMPTY)} onClick={() => setForm(EMPTY)}>Reset all to default</Button>
          {dirty ? <span className="seo-editor__dirty">Unsaved changes</span> : null}
        </div>
      </div>

      <aside className="seo-editor__side">
        <GooglePreview url={canonicalShown} title={title} description={description} noindex={form.noindex} />
        <SharePreview host={host} title={form.og_title || form.title || defaults?.ogTitle || title}
          description={form.og_description || form.description || defaults?.ogDescription || description}
          image={shareImage ? absolute(origin, shareImage) : ''} imageAlt={form.og_image_alt || defaults?.imageAlt || ''} />
        <p className="seo-field__hint">Structured data for Google (JSON-LD) updates by itself from these fields when you save.</p>
        <section className="seo-section" aria-labelledby="seo-history-heading">
          <h2 id="seo-history-heading" className="seo-section__title">History</h2>
          <PageHistory path={path} restoring={restoreMutation.isPending ? restoreMutation.variables?.id ?? null : null}
            onRestore={(version) => restoreMutation.mutate(version)} />
        </section>
      </aside>
    </form>
  )
}

/** One page's tags: search, sharing, indexing and canonical, with previews and history. */
export function SeoPageEditPage() {
  const [params] = useSearchParams()
  const path = params.get('path') ?? ''
  const detailQuery = useQuery({ queryKey: ['seo', 'page', path], queryFn: () => getSeoPage(path), enabled: Boolean(path) })
  const defaultsQuery = useQuery({ queryKey: ['seo', 'page-defaults', path], queryFn: () => loadPageDefaults(path), enabled: Boolean(path), retry: false })
  const detail = detailQuery.data
  const name = detail ? fixedPageName(detail.page.path) ?? detail.page.name : 'Page'

  return (
    <AdminPageShell
      titleId="seo-page-title"
      eyebrow="SEO console · Page tags"
      title={name}
      subtitle={detail ? (
        <>
          <a href={absolute(detail.site_origin, detail.page.path)} target="_blank" rel="noreferrer">{detail.page.path}</a>
          {' · '}{detail.page.group}
          {detail.override ? ` · last saved ${formatWhen(detail.override.updated_at)}${detail.override.updated_by_name ? ` by ${detail.override.updated_by_name}` : ''}` : ' · built-in text'}
        </>
      ) : undefined}
    >
      <p className="seo-back"><Link to={SEO_PAGES}>← All pages</Link></p>
      {!path ? (
        <Alert variant="error" message="Choose a page from the list." />
      ) : detailQuery.isLoading ? (
        <TableSkeleton label="Loading the page..." />
      ) : detailQuery.isError ? (
        <ErrorState title="Could not open this page" error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
      ) : detail ? (
        // Keyed by the saved state, so a save, a restore or another page starts from fresh values.
        <PageTagsEditor key={`${detail.page.path}:${detail.override?.updated_at ?? 'none'}`} detail={detail} defaults={defaultsQuery.data} />
      ) : null}
    </AdminPageShell>
  )
}
