import { useQuery } from '@tanstack/react-query'

import { getSiteStatus } from '../../api/monitoringApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { getApiErrorMessage } from '../../lib/apiError'
import { formatLocaleDateTime } from '../../lib/format'
import '../../styles/admin-monitoring.css'

const UPTIME_LABELS = [['day', 'Last 24 hours'], ['week', 'Last 7 days'], ['month', 'Last 30 days']] as const

/** Our own uptime monitor: live checks, uptime and incidents. Refreshes every minute. */
export function AdminStatusPage() {
  const statusQuery = useQuery({ queryKey: ['admin', 'site-status'], queryFn: getSiteStatus, refetchInterval: 60_000 })
  const status = statusQuery.data

  return (
    <AdminPageShell
      titleId="admin-status-title"
      title="Site status"
      subtitle="Checked every minute. You get an email when a check fails and when it works again; Cloudflare also emails if the whole backend stops answering."
    >
      {statusQuery.isLoading ? <Spinner label="Checking the site..." /> : null}
      {statusQuery.isError ? (
        <ErrorState title="Could not load the status" description={getApiErrorMessage(statusQuery.error, 'Please try again.')}
          action={<Button variant="secondary" onClick={() => void statusQuery.refetch()}>Try again</Button>} />
      ) : null}

      {status ? (
        <>
          <h2>Checks now</h2>
          <ul className="admin-monitoring__checks">
            {status.checks.map((check) => (
              <li key={check.check}>
                <div>{check.label}</div>
                {check.problem
                  ? <div className="admin-monitoring__problem">Problem: {check.problem}</div>
                  : <div className="admin-monitoring__ok">Working</div>}
              </li>
            ))}
          </ul>
          <p className="home-page__subtitle">
            {status.last_heartbeat
              ? `Monitor last ran ${formatLocaleDateTime(status.last_heartbeat)}.`
              : 'The monitor has not run yet: it starts with the maintenance loop (RUN_MAINTENANCE_LOOP_IN_WEB).'}
          </p>

          <h2>Uptime</h2>
          <div className="admin-monitoring__uptime">
            {UPTIME_LABELS.map(([key, label]) => (
              <div key={key}><strong>{status.uptime[key]}%</strong>{label}</div>
            ))}
          </div>

          <h2>Recent incidents</h2>
          {status.incidents.length === 0 ? (
            <p className="home-page__subtitle" role="status">No incidents recorded.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th scope="col">What</th><th scope="col">Started</th><th scope="col">Ended</th><th scope="col">Detail</th></tr></thead>
                <tbody>
                  {status.incidents.map((incident) => (
                    <tr key={incident.id}>
                      <td>{incident.label}</td>
                      <td>{formatLocaleDateTime(incident.started_at)}</td>
                      <td>{incident.ended_at ? formatLocaleDateTime(incident.ended_at) : <span className="admin-monitoring__problem">Ongoing</span>}</td>
                      <td>{incident.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </AdminPageShell>
  )
}
