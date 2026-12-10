import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as monitoringApi from '../../api/monitoringApi'
import { createTestQueryClient } from '../../test/test-utils'
import { AdminErrorsPage } from './AdminErrorsPage'

vi.mock('../../api/monitoringApi', () => ({
  listSiteErrors: vi.fn(),
  getSiteError: vi.fn(),
  setSiteErrorStatus: vi.fn(),
  findSiteErrorsByReference: vi.fn(),
}))

const error = {
  id: 7,
  source: 'backend' as const,
  title: "KeyError: 'price'",
  location: 'orders/views.py:12 in create',
  count: 3,
  first_seen: '2026-11-30T10:00:00Z',
  last_seen: '2026-11-30T11:00:00Z',
  resolved_at: null,
}

function renderPage() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <AdminErrorsPage />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(monitoringApi.listSiteErrors).mockResolvedValue([error])
  vi.mocked(monitoringApi.getSiteError).mockResolvedValue({ ...error, sample: 'Traceback (most recent call last)' })
  vi.mocked(monitoringApi.setSiteErrorStatus).mockResolvedValue({ ...error, sample: '', resolved_at: '2026-11-30T12:00:00Z' })
})

describe('AdminErrorsPage', () => {
  it('lists open errors with their count and shows the details', async () => {
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByText("KeyError: 'price'")).toBeInTheDocument()
    expect(screen.getByText('orders/views.py:12 in create')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '3' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Details' }))
    expect(await screen.findByText('Traceback (most recent call last)')).toBeInTheDocument()
  })

  it('marks an error fixed and reloads the list', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Mark fixed' }))

    expect(monitoringApi.setSiteErrorStatus).toHaveBeenCalledWith(7, 'resolve')
    await waitFor(() => expect(monitoringApi.listSiteErrors).toHaveBeenCalledTimes(2))
  })

  it('switches to fixed errors, which can be reopened', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText("KeyError: 'price'")
    vi.mocked(monitoringApi.listSiteErrors).mockResolvedValue([{ ...error, resolved_at: '2026-11-30T12:00:00Z' }])

    await user.selectOptions(screen.getByLabelText('Show errors'), 'fixed')

    expect(monitoringApi.listSiteErrors).toHaveBeenLastCalledWith('fixed')
    await user.click(await screen.findByRole('button', { name: 'Reopen' }))
    expect(monitoringApi.setSiteErrorStatus).toHaveBeenCalledWith(7, 'reopen')
  })

  it('finds the errors behind a reference code a visitor sent', async () => {
    const user = userEvent.setup()
    vi.mocked(monitoringApi.findSiteErrorsByReference).mockResolvedValue([
      { ...error, id: 9, title: 'TypeError: x is undefined', source: 'browser', resolved_at: '2026-11-30T12:00:00Z' },
    ])
    renderPage()
    await screen.findByText("KeyError: 'price'")

    await user.type(screen.getByLabelText('Find by reference'), ' e-7k3qa9 ')
    await user.click(screen.getByRole('button', { name: 'Find by reference' }))

    expect(await screen.findByText('TypeError: x is undefined')).toBeInTheDocument()
    expect(monitoringApi.findSiteErrorsByReference).toHaveBeenCalledWith('E-7K3QA9')
    expect(screen.getByText(/Errors filed under E-7K3QA9/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show all' }))
    expect(await screen.findByText("KeyError: 'price'")).toBeInTheDocument()
  })
})
