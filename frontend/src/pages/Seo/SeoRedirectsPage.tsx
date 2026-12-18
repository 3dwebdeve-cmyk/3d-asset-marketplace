import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'

import {
  createSeoRedirect,
  deleteSeoRedirect,
  listSeoRedirectHistory,
  listSeoRedirects,
  restoreSeoRedirectVersion,
  updateSeoRedirect,
} from '../../api/seoApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Input } from '../../components/ui/Input'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { getApiErrorMessage } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import type { SeoRedirect, SeoRedirectErrors, SeoRedirectFilter, SeoRedirectPayload, SeoRedirectVersion } from '../../types/seo'
import '../../styles/seo-console.css'

const PAGE_SIZE = 25
const FILTERS: { value: SeoRedirectFilter; label: string }[] = [
  { value: '', label: 'All rules' },
  { value: 'active', label: 'On' },
  { value: 'inactive', label: 'Off' },
  { value: 'unused', label: 'Never used' },
]
const SAVED = 'Saved. The redirect works within a few seconds.'

const ACTION_LABELS: Record<SeoRedirectVersion['action'], string> = {
  create: 'Added',
  update: 'Changed',
  delete: 'Deleted',
  restore: 'Restored',
  follow: 'Moved on to skip a chain',
}

function formatWhen(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''
}

function errorBody(error: unknown): SeoRedirectErrors | undefined {
  return isAxiosError<SeoRedirectErrors>(error) ? error.response?.data : undefined
}

interface FormState {
  id: string | null
  from_path: string
  to_path: string
  is_active: boolean
}

const EMPTY_FORM: FormState = { id: null, from_path: '', to_path: '', is_active: true }

/** Adding or changing one rule. A rule for a page that works today asks once more before saving. */
function RedirectForm({ initial, onDone }: { initial: FormState; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<SeoRedirectErrors['errors']>({})
  const [message, setMessage] = useState<string | null>(null)
  const [livePageWarning, setLivePageWarning] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (confirmLivePage: boolean) => {
      const payload: SeoRedirectPayload = {
        from_path: form.from_path,
        to_path: form.to_path,
        is_active: form.is_active,
        ...(confirmLivePage ? { confirm_live_page: true } : {}),
      }
      return form.id ? updateSeoRedirect(form.id, payload) : createSeoRedirect(payload)
    },
    onSuccess: async (rule) => {
      toast.success(rule.changed === false ? 'Nothing changed.' : SAVED)
      await queryClient.invalidateQueries({ queryKey: ['seo', 'redirects'] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'redirect-history'] })
      onDone()
    },
    onError: (error) => {
      const body = errorBody(error)
      if (body?.code === 'live_page') {
        setErrors({})
        setMessage(null)
        setLivePageWarning(body.errors?.from_path ?? 'This page works today.')
        return
      }
      setLivePageWarning(null)
      setErrors(body?.errors ?? {})
      setMessage(body?.errors && Object.keys(body.errors).length ? null : getApiErrorMessage(error, 'Could not save the redirect.'))
    },
  })

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    setLivePageWarning(null)
    mutation.mutate(false)
  }

  return (
    <form className="seo-section seo-redirect-form" onSubmit={onSubmit} noValidate aria-labelledby="seo-redirect-form-title">
      <h2 id="seo-redirect-form-title" className="seo-section__title">{form.id ? 'Change redirect' : 'Add a redirect'}</h2>
      {message ? <Alert variant="error" message={message} /> : null}
      <div className="seo-redirect-form__row">
        <div className="seo-field">
          <label htmlFor="seo-redirect-from" className="form-field__label">From (old address)</label>
          <Input id="seo-redirect-from" value={form.from_path} placeholder="/old-page" hasError={Boolean(errors?.from_path)}
            onChange={(event) => { setForm({ ...form, from_path: event.target.value }); setLivePageWarning(null) }} />
          {errors?.from_path ? <p className="form-field__error" role="alert">{errors.from_path}</p> : null}
        </div>
        <span className="seo-redirect-form__arrow" aria-hidden="true">→</span>
        <div className="seo-field">
          <label htmlFor="seo-redirect-to" className="form-field__label">To (new address)</label>
          <Input id="seo-redirect-to" value={form.to_path} placeholder="/new-page" hasError={Boolean(errors?.to_path)}
            onChange={(event) => setForm({ ...form, to_path: event.target.value })} />
          {errors?.to_path ? <p className="form-field__error" role="alert">{errors.to_path}</p> : null}
        </div>
      </div>
      <p className="seo-field__hint">Addresses on this site, such as /old-page, or the full address. Visitors and search engines asking for the old address are sent to the new one (301).</p>
      <label className="seo-switch">
        <input type="checkbox" checked={form.is_active} onChange={(event) => setForm({ ...form, is_active: event.target.checked })} />
        <span><strong>On</strong>: the rule works. Switch it off to keep it without using it.</span>
      </label>
      {livePageWarning ? (
        <div className="seo-confirm" role="alert">
          <p className="seo-confirm__text">{livePageWarning}</p>
          <span className="seo-history__actions">
            <Button isLoading={mutation.isPending} onClick={() => mutation.mutate(true)}>Save anyway</Button>
            <Button variant="secondary" onClick={() => setLivePageWarning(null)}>Cancel</Button>
          </span>
        </div>
      ) : null}
      <div className="seo-editor__actions">
        <Button type="submit" isLoading={mutation.isPending && !livePageWarning}>{form.id ? 'Save changes' : 'Add redirect'}</Button>
        <Button variant="secondary" onClick={onDone}>{form.id ? 'Cancel' : 'Clear'}</Button>
      </div>
    </form>
  )
}

