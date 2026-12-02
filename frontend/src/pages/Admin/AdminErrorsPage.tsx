import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { getSiteError, listSiteErrors, setSiteErrorStatus } from '../../api/monitoringApi'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { getApiErrorMessage } from '../../lib/apiError'
import { formatLocaleDateTime } from '../../lib/format'
import '../../styles/admin-monitoring.css'

type Status = 'open' | 'fixed'

/** Errors caught on the site (our own Sentry): grouped, counted, and marked fixed here. */
export function AdminErrorsPage() {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<Status>('open')
  const [openId, setOpenId] = useState<number | null>(null)

  const errorsQuery = useQuery({ queryKey: ['admin', 'site-errors', status], queryFn: () => listSiteErrors(status) })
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

  return (
    <main className="dashboard-page admin-errors-page">
      <section className="dashboard-card dashboard-card--wide" aria-labelledby="admin-errors-title">
        <header className="admin-errors__heading">
          <h1 id="admin-errors-title">Site errors</h1>
          <p>Errors on the website and in visitors' browsers. You get an email about new errors, errors that come back and errors that keep happening, at most once an hour.</p>
        </header>
        <div className="admin-filters">
          <select className="ui-input" value={status} aria-label="Show errors"
            onChange={(event) => { setStatus(event.target.value as Status); setOpenId(null) }}>
            <option value="open">Open</option>
            <option value="fixed">Marked fixed</option>
          </select>
        </div>

        {errorsQuery.isLoading ? <Spinner label="Loading errors..." /> : null}
        {errorsQuery.isError ? (
          <ErrorState title="Could not load errors" description={getApiErrorMessage(errorsQuery.error, 'Please try again.')}
            action={<Button variant="secondary" onClick={() => void errorsQuery.refetch()}>Try again</Button>} />
        ) : null}
        {errorsQuery.isSuccess && errors.length === 0 ? (
          <p className="home-page__subtitle" role="status">{status === 'open' ? 'No open errors.' : 'Nothing marked fixed yet.'}</p>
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
                          onClick={() => statusMutation.mutate({ id: error.id, action: status === 'open' ? 'resolve' : 'reopen' })}>
                          {status === 'open' ? 'Mark fixed' : 'Reopen'}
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
            {detailQuery.isLoading ? <Spinner label="Loading details..." /> : null}
            {detailQuery.data ? <pre>{detailQuery.data.sample || 'No technical details were recorded.'}</pre> : null}
          </section>
        ) : null}
      </section>
    </main>
  )
}
