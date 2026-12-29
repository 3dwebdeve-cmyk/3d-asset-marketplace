import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'

import { useCartUiStore } from '../../store/cartUiStore'
import { CartRedirect } from './CartRedirect'

beforeEach(() => useCartUiStore.getState().closeDrawer())

describe('CartRedirect', () => {
  it('sends /cart to the home page with the cart panel open', async () => {
    render(
      <MemoryRouter initialEntries={['/cart']}>
        <Routes>
          <Route path="/cart" element={<CartRedirect />} />
          <Route path="/" element={<p>Home</p>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Home')).toBeInTheDocument()
    expect(useCartUiStore.getState().isDrawerOpen).toBe(true)
  })
})