function RedirectHistory() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [livePage, setLivePage] = useState<{ id: string; text: string } | null>(null)
  const historyQuery = useQuery({
    queryKey: ['seo', 'redirect-history', page],
    queryFn: () => listSeoRedirectHistory(page),
    placeholderData: keepPreviousData,
  })
  const restore = useMutation({
    mutationFn: ({ id, confirm }: { id: string; confirm: boolean }) => restoreSeoRedirectVersion(id, confirm),
    onSuccess: async (rule) => {
      setLivePage(null)
      setConfirming(null)
      toast.success(rule.changed === false ? 'Nothing changed.' : 'Restored. The redirect works within a few seconds.')
      await queryClient.invalidateQueries({ queryKey: ['seo', 'redirects'] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'redirect-history'] })
    },
    onError: (error, variables) => {
      const body = errorBody(error)
      if (body?.code === 'live_page') {
        setLivePage({ id: variables.id, text: body.errors?.from_path ?? 'This page works today.' })
        return
      }
      const fieldMessage = body?.errors ? Object.values(body.errors)[0] : undefined
      toast.error(fieldMessage ?? getApiErrorMessage(error, 'Could not restore that version.'))
    },
  })

  if (historyQuery.isLoading) return <p className="seo-field__hint">Loading history…</p>
  if (historyQuery.isError) return <ErrorState title="Could not load the history" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
  const data = historyQuery.data
  if (!data?.results.length) return <p className="seo-field__hint">No changes yet. Every change will be listed here, and any of them can be put back.</p>
  return (
    <>
      <ol className="seo-history">
        {data.results.map((version) => (
          <li key={version.id} className="seo-history__item">
            <div>
              <strong>{ACTION_LABELS[version.action]}: {version.values.from_path} → {version.values.to_path}</strong>
              <span className="seo-history__who">
                {formatWhen(version.created_at)}{version.saved_by_name ? ` by ${version.saved_by_name}` : ''}
                {version.values.is_active ? '' : ' · off'}
              </span>
              {livePage?.id === version.id ? <span className="seo-history__what" role="alert">{livePage.text}</span> : null}
            </div>
            {livePage?.id === version.id ? (
              <span className="seo-history__actions">
                <Button isLoading={restore.isPending} onClick={() => restore.mutate({ id: version.id, confirm: true })}>Restore anyway</Button>
                <Button variant="secondary" onClick={() => setLivePage(null)}>Cancel</Button>
              </span>
            ) : confirming === version.id ? (
              <span className="seo-history__actions">
                <Button isLoading={restore.isPending} onClick={() => restore.mutate({ id: version.id, confirm: false })}>Confirm restore</Button>
                <Button variant="secondary" onClick={() => setConfirming(null)}>Cancel</Button>
              </span>
            ) : (
              <Button variant="secondary" onClick={() => setConfirming(version.id)}>Restore</Button>
            )}
          </li>
        ))}
      </ol>
      <Pagination page={page} totalPages={Math.ceil(data.count / 50)} onPageChange={setPage} ariaLabel="Redirect history pages" />
    </>
  )
}

