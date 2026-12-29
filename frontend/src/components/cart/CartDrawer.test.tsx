import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as cartApi from '../../api/cartApi'
import * as paymentsApi from '../../api/paymentsApi'
import { createTestQueryClient, resetAuthStore, resetToastStore, testUser } from '../../test/test-utils'
import { useAuthStore } from '../../store/authStore'
import { useCartUiStore } from '../../store/cartUiStore'
import { Toaster } from '../ui/Toaster'
import { CartDrawer } from './CartDrawer'

vi.mock('../../api/cartApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/cartApi')>('../../api/cartApi')
  return {
    ...actual,
    getCart: vi.fn(),
    updateCartItemQuantity: vi.fn(),
    removeCartItem: vi.fn(),
    clearCart: vi.fn(),
  }
})

vi.mock('../../api/paymentsApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/paymentsApi')>(
    '../../api/paymentsApi',
  )
  return {
    ...actual,
    createCheckoutSession: vi.fn(),
  }
})

const itemId = '11111111-1111-1111-1111-111111111111'
const productId = '22222222-2222-2222-2222-222222222222'

const sampleCart = {
  id: 'cart-id',
  currency: 'USD',
  subtotal: '59.98',
  discount_amount: '0.00',
  total: '59.98',
  item_count: 1,
  total_quantity: 2,
  items: [
    {
      id: itemId,
      product_type: 'product' as const,
      product_id: productId,
      package_kind: 'whole' as const,
      quantity: 2,
      unit_price: '29.99',
      line_total: '59.98',
      catalog: {
        name: 'Oak Chair',
        title: 'Oak Chair - Whole File',
        package_kind: 'whole' as const,
        package_label: 'Whole File',
        slug: 'oak-chair',
        thumbnail: 'https://example.com/chair.png',
        price: '29.99',
        discount_price: null,
        effective_price: '29.99',
        currency: 'USD',
        category: { id: 'cat-id', name: 'Furniture', slug: 'furniture' },
        is_available: true,
      },
    },
  ],
}

function renderDrawer() {
  const queryClient = createTestQueryClient()
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CartDrawer />
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  resetAuthStore()
  resetToastStore()
  useCartUiStore.getState().openDrawer()
  useAuthStore.setState({
    accessToken: 'access-token',
    user: testUser,
    isAuthenticated: true,
    postLogoutRedirect: null,
  })
  vi.mocked(cartApi.getCart).mockResolvedValue(sampleCart)
})

