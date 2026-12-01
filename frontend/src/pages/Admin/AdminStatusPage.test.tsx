import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as monitoringApi from '../../api/monitoringApi'
import { createTestQueryClient } from '../../test/test-utils'
import { AdminStatusPage } from './AdminStatusPage'

vi.mock('../../api/monitoringApi', () => ({ getSiteStatus: vi.fn() }))

function renderPage() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <AdminStatusPage />
    </QueryClientProvider>,
  )
}

const status: monitoringApi.SiteStatus = {
  checks: [
    { check: 'database', label: 'Database', problem: null },
    { check: 'jobs', label: 'Emails and background jobs', problem: '3 email(s) or job(s) waiting more than 15 minutes' },
  ],
  uptime: { day: 100, week: 99.8, month: 99.95 },
  last_heartbeat: '2026-11-30T10:00:00Z',
  incidents: [
    { id: 1, check: 'jobs', label: 'Emails and background jobs', started_at: '2026-11-30T09:45:00Z', ended_at: null, detail: '3 waiting' },
  ],
}

beforeEach(() => {
  vi.mocked(monitoringApi.getSiteStatus).mockResolvedValue(status)
})

describe('AdminStatusPage', () => {
  it('shows each check, the uptime and ongoing incidents', async () => {
    renderPage()

    expect(await screen.findByText('Working')).toBeInTheDocument()
    expect(screen.getByText('Problem: 3 email(s) or job(s) waiting more than 15 minutes')).toBeInTheDocument()
    expect(screen.getByText('99.8%')).toBeInTheDocument()
    expect(screen.getByText('Ongoing')).toBeInTheDocument()
  })

  it('says when the monitor has never run', async () => {
    vi.mocked(monitoringApi.getSiteStatus).mockResolvedValue({ ...status, last_heartbeat: null, incidents: [] })
    renderPage()

    expect(await screen.findByText(/the monitor has not run yet/i)).toBeInTheDocument()
    expect(screen.getByText('No incidents recorded.')).toBeInTheDocument()
  })
})
