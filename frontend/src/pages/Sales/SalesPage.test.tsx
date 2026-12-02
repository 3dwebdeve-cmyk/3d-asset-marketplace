import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as publicSalesApi from '../../api/publicSalesApi'
import { createTestQueryClient } from '../../test/test-utils'
import type { PublicProduct } from '../../types/product'
import { SalesPage } from './SalesPage'

vi.mock('../../api/publicSalesApi', () => ({ listRunningSales: vi.fn(), listSaleModels: vi.fn() }))

function product(id: string, name: string, saleName: string): PublicProduct {
  return {
    id, name, slug: name.toLowerCase().replace(/ /g, '-'), short_description: '', price: '45.00', currency: 'USD',
    discount_price: '36.00', discount_ends_at: '2026-12-31T18:29:00Z',
    sale: { id: 's1', name: saleName, percent: 20, ends_at: '2026-12-31T18:29:00Z' },
    is_free: false, thumbnail: '', software_used: '', formats: [], has_360: false, price_from: null,
    category: { id: 'c', name: 'Chairs', slug: 'chairs' } as PublicProduct['category'],
    license_type: 'standard', average_rating: '0', review_count: 0, total_downloads: 0,
    created_at: '2026-11-01T00:00:00Z',
  }
}

function renderPage() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/sales']}>
        <SalesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => vi.clearAllMocks())

describe('SalesPage', () => {
  it('shows each running sale with its discount and its models on sale', async () => {
    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([
      { id: 's1', name: 'Christmas Sale', percent: 20, ends_at: '2026-12-31T18:29:00Z', models: 1 },
      { id: 's2', name: 'Annual Sale', percent: 30, ends_at: '2026-12-07T18:30:00Z', models: 1 },
    ])
    vi.mocked(publicSalesApi.listSaleModels).mockImplementation(async (saleId) => ({
      count: 1, next: null, previous: null,
      results: [saleId === 's1' ? product('p1', 'Oak Chair', 'Christmas Sale') : product('p2', 'Pine Desk', 'Annual Sale')],
    }))
    renderPage()

    const christmas = await screen.findByRole('region', { name: 'Christmas Sale' })
    expect(christmas).toHaveTextContent('20% off')
    expect(await within(christmas).findByRole('link', { name: 'Oak Chair' })).toBeInTheDocument()
    expect(within(christmas).getByText('$ 36.00')).toBeInTheDocument()
    const annual = screen.getByRole('region', { name: 'Annual Sale' })
    expect(await within(annual).findByRole('link', { name: 'Pine Desk' })).toBeInTheDocument()
  })

  it('loads more models of a sale', async () => {
    const user = userEvent.setup()
    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([
      { id: 's1', name: 'Christmas Sale', percent: 20, ends_at: '2026-12-31T18:29:00Z', models: 2 },
    ])
    vi.mocked(publicSalesApi.listSaleModels).mockImplementation(async (_id, page) => ({
      count: 2, next: page === 1 ? 'next' : null, previous: null,
      results: [page === 1 ? product('p1', 'Oak Chair', 'Christmas Sale') : product('p2', 'Elm Bench', 'Christmas Sale')],
    }))
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('link', { name: 'Elm Bench' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Oak Chair' })).toBeInTheDocument()
    expect(publicSalesApi.listSaleModels).toHaveBeenLastCalledWith('s1', 2, 24)
  })

  it('says when no sale runs', async () => {
    vi.mocked(publicSalesApi.listRunningSales).mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('No sales right now.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Browse all models' })).toHaveAttribute('href', '/3d-models')
  })
})
