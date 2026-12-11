import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as categoriesApi from '../../api/categoriesApi'
import * as pricingApi from '../../api/pricingApi'
import * as salesApi from '../../api/salesApi'
import { createTestQueryClient, resetToastStore } from '../../test/test-utils'
import type { PricingRow } from '../../types/pricing'
import type { SaleDetail, SaleSummary } from '../../types/sales'
import { AdminSalesPage } from './AdminSalesPage'

vi.mock('../../api/salesApi', () => ({
  listSales: vi.fn(),
  getSale: vi.fn(),
  previewSale: vi.fn(),
  createSale: vi.fn(),
  updateSale: vi.fn(),
  addSaleModels: vi.fn(),
  removeSaleModels: vi.fn(),
  endSale: vi.fn(),
  cancelSale: vi.fn(),
}))
vi.mock('../../api/pricingApi', () => ({
  listPricingModels: vi.fn(),
  listPricingBatches: vi.fn(),
}))
vi.mock('../../api/categoriesApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/categoriesApi')>('../../api/categoriesApi')
  return { ...actual, listAdminCategories: vi.fn() }
})

function sale(overrides: Partial<SaleSummary> = {}): SaleSummary {
  return {
    id: 's1',
    name: 'Annual Sale',
    percent: 20,
    starts_at: '2026-11-30T18:30:00Z',
    ends_at: '2026-12-07T18:30:00Z',
    ended_early_at: null,
    cancelled_at: null,
    status: 'running',
    models: 1,
    created_at: '2026-11-30T00:00:00Z',
    ...overrides,
  }
}

function detail(overrides: Partial<SaleDetail> = {}): SaleDetail {
  return {
    ...sale(),
    items: [
      {
        id: 'm1', name: 'Oak Chair', sku: 'MDL-1', category: 'Chairs', added_at: '2026-12-01T00:00:00Z',
        packages: [{ kind: 'glb_only', label: 'GLB Only', price: '45.00', sale_price: '36.00' }],
      },
    ],
    ...overrides,
  }
}

function liveRow(id: string, name: string, overrides: Partial<PricingRow> = {}): PricingRow {
  return {
    id, name, sku: `MDL-${id}`, slug: name.toLowerCase(), thumbnail: '', status: 'published',
    pending_update: false, category: { id: 'c', name: 'Chairs', parent_id: null }, polygon_count: 100,
    hours_spent: '5.00', price: '45.00', currency: 'USD', discount_price: null, discount_ends_at: null,
    discount_active: false, buyer_pays: '45.00',
    packages: [{ kind: 'glb_only', label: 'GLB Only', price: '45.00', sale_price: null, sale_ends_at: null, buyer_pays: '45.00' }],
    single_zip: false, sale: null, free_from: null, made_free: false, import_batch_id: 'b', created_at: '2026-11-01T00:00:00Z',
    ...overrides,
  }
}

function conflict() {
  return new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 409, statusText: 'Conflict', headers: {}, config: { headers: new AxiosHeaders() }, data: {},
  })
}

