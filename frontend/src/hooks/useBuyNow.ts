import { useMutation } from '@tanstack/react-query'

import { createCheckoutSession } from '../api/paymentsApi'
import { getApiErrorMessage } from '../lib/apiError'
import { rememberCheckoutOrderId } from '../lib/checkoutReturn'
import { currentAcceptedLegalPayload } from '../lib/legalDocuments'
import type { LineKind } from '../lib/packages'
import { toast } from '../lib/toast'
import type { CartProductType } from '../types/cart'
import type { CheckoutItem } from '../types/payment'
import { useResetOnPageRestore } from './useResetOnPageRestore'

const BUY_NOW_FAILED = 'Could not start checkout. Please try again.'

interface BuyNowPayload {
  productType: CartProductType
  productId: string
  /** A model's packages (one line each); empty for a plugin. */
  packageKinds: LineKind[]
}

/** Buy now goes straight to Stripe: nothing is put in the cart, and the cart is left as it is. */
export function useBuyNow() {
  const buyNowMutation = useMutation({
    mutationFn: ({ productType, productId, packageKinds }: BuyNowPayload) => {
      const lines: CheckoutItem[] =
        productType === 'product'
          ? packageKinds.map((kind) => ({ product_type: productType, product_id: productId, package_kind: kind }))
          : [{ product_type: productType, product_id: productId }]
      return createCheckoutSession(currentAcceptedLegalPayload(), lines, { direct: true })
    },
    onSuccess: (data) => {
      rememberCheckoutOrderId(data.order_id)
      window.location.href = data.checkout_url
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, BUY_NOW_FAILED))
    },
  })
  useResetOnPageRestore(buyNowMutation.reset)

  return {
    /** Buy a plugin, or the given packages of a model, at once. */
    buyNow: (productType: CartProductType, productId: string, packageKinds: LineKind[] = []) => {
      buyNowMutation.mutate({ productType, productId, packageKinds })
    },
    isRedirecting: buyNowMutation.isPending || buyNowMutation.isSuccess,
    errorMessage: buyNowMutation.error ? getApiErrorMessage(buyNowMutation.error, BUY_NOW_FAILED) : null,
  }
}
