import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'

import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItemQuantity,
} from '../api/cartApi'
import { getApiErrorMessage } from '../lib/apiError'
import type { LineKind } from '../lib/packages'
import { toast } from '../lib/toast'
import { useAuthStore } from '../store/authStore'
import type { CartProductType } from '../types/cart'

/** One cart line: a plugin, or one package of a model. */
function cartKey(type: CartProductType, id: string, packageKind: LineKind | '' = ''): string {
  return `${type}:${id}:${packageKind}`
}

export function useCart() {
  const queryClient = useQueryClient()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const accessToken = useAuthStore((state) => state.accessToken)
  const isSignedIn = isAuthenticated && Boolean(accessToken)

  const cartQuery = useQuery({
    queryKey: ['cart'],
    queryFn: getCart,
    enabled: isSignedIn,
  })

  const invalidateCart = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['cart'] })
  }, [queryClient])

  const addMutation = useMutation({
    mutationFn: addCartItem,
    onSuccess: async () => {
      await invalidateCart()
      toast.success('Added to cart.')
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not add to cart.'))
    },
  })

  // A model's packages: one cart line each, added one after another.
  const addPackagesMutation = useMutation({
    mutationFn: async ({ productId, packageKinds }: { productId: string; packageKinds: LineKind[] }) => {
      for (const kind of packageKinds) {
        await addCartItem({ product_type: 'product', product_id: productId, package_kind: kind, quantity: 1 })
      }
    },
    onSettled: async () => {
      await invalidateCart()
    },
    onSuccess: (_data, { packageKinds }) => {
      toast.success(packageKinds.length === 1 ? 'Added to cart.' : `${packageKinds.length} packages added to cart.`)
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not add to cart.'))
    },
  })

  const updateQuantityMutation = useMutation({
    mutationFn: ({ itemId, quantity }: { itemId: string; quantity: number }) =>
      updateCartItemQuantity(itemId, { quantity }),
    onSuccess: async () => {
      await invalidateCart()
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not update cart quantity.'))
    },
  })

  const removeMutation = useMutation({
    mutationFn: removeCartItem,
    onSuccess: async () => {
      await invalidateCart()
      toast.success('Removed from cart.')
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not remove from cart.'))
    },
  })

  const clearMutation = useMutation({
    mutationFn: clearCart,
    onSuccess: async () => {
      await invalidateCart()
      toast.success('Cart cleared.')
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, 'Could not clear cart.'))
    },
  })

  const lookup = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of cartQuery.data?.items ?? []) {
      map.set(cartKey(item.product_type, item.product_id, item.package_kind), item.id)
    }
    return map
  }, [cartQuery.data?.items])

  /** Whether the line is in the cart: a plugin, or one package of a model. */
  const isInCart = useCallback(
    (productType: CartProductType, productId: string, packageKind: LineKind | '' = '') =>
      lookup.has(cartKey(productType, productId, packageKind)),
    [lookup],
  )

  /** Add a plugin to the cart (a model is added by package, with addPackages). */
  const add = useCallback(
    (productType: CartProductType, productId: string, quantity = 1) => {
      if (!isSignedIn) {
        return
      }
      addMutation.mutate({ product_type: productType, product_id: productId, quantity })
    },
    [addMutation, isSignedIn],
  )

  const addPackages = useCallback(
    (productId: string, packageKinds: LineKind[], onAdded?: () => void) => {
      if (!isSignedIn || packageKinds.length === 0) {
        return
      }
      addPackagesMutation.mutate({ productId, packageKinds }, { onSuccess: onAdded })
    },
    [addPackagesMutation, isSignedIn],
  )

  const updateQuantity = useCallback(
    (itemId: string, quantity: number) => {
      if (!isSignedIn) {
        return
      }
      updateQuantityMutation.mutate({ itemId, quantity })
    },
    [isSignedIn, updateQuantityMutation],
  )

  const remove = useCallback(
    (itemId: string) => {
      if (!isSignedIn) {
        return
      }
      removeMutation.mutate(itemId)
    },
    [isSignedIn, removeMutation],
  )

  const clear = useCallback(() => {
    if (!isSignedIn) {
      return
    }
    clearMutation.mutate()
  }, [clearMutation, isSignedIn])

  const isPending =
    addMutation.isPending ||
    addPackagesMutation.isPending ||
    updateQuantityMutation.isPending ||
    removeMutation.isPending ||
    clearMutation.isPending

  return {
    cart: cartQuery.data,
    count: cartQuery.data?.total_quantity ?? 0,
    isInCart,
    add,
    addPackages,
    addPackagesErrorMessage: addPackagesMutation.error
      ? getApiErrorMessage(addPackagesMutation.error, 'Could not add to cart.')
      : null,
    updateQuantity,
    remove,
    clear,
    isLoading: cartQuery.isLoading,
    isPending,
    isSignedIn,
    isError: cartQuery.isError,
    error: cartQuery.error,
    refetch: cartQuery.refetch,
  }
}
