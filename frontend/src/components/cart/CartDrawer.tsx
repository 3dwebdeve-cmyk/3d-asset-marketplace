import { Link } from 'react-router-dom'

import { useCart } from '../../hooks/useCart'
import { useCheckout } from '../../hooks/useCheckout'
import { useCartUiStore } from '../../store/cartUiStore'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { ListSkeleton } from '../ui/Skeleton'
import { CartLineItem } from './CartLineItem'
import { WithdrawalWaiverNotice } from '../commerce/WithdrawalWaiver'
import { formatMoney } from '../../lib/format'

export function CartDrawer() {
  const isDrawerOpen = useCartUiStore((state) => state.isDrawerOpen)
  const closeDrawer = useCartUiStore((state) => state.closeDrawer)
  const { cart, isLoading, isError, error, isPending, updateQuantity, remove, refetch } = useCart()
  const { startCheckout, isRedirecting } = useCheckout()

  if (!isDrawerOpen) {
    return null
  }

  const itemCount = cart?.total_quantity ?? cart?.item_count ?? 0
  const hasItems = Boolean(cart && cart.item_count > 0)

  return (
    <div className="cart-drawer" role="presentation">
      <button
        type="button"
        className="cart-drawer__backdrop"
        aria-label="Close cart"
        onClick={closeDrawer}
      />
      <aside
        className="cart-drawer__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-drawer-title"
      >
        <header className="cart-drawer__header">
          <div className="cart-drawer__header-row">
            <h2 id="cart-drawer-title" className="cart-drawer__title">
              Cart
              {itemCount > 0 ? (
                <sup className="cart-drawer__count" aria-label={`${itemCount} items`}>
                  {itemCount}
                </sup>
              ) : null}
            </h2>
            <div className="cart-drawer__header-actions">
              <Link to="/cart" className="cart-drawer__expand" aria-label="Expand cart" title="Expand cart" onClick={closeDrawer}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />
                </svg>
              </Link>
              <button
                type="button"
                className="cart-drawer__close"
                aria-label="Close cart drawer"
                onClick={closeDrawer}
              >
                ×
              </button>
            </div>
          </div>
          <div className="cart-drawer__trust">
            <p className="cart-drawer__trust-title">Secure payment</p>
            <p className="cart-drawer__trust-methods">
              Visa, Mastercard, PayPal, Apple Pay, 3X or 4X free of charge
            </p>
          </div>
        </header>

        <div className="cart-drawer__body">
          {isLoading ? (
            <ListSkeleton label="Loading your cart..." rows={3} />
          ) : isError ? (
            <ErrorState
              title="Could not load cart"
              error={error}
              onRetry={() => void refetch()}
            />
          ) : !hasItems ? (
            <p className="cart-drawer__empty" role="status">
              Your cart is empty.
            </p>
          ) : (
            <div className="cart-drawer__items">
              {cart!.items.map((item) => (
                <CartLineItem
                  key={item.id}
                  item={item}
                  currency={cart!.currency}
                  compact
                  isUpdating={isPending}
                  isRemoving={isPending}
                  onUpdateQuantity={updateQuantity}
                  onRemove={remove}
                />
              ))}
            </div>
          )}
        </div>

        {hasItems && cart ? (
          <footer className="cart-drawer__footer">
            {Number(cart.discount_amount) > 0 ? (
              <div className="cart-summary cart-summary--discount">
                <span>Discount</span>
                <strong>−{formatMoney(cart.discount_amount, cart.currency)}</strong>
              </div>
            ) : null}
            <div className="cart-summary cart-summary--total">
              <span>Total</span>
              <strong>{formatMoney(cart.total, cart.currency)}</strong>
            </div>
            {new Set(cart.items.map((item) => `${item.product_type}:${item.product_id}`)).size > 1 ? (
              // One model or plugin per checkout: pick which one in the expanded cart.
              <Link
                to="/cart"
                className="ui-button ui-button--primary cart-checkout-button cart-checkout-button--secure"
                onClick={closeDrawer}
              >
                Expand cart to choose one model
              </Link>
            ) : (
              <>
                <WithdrawalWaiverNotice action="Checkout securely" />
                <Button
                  type="button"
                  className="cart-checkout-button cart-checkout-button--secure"
                  isLoading={isRedirecting}
                  onClick={() => startCheckout()}
                >
                  Checkout securely •
                </Button>
              </>
            )}
          </footer>
        ) : null}
      </aside>
    </div>
  )
}