function renderPage(path = '/console/sales') {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/console/sales" element={<AdminSalesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

type User = ReturnType<typeof userEvent.setup>

async function fillNewSale(user: User, { percent = '20', end = '2026-12-31T23:59' } = {}) {
  await user.type(screen.getByLabelText('Sale name'), 'Christmas Sale')
  await user.type(screen.getByLabelText('Percent off'), percent)
  const start = screen.getByLabelText('Starts (IST)')
  await user.clear(start)
  await user.type(start, '2026-12-20T00:00')
  await user.type(screen.getByLabelText('Ends (IST)'), end)
}

beforeEach(() => {
  vi.clearAllMocks()
  resetToastStore()
  vi.mocked(salesApi.listSales).mockResolvedValue({
    count: 2, next: null, previous: null,
    results: [sale(), sale({ id: 's2', name: 'Christmas Sale', status: 'scheduled', models: 3, starts_at: '2026-12-19T18:30:00Z', ends_at: '2026-12-31T18:29:00Z' })],
  })
  vi.mocked(salesApi.getSale).mockResolvedValue(detail())
  vi.mocked(pricingApi.listPricingModels).mockResolvedValue({
    count: 2, next: null, previous: null,
    results: [
      liveRow('m2', 'Pine Desk'),
      liveRow('m1', 'Oak Chair', { sale: { id: 's1', name: 'Annual Sale', percent: 20, status: 'running' } }),
    ],
  })
  vi.mocked(pricingApi.listPricingBatches).mockResolvedValue([])
  vi.mocked(categoriesApi.listAdminCategories).mockResolvedValue({ count: 0, next: null, previous: null, results: [] })
})

describe('AdminSalesPage', () => {
  it('lists every sale with its discount, IST dates, models and status', async () => {
    renderPage()
    const table = await screen.findByRole('table', { name: 'Sales' })
    const annual = within(table).getByRole('row', { name: /Annual Sale/ })
    expect(annual).toHaveTextContent('20% off')
    expect(annual).toHaveTextContent('1 Dec 2026, 00:00 IST → 8 Dec 2026, 00:00 IST')
    expect(annual).toHaveTextContent('Running')
    expect(within(table).getByRole('row', { name: /Christmas Sale/ })).toHaveTextContent('Scheduled')
  })

  it('opens a sale with its models and prices', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Annual Sale' }))
    expect(await screen.findByRole('heading', { name: /Annual Sale/ })).toBeInTheDocument()
    expect(salesApi.getSale).toHaveBeenCalledWith('s1')
    expect(screen.getByText('Oak Chair').closest('tr')).toHaveTextContent('GLB Only: $45.00 → $36.00')
  })

  it('previews the sale prices, then creates the sale with the IST times', async () => {
    const user = userEvent.setup()
    vi.mocked(salesApi.previewSale).mockResolvedValue({
      rows: [{ id: 'm2', name: 'Pine Desk', sku: 'MDL-m2', error: '', packages: [{ kind: 'glb_only', label: 'GLB Only', price: '45.00', sale_price: '36.00' }] }],
      summary: { models: 1, ok: 1, errors: 0, percent: 20, currency: 'USD' },
      preview_token: 'a'.repeat(64),
    })
    vi.mocked(salesApi.createSale).mockResolvedValue({ sale: sale({ id: 's9', name: 'Christmas Sale' }), added: ['m2'], skipped: [] })
    renderPage('/console/sales?new=1')

    await fillNewSale(user)
    // A model already in a sale cannot be ticked.
    expect(await screen.findByLabelText('Select Oak Chair')).toBeDisabled()
    expect(screen.getByText('In “Annual Sale” (−20%)')).toBeInTheDocument()
    await user.click(screen.getByLabelText('Select Pine Desk'))
    await user.click(screen.getByRole('button', { name: 'Preview sale prices (1)' }))

    expect(salesApi.previewSale).toHaveBeenCalledWith({ product_ids: ['m2'], percent: 20 })
    expect(await screen.findByText('1 of 1 model can join at 20% off')).toBeInTheDocument()
    expect(screen.getByText('→ $36.00')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create sale' }))
    const confirm = screen.getByRole('group', { name: 'Create “Christmas Sale”?' })
    expect(confirm).toHaveTextContent('20% off 1 model, 20 Dec 2026, 00:00 IST → 31 Dec 2026, 23:59 IST')
    expect(salesApi.createSale).not.toHaveBeenCalled()
    await user.click(within(confirm).getByRole('button', { name: 'Confirm' }))

    await waitFor(() => expect(salesApi.createSale).toHaveBeenCalledWith({
      name: 'Christmas Sale',
      percent: 20,
      starts_at: '2026-12-20T00:00:00+05:30',
      ends_at: '2026-12-31T23:59:00+05:30',
      product_ids: ['m2'],
      preview_token: 'a'.repeat(64),
      confirm_percent: undefined,
    }))
    await waitFor(() => expect(salesApi.getSale).toHaveBeenCalledWith('s9'))
  })

  it('checks the boxes before asking the server', async () => {
    const user = userEvent.setup()
    renderPage('/console/sales?new=1')
    await screen.findByLabelText('Select Pine Desk')

    await user.click(screen.getByRole('button', { name: /preview sale prices/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the sale name.')

    await fillNewSale(user, { end: '2026-12-19T00:00' })
    await user.click(screen.getByRole('button', { name: /preview sale prices/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('The end must be after the start.')
    expect(salesApi.previewSale).not.toHaveBeenCalled()
  })

  it('asks for the percent again above 50%', async () => {
    const user = userEvent.setup()
    renderPage('/console/sales?new=1')
    await user.click(await screen.findByLabelText('Select Pine Desk'))
    await fillNewSale(user, { percent: '60' })

    await user.click(screen.getByRole('button', { name: /preview sale prices/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('type the percent again')
    await user.type(screen.getByLabelText('Over 50% off: type 60 again'), '60')
    vi.mocked(salesApi.previewSale).mockResolvedValue({
      rows: [], summary: { models: 1, ok: 1, errors: 0, percent: 60, currency: 'USD' }, preview_token: 'b'.repeat(64),
    })
    await user.click(screen.getByRole('button', { name: /preview sale prices/i }))
    expect(salesApi.previewSale).toHaveBeenCalledWith({ product_ids: ['m2'], percent: 60 })
  })

  it('asks for a new preview when the prices changed (409)', async () => {
    const user = userEvent.setup()
    vi.mocked(salesApi.previewSale).mockResolvedValue({
      rows: [], summary: { models: 1, ok: 1, errors: 0, percent: 20, currency: 'USD' }, preview_token: 'a'.repeat(64),
    })
    vi.mocked(salesApi.createSale).mockRejectedValue(conflict())
    renderPage('/console/sales?new=1')
    await user.click(await screen.findByLabelText('Select Pine Desk'))
    await fillNewSale(user)
    await user.click(screen.getByRole('button', { name: /preview sale prices/i }))
    await user.click(await screen.findByRole('button', { name: 'Create sale' }))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByText(/Preview again/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create sale' })).not.toBeInTheDocument()
  })

  it('locks the percent and start of a running sale and ends it after a confirm', async () => {
    const user = userEvent.setup()
    vi.mocked(salesApi.endSale).mockResolvedValue(sale({ status: 'ended' }))
    renderPage('/console/sales?sale=s1')

    expect(await screen.findByLabelText('Percent off (locked while running)')).toBeDisabled()
    expect(screen.getByLabelText('Started (IST, locked)')).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'End now…' }))
    expect(salesApi.endSale).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'End sale now' }))
    await waitFor(() => expect(salesApi.endSale).toHaveBeenCalledWith('s1'))
  })

  it('saves a new end for a running sale in IST', async () => {
    const user = userEvent.setup()
    vi.mocked(salesApi.updateSale).mockResolvedValue(sale())
    renderPage('/console/sales?sale=s1')
    const end = await screen.findByLabelText('Ends (IST)')
    expect(end).toHaveValue('2026-12-08T00:00')
    await user.clear(end)
    await user.type(end, '2026-12-10T12:00')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(salesApi.updateSale).toHaveBeenCalledWith('s1', { ends_at: '2026-12-10T12:00:00+05:30' }))
  })

  it('removes a model from the sale after a confirm', async () => {
    const user = userEvent.setup()
    vi.mocked(salesApi.removeSaleModels).mockResolvedValue({ sale: sale({ models: 0 }), removed: ['m1'] })
    renderPage('/console/sales?sale=s1')
    await user.click(await screen.findByRole('button', { name: 'Remove Oak Chair from the sale' }))
    await user.click(screen.getByRole('button', { name: 'Confirm removing Oak Chair' }))
    await waitFor(() => expect(salesApi.removeSaleModels).toHaveBeenCalledWith('s1', ['m1']))
  })

  it('changes the percent of a scheduled sale and can cancel it', async () => {
    const user = userEvent.setup()
    vi.mocked(salesApi.getSale).mockResolvedValue(detail({ status: 'scheduled' }))
    vi.mocked(salesApi.updateSale).mockResolvedValue(sale({ status: 'scheduled', percent: 30 }))
    vi.mocked(salesApi.cancelSale).mockResolvedValue(sale({ status: 'cancelled' }))
    renderPage('/console/sales?sale=s1')

    const percent = await screen.findByLabelText('Percent off')
    await user.clear(percent)
    await user.type(percent, '30')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(salesApi.updateSale).toHaveBeenCalledWith('s1', { percent: 30 }))

    await user.click(screen.getByRole('button', { name: 'Cancel sale…' }))
    await user.click(screen.getByRole('button', { name: 'Cancel sale' }))
    await waitFor(() => expect(salesApi.cancelSale).toHaveBeenCalledWith('s1'))
  })

  it('shows an ended sale as read-only history', async () => {
    vi.mocked(salesApi.getSale).mockResolvedValue(detail({ status: 'ended' }))
    renderPage('/console/sales?sale=s1')
    expect(await screen.findByText(/kept here as history/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove oak chair/i })).not.toBeInTheDocument()
  })
})
