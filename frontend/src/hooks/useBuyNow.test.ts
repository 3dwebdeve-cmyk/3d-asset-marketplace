import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as cartApi from '../api/cartApi'
import * as paymentsApi from '../api/paymentsApi'
import type { CartItem } from '../types/cart'
import { useBuyNow } from './useBuyNow'

vi.mock('../api/cartApi', async () => {
  const actual = await vi.importActual<typeof import('../api/cartApi')>('../api/cartApi')
  return {
    ...actual,
    getCart: vi.fn(),
    addCartItem: vi.fn(),
  }
})

vi.mock('../api/paymentsApi', async () => {
  const actual = await vi.importActual<typeof import('../api/paymentsApi')>(
    '../api/paymentsApi',
  )
  return {
    ...actual,
    createCheckoutSession: vi.fn(),
  }
})

vi.mock('../lib/toast', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}))

const emptyCart = {
  id: 'cart-id',
  currency: 'USD',
  subtotal: '0.00',
  discount_amount: '0.00',
  total: '0.00',
  item_count: 0,
  total_quantity: 0,
  items: [] as CartItem[],
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

const originalLocation = window.location

describe('useBuyNow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(cartApi.getCart).mockResolvedValue(emptyCart)
    vi.mocked(paymentsApi.createCheckoutSession).mockResolvedValue({
      checkout_url: 'https://checkout.stripe.com/pay/cs_test_buy_now',
      order_id: 'order-id',
    })
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, href: '' },
    })
  })

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
  })

  it('pays for the chosen packages directly, without touching the cart', async () => {
    const { result } = renderHook(() => useBuyNow(), { wrapper: createWrapper() })

    act(() => {
      result.current.buyNow('product', 'prod-1', ['with_light_rig', 'glb_only'])
    })

    await waitFor(() => {
      expect(window.location.href).toBe('https://checkout.stripe.com/pay/cs_test_buy_now')
    })
    expect(paymentsApi.createCheckoutSession).toHaveBeenCalledWith(
      expect.anything(),
      [
        { product_type: 'product', product_id: 'prod-1', package_kind: 'with_light_rig' },
        { product_type: 'product', product_id: 'prod-1', package_kind: 'glb_only' },
      ],
      { direct: true },
    )
    expect(cartApi.getCart).not.toHaveBeenCalled()
    expect(cartApi.addCartItem).not.toHaveBeenCalled()
  })

  it('buys a plugin as one line with no package', async () => {
    const { result } = renderHook(() => useBuyNow(), { wrapper: createWrapper() })

    act(() => {
      result.current.buyNow('plugin', 'plugin-1')
    })

    await waitFor(() => {
      expect(paymentsApi.createCheckoutSession).toHaveBeenCalledWith(
        expect.anything(),
        [{ product_type: 'plugin', product_id: 'plugin-1' }],
        { direct: true },
      )
    })
    expect(cartApi.addCartItem).not.toHaveBeenCalled()
  })
})
