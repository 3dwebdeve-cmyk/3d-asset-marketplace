import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'

import { findSiteErrorsByReference, getSiteError, listSiteErrors, setSiteErrorStatus } from '../../api/monitoringApi'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { ErrorState } from '../../components/ui/ErrorState'
import { LinesSkeleton, TableSkeleton } from '../../components/ui/Skeleton'
import { formatLocaleDateTime } from '../../lib/format'
import '../../styles/admin-monitoring.css'

type Status = 'open' | 'fixed'

/** Errors caught on the site (our own Sentry): grouped, counted, and marked fixed here. */
export function AdminErrorsPage() {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<Status>('open')
  const [openId, setOpenId] = useState<number | null>(null)
  // A code a visitor sent from an error message (E-7K3QA9): while set, the list shows its errors.
  const [typedReference, setTypedReference] = useState('')
  const [reference, setReference] = useState('')

  const errorsQuery = useQuery({
    queryKey: reference ? ['admin', 'site-errors', 'reference', reference] : ['admin', 'site-errors', status],
    queryFn: () => (reference ? findSiteErrorsByReference(reference) : listSiteErrors(status)),
  })
  const detailQuery = useQuery({
    queryKey: ['admin', 'site-error', openId],
    queryFn: () => getSiteError(openId as number),
    enabled: openId !== null,
  })
  const statusMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'resolve' | 'reopen' }) => setSiteErrorStatus(id, action),
    onSuccess: () => {
      setOpenId(null)
      void queryClient.invalidateQueries({ queryKey: ['admin', 'site-errors'] })
    },
  })

  const errors = errorsQuery.data ?? []

  const findReference = (event: FormEvent) => {
    event.preventDefault()
    setReference(typedReference.trim().toUpperCase())
    setOpenId(null)
  }
  const clearReference = () => {
    setTypedReference('')
    setReference('')
    setOpenId(null)
  }

  return (
    <main className="dashboard-page admin-errors-page">
      <section className="dashboard-card dashboard-card--wide" aria-labelledby="admin-errors-title">
        <header className="admin-errors__heading">
          <h1 id="admin-errors-title">Site errors</h1>
          <p>Errors on the website and in visitors' browsers. You get an email about new errors, errors that come back and errors that keep happening, at most once an hour.</p>
        </header>
        <div className="admin-filters">
          <select className="ui-input" value={status} aria-label="Show errors" disabled={Boolean(reference)}
            onChange={(event) => { setStatus(event.target.value as Status); setOpenId(null) }}>
            <option value="open">Open</option>
            <option value="fixed">Marked fixed</option>
          </select>
          <form className="admin-errors__find" role="search" onSubmit={findReference}>
            <Input value={typedReference} onChange={(event) => setTypedReference(event.target.value)}
              placeholder="E-7K3QA9" aria-label="Find by reference" maxLength={16} />
            <Button type="submit" variant="secondary" disabled={!typedReference.trim()}>Find by reference</Button>
            {reference ? <Button variant="secondary" onClick={clearReference}>Show all</Button> : null}
          </form>
        </div>
        {reference ? (
          <p className="home-page__subtitle" role="status">Errors filed under {reference}, open or fixed.</p>
        ) : null}

        {errorsQuery.isLoading ? <TableSkeleton label="Loading errors..." rows={6} /> : null}
        {errorsQuery.isError ? (
          <ErrorState title="Could not load errors" error={errorsQuery.error}
            onRetry={() => void errorsQuery.refetch()} />
        ) : null}
        {errorsQuery.isSuccess && errors.length === 0 ? (
          <p className="home-page__subtitle" role="status">
            {reference
              ? 'No error has this reference. Codes are kept for 30 days; check it was typed as shown.'
              : status === 'open' ? 'No open errors.' : 'Nothing marked fixed yet.'}
          </p>
        ) : null}

        {errors.length > 0 ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th scope="col">Error</th><th scope="col">Where</th><th scope="col">Times</th><th scope="col">Last seen</th><th scope="col">Actions</th></tr>
              </thead>
              <tbody>
                {errors.map((error) => (
                  <tr key={error.id}>
                    <td>
                      <div className="admin-monitoring__title">{error.title}</div>
                      <div className="home-page__subtitle">{error.source === 'browser' ? "Visitor's browser" : 'Backend'} · first seen {formatLocaleDateTime(error.first_seen)}</div>
                    </td>
                    <td>{error.location ? <code className="admin-monitoring__where">{error.location}</code> : '—'}</td>
                    <td>{error.count}</td>
                    <td>{formatLocaleDateTime(error.last_seen)}</td>
                    <td>
                      <div className="admin-monitoring__actions">
                        <Button variant="secondary" onClick={() => setOpenId(openId === error.id ? null : error.id)}>
                          {openId === error.id ? 'Hide' : 'Details'}
                        </Button>
                        <Button isLoading={statusMutation.isPending && statusMutation.variables?.id === error.id}
                          onClick={() => statusMutation.mutate({ id: error.id, action: error.resolved_at ? 'reopen' : 'resolve' })}>
                          {error.resolved_at ? 'Reopen' : 'Mark fixed'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {openId !== null ? (
          <section className="admin-monitoring__detail" aria-label="Error details">
            {detailQuery.isLoading ? <LinesSkeleton label="Loading details..." lines={6} /> : null}
            {detailQuery.data ? <pre>{detailQuery.data.sample || 'No technical details were recorded.'}</pre> : null}
          </section>
        ) : null}
      </section>
    </main>
  )
}
