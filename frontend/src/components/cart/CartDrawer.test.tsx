import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'

import { useCartUiStore } from '../../store/cartUiStore'
import { createTestQueryClient, resetAuthStore } from '../../test/test-utils'
import { CartDrawer } from './CartDrawer'

beforeEach(() => {
  resetAuthStore()
  useCartUiStore.getState().openDrawer()
})

describe('CartDrawer', () => {
  it('reaches the full cart page through the expand button, which closes the panel', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <CartDrawer />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const expand = screen.getByRole('link', { name: 'Expand cart' })
    expect(expand).toHaveAttribute('href', '/cart')
    await user.click(expand)

    expect(useCartUiStore.getState().isDrawerOpen).toBe(false)
  })
})
