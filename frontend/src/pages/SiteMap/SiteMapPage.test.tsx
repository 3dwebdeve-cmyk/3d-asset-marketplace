import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import { listPublicProducts } from '../../api/productsApi'
import { SiteMapPage } from './SiteMapPage'

vi.mock('../../hooks/useAllCategories', () => ({
  useAllCategories: () => ({ data: [{ name: 'Furniture', slug: 'furniture' }, { name: 'Toys', slug: 'toys' }] }),
}))
vi.mock('../../api/productsApi', () => ({ listPublicProducts: vi.fn() }))
vi.mock('../../hooks/useBlogIndex', () => ({
  useBlogIndex: () => ({ data: { posts: [{ slug: 'how-to-buy', title: 'How to buy and download', seo_title: 'How to buy 3D models' }] } }),
}))

it('lists the site sections and categories, but not the model catalogue', () => {
  render(<MemoryRouter><SiteMapPage /></MemoryRouter>)

  expect(screen.getByRole('heading', { level: 1, name: 'Site Map' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Furniture' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Toys' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'All 3D Models' })).toHaveAttribute('href', '/3d-models')
  expect(screen.getByRole('link', { name: 'How to buy 3D models' })).toHaveAttribute('href', '/blog/how-to-buy')

  expect(screen.queryByRole('heading', { name: '3D Model Catalogue' })).not.toBeInTheDocument()
  expect(listPublicProducts).not.toHaveBeenCalled()
})
