import { useEffect } from 'react'
import { Navigate } from 'react-router-dom'

import { useCartUiStore } from '../../store/cartUiStore'

/** /cart has no page of its own: saved links and "Back to cart" open the cart panel. */
export function CartRedirect() {
  const openDrawer = useCartUiStore((state) => state.openDrawer)
  useEffect(() => openDrawer(), [openDrawer])
  return <Navigate to="/" replace />
}