/** The 301 rules: add, change, switch off, delete, and every change with restore. */
export function SeoRedirectsPage() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const search = params.get('search') ?? ''
  const filter = (params.get('filter') ?? '') as SeoRedirectFilter
  const page = Math.max(1, Number(params.get('page')) || 1)
  const debouncedSearch = useDebouncedValue(search)
  const [editing, setEditing] = useState<FormState>(EMPTY_FORM)
  const [formKey, setFormKey] = useState(0)
  const [deleting, setDeleting] = useState<string | null>(null)

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }

  const rulesQuery = useQuery({
    queryKey: ['seo', 'redirects', { search: debouncedSearch, filter, page }],
    queryFn: () => listSeoRedirects({ search: debouncedSearch || undefined, filter: filter || undefined, page, page_size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['seo', 'redirects'] })
    await queryClient.invalidateQueries({ queryKey: ['seo', 'redirect-history'] })
  }
  const toggle = useMutation({
    mutationFn: (rule: SeoRedirect) => updateSeoRedirect(rule.id, { is_active: !rule.is_active, confirm_live_page: true }),
    onSuccess: async (rule) => {
      toast.success(rule.is_active ? 'Switched on. It works within a few seconds.' : 'Switched off.')
      await refresh()
    },
    onError: (error) => {
      const body = errorBody(error)
      const fieldMessage = body?.errors ? Object.values(body.errors)[0] : undefined
      toast.error(fieldMessage ?? getApiErrorMessage(error, 'Could not change the redirect.'))
    },
  })
  const remove = useMutation({
    mutationFn: (rule: SeoRedirect) => deleteSeoRedirect(rule.id),
    onSuccess: async () => {
      setDeleting(null)
      toast.success('Deleted. You can put it back from the history.')
      await refresh()
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Could not delete the redirect.')),
  })

  const startEdit = (rule: SeoRedirect | null) => {
    setEditing(rule ? { id: rule.id, from_path: rule.from_path, to_path: rule.to_path, is_active: rule.is_active } : EMPTY_FORM)
    setFormKey((key) => key + 1)
  }

  const data = rulesQuery.data
  return (
    <AdminPageShell
      titleId="seo-redirects-title"
      eyebrow="SEO console"
      title="Redirects"
      subtitle="Send an old address to a new one. Visitors and search engines asking for the old address are sent on at once (301)."
    >
      <RedirectForm key={formKey} initial={editing} onDone={() => startEdit(null)} />

      <div className="admin-filters seo-pages__filters">
        <div className="seo-pages__search">
          <Input type="search" aria-label="Search redirects" placeholder="Search by address..." value={search}
            onChange={(event) => update({ search: event.target.value })} />
        </div>
        <select className="ui-input" aria-label="Filter redirects" value={filter} onChange={(event) => update({ filter: event.target.value })}>
          {FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </div>

      {rulesQuery.isLoading ? (
        <TableSkeleton label="Loading redirects..." />
      ) : rulesQuery.isError ? (
        <ErrorState title="Could not load the redirects" error={rulesQuery.error} onRetry={() => void rulesQuery.refetch()} />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table seo-pages__table">
            <thead>
              <tr>
                <th scope="col">From → To</th>
                <th scope="col">Status</th>
                <th scope="col">Last used</th>
                <th scope="col">Made</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.results.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    <span className="seo-redirect__paths">
                      <code>{rule.from_path}</code> <span aria-label="to">→</span> <code>{rule.to_path}</code>
                    </span>
                    {rule.live_page ? <span className="seo-pages__path">The old address is a page that works today.</span> : null}
                  </td>
                  <td>
                    <span className={`seo-badge${rule.is_active ? ' seo-badge--edited' : ''}`}>{rule.is_active ? 'On' : 'Off'}</span>
                  </td>
                  <td>{rule.last_used_at ? formatWhen(rule.last_used_at) : <span className="seo-pages__saved--none">Never</span>}</td>
                  <td>
                    <span className="seo-pages__saved">{formatWhen(rule.created_at)}{rule.created_by_name ? <span>by {rule.created_by_name}</span> : null}</span>
                  </td>
                  <td>
                    {deleting === rule.id ? (
                      <span className="seo-history__actions">
                        <Button isLoading={remove.isPending} onClick={() => remove.mutate(rule)}>Confirm delete</Button>
                        <Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button>
                      </span>
                    ) : (
                      <span className="seo-history__actions">
                        <Button variant="secondary" onClick={() => startEdit(rule)}>Edit</Button>
                        <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(rule)}>
                          {rule.is_active ? 'Switch off' : 'Switch on'}
                        </Button>
                        <Button variant="secondary" onClick={() => setDeleting(rule.id)}>Delete</Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.results.length === 0 ? <p className="home-page__subtitle">No redirects match.</p> : null}
          <footer className="seo-pages__footer">
            <span>{data?.count ?? 0} rules · {data?.active_count ?? 0} on</span>
            <Pagination page={page} totalPages={Math.ceil((data?.count ?? 0) / PAGE_SIZE)}
              onPageChange={(next) => update({ page: next > 1 ? String(next) : '' })} ariaLabel="Redirect list pages" />
          </footer>
        </div>
      )}

      <section className="seo-section seo-redirect-history" aria-labelledby="seo-redirect-history-title">
        <h2 id="seo-redirect-history-title" className="seo-section__title">History</h2>
        <RedirectHistory />
      </section>
    </AdminPageShell>
  )
}