describe('CartDrawer', () => {
  it('shows the lines, the total and an enabled checkout button, with no tick box for one line', async () => {
    renderDrawer()

    expect(await screen.findByRole('link', { name: /oak chair/i })).toHaveAttribute(
      'href',
      '/products/oak-chair',
    )
    expect(screen.getByText('Furniture')).toBeInTheDocument()
    // The line shows the package bought.
    expect(screen.getByText('Whole File')).toBeInTheDocument()
    expect(screen.getAllByText('$59.98').length).toBeGreaterThan(0)
    expect(screen.queryByLabelText(/coupon code/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /checkout securely/i })).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms')
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy')
  })

  it('buys only the ticked items: unticking the last one disables checkout', async () => {
    const user = userEvent.setup()
    const chair = sampleCart.items[0]
    vi.mocked(cartApi.getCart).mockResolvedValue({
      ...sampleCart,
      item_count: 2,
      items: [chair, { ...chair, id: 'gone', catalog: { ...chair.catalog, title: 'Old Chair', is_available: false } }],
    })
    renderDrawer()

    expect(await screen.findByRole('checkbox', { name: 'Buy Old Chair' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Buy Oak Chair - Whole File' }))

    expect(screen.getByRole('button', { name: /checkout securely/i })).toBeDisabled()
  })

  it('checks out one model at a time: ticking another model replaces the selection', async () => {
    const user = userEvent.setup()
    const chair = sampleCart.items[0]
    const chairRig = {
      ...chair,
      id: '33333333-3333-3333-3333-333333333333',
      package_kind: 'with_light_rig' as const,
      catalog: { ...chair.catalog, title: 'Oak Chair - With light rig', package_kind: 'with_light_rig' as const },
    }
    const lamp = {
      ...chair,
      id: '44444444-4444-4444-4444-444444444444',
      product_id: '55555555-5555-5555-5555-555555555555',
      catalog: { ...chair.catalog, name: 'Desk Lamp', title: 'Desk Lamp - Whole File', slug: 'desk-lamp' },
    }
    vi.mocked(cartApi.getCart).mockResolvedValue({
      ...sampleCart,
      item_count: 3,
      items: [chair, chairRig, lamp],
    })
    renderDrawer()

    // Both variations of the first model are selected; the other model waits.
    expect(await screen.findByRole('checkbox', { name: 'Buy Oak Chair - Whole File' })).toBeChecked()
    expect(screen.getByText('Selected total')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Buy Desk Lamp - Whole File' })).not.toBeChecked()
    expect(screen.getByText(/check out one model .* at a time/i)).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: 'Buy Desk Lamp - Whole File' }))

    expect(screen.getByRole('checkbox', { name: 'Buy Desk Lamp - Whole File' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Buy Oak Chair - Whole File' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: /checkout securely/i })).toBeEnabled()
  })

  it('starts checkout and redirects to the returned checkout URL', async () => {
    const originalLocation = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: '' },
    })

    const user = userEvent.setup()
    vi.mocked(paymentsApi.createCheckoutSession).mockResolvedValue({
      checkout_url: 'https://checkout.stripe.com/pay/cs_test_123',
      order_id: 'order-id',
    })

    renderDrawer()
    await screen.findByRole('link', { name: /oak chair/i })

    await user.click(screen.getByRole('button', { name: /checkout securely/i }))

    await waitFor(() => {
      expect(paymentsApi.createCheckoutSession).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(paymentsApi.createCheckoutSession).mock.calls[0][1]).toEqual([
      { product_type: 'product', product_id: productId, package_kind: 'whole' },
    ])
    await waitFor(() => {
      expect(window.location.href).toBe('https://checkout.stripe.com/pay/cs_test_123')
    })

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    })
  })

  it('names the checkout button in the immediate-access notice, with no box to tick', async () => {
    renderDrawer()
    await screen.findByRole('link', { name: /oak chair/i })

    expect(
      screen.getByText(/by clicking checkout securely, you ask for instant access to your files and give up your 14-day right to cancel/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Refund Policy' })).toHaveAttribute('href', '/refunds')
    expect(screen.queryByRole('checkbox', { name: /instant access|immediate access/i })).not.toBeInTheDocument()
  })

  it('shows empty state when cart has no items', async () => {
    vi.mocked(cartApi.getCart).mockResolvedValue({
      id: 'cart-id',
      currency: 'USD',
      subtotal: '0.00',
      discount_amount: '0.00',
      total: '0.00',
      item_count: 0,
      total_quantity: 0,
      items: [],
    })

    renderDrawer()

    expect(await screen.findByText(/your cart is empty/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /checkout/i })).not.toBeInTheDocument()
  })

  it('clears the cart', async () => {
    const user = userEvent.setup()
    vi.mocked(cartApi.clearCart).mockResolvedValue(undefined)
    renderDrawer()

    await user.click(await screen.findByRole('button', { name: 'Clear cart' }))

    await waitFor(() => expect(cartApi.clearCart).toHaveBeenCalled())
  })

  it('removes an item when remove is clicked', async () => {
    const user = userEvent.setup()
    vi.mocked(cartApi.removeCartItem).mockResolvedValue(undefined)

    renderDrawer()
    await screen.findByRole('link', { name: /oak chair/i })

    await user.click(screen.getByRole('button', { name: /^remove$/i }))

    await waitFor(() => {
      expect(vi.mocked(cartApi.removeCartItem).mock.calls[0]?.[0]).toBe(itemId)
    })
  })

  it('increases quantity via stepper', async () => {
    const user = userEvent.setup()
    vi.mocked(cartApi.updateCartItemQuantity).mockResolvedValue({
      ...sampleCart.items[0],
      quantity: 3,
      line_total: '89.97',
    })

    renderDrawer()
    await screen.findByRole('link', { name: /oak chair/i })

    await user.click(screen.getByRole('button', { name: /increase quantity/i }))

    await waitFor(() => {
      expect(vi.mocked(cartApi.updateCartItemQuantity).mock.calls[0]?.[0]).toBe(itemId)
      expect(vi.mocked(cartApi.updateCartItemQuantity).mock.calls[0]?.[1]).toEqual({
        quantity: 3,
      })
    })
  })
})
