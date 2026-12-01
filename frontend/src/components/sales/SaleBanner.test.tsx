import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as publicSalesApi from '../../api/publicSalesApi'
import { createTestQueryClient } from '../../test/test-utils'
import { SaleBanner } from './SaleBanner'

vi.mock('../../api/publicSalesApi', () => ({ listRunningSales: vi.fn(), listSaleModels: vi.fn() }))

const christmas = { id: 's1', name: 'Christmas Sale', percent: 20, ends_at: '2026-12-31T18:29:00Z', models: 3 }
const annual = { id: 's2', name: 'Annual Sale', percent: 30, ends_at: '2026-12-07T18:30:00Z', models: 5 }

function renderBanner(path = '/') {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <SaleBanner />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
})

describe('SaleBanner', () => {
  it('shows a running sale with a link to the sales page', async () => {
    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([christmas])
    renderBanner()
    const banner = await screen.findByRole('complementary', { name: 'Sale' })
    expect(banner).toHaveTextContent('Christmas Sale: 20% off until')
    expect(screen.getByRole('link', { name: 'See models on sale' })).toHaveAttribute('href', '/sales')
  })

  it('sums up several sales', async () => {
    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([annual, christmas])
    renderBanner()
    expect(await screen.findByText(/2 sales on now: up to 30% off/)).toBeInTheDocument()
  })

  it('shows nothing when no sale runs, and not on the sales page itself', async () => {
    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([])
    const { unmount } = renderBanner()
    await vi.waitFor(() => expect(publicSalesApi.listRunningSales).toHaveBeenCalled())
    expect(screen.queryByRole('complementary', { name: 'Sale' })).not.toBeInTheDocument()
    unmount()

    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([christmas])
    renderBanner('/sales')
    await vi.waitFor(() => expect(publicSalesApi.listRunningSales).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('complementary', { name: 'Sale' })).not.toBeInTheDocument()
  })

  it('stays closed for the same sales and comes back for a new one', async () => {
    const user = userEvent.setup()
    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([christmas])
    const { unmount } = renderBanner()
    await user.click(await screen.findByRole('button', { name: 'Close the sale banner' }))
    expect(screen.queryByRole('complementary', { name: 'Sale' })).not.toBeInTheDocument()
    unmount()

    renderBanner()
    await vi.waitFor(() => expect(publicSalesApi.listRunningSales).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('complementary', { name: 'Sale' })).not.toBeInTheDocument()

    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([christmas, annual])
    renderBanner()
    expect(await screen.findByText(/Annual Sale: 30% off/)).toBeInTheDocument()
  })
})
