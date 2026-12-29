import { useState } from 'react'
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
import type { CartItem } from '../../types/cart'

/** One model (any of its variations) or one plugin per checkout: lines are grouped by item. */
function checkoutGroup(item: CartItem): string {
  return `${item.product_type}:${item.product_id}`
}

export function CartDrawer() {
  const isDrawerOpen = useCartUiStore((state) => state.isDrawerOpen)
  // The panel is mounted only while open, so the ticks start fresh each time.
  return isDrawerOpen ? <CartDrawerPanel /> : null
}

function CartDrawerPanel() {
  const closeDrawer = useCartUiStore((state) => state.closeDrawer)
  const { cart, isLoading, isError, error, isPending, updateQuantity, remove, clear, refetch } =
    useCart()
  const { startCheckout, isRedirecting } = useCheckout()

  // Until the customer ticks something, every available line of the first item is selected.
  const [ticked, setTicked] = useState<ReadonlySet<string> | null>(null)
  const available = (cart?.items ?? []).filter((item) => item.catalog?.is_available)
  const firstGroup = available[0] ? checkoutGroup(available[0]) : null
  const effectiveTicked =
    ticked ??
    new Set(available.filter((item) => checkoutGroup(item) === firstGroup).map((item) => item.id))
  const selected = available.filter((item) => effectiveTicked.has(item.id))
  const selectedGroup = selected[0] ? checkoutGroup(selected[0]) : null
  const hasSeveralLines = (cart?.items.length ?? 0) > 1
  const hasSeveralItems = new Set(available.map(checkoutGroup)).size > 1
  const toggle = (item: CartItem) => {
    if (selectedGroup && checkoutGroup(item) !== selectedGroup) {
      // Another model: it replaces the selection (one model per checkout).
      setTicked(new Set([item.id]))
      return
    }
    const next = new Set(effectiveTicked)
    if (!next.delete(item.id)) next.add(item.id)
    setTicked(next)
  }
  const isWholeCart = selected.length === (cart?.items.length ?? 0)
  const selectedTotal = selected.reduce((sum, item) => sum + Number(item.line_total ?? 0), 0)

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
                <div key={item.id} className="cart-drawer__line">
                  {hasSeveralLines ? (
                    <input
                      type="checkbox"
                      aria-label={`Buy ${item.catalog?.title ?? 'this item'}`}
                      checked={Boolean(item.catalog?.is_available) && effectiveTicked.has(item.id)}
                      disabled={!item.catalog?.is_available}
                      onChange={() => toggle(item)}
                    />
                  ) : null}
                  <CartLineItem
                    item={item}
                    currency={cart!.currency}
                    compact
                    isUpdating={isPending}
                    isRemoving={isPending}
                    onUpdateQuantity={updateQuantity}
                    onRemove={remove}
                  />
                </div>
              ))}
              <Button
                type="button"
                variant="secondary"
                className="cart-drawer__clear"
                isLoading={isPending}
                onClick={() => clear()}
              >
                Clear cart
              </Button>
            </div>
          )}
        </div>

        {hasItems && cart ? (
          <footer className="cart-drawer__footer">
            {isWholeCart && Number(cart.discount_amount) > 0 ? (
              <div className="cart-summary cart-summary--discount">
                <span>Discount</span>
                <strong>−{formatMoney(cart.discount_amount, cart.currency)}</strong>
              </div>
            ) : null}
            <div className="cart-summary cart-summary--total">
              <span>{isWholeCart ? 'Total' : 'Selected total'}</span>
              <strong>
                {formatMoney(isWholeCart ? cart.total : selectedTotal.toFixed(2), cart.currency)}
              </strong>
            </div>
            {hasSeveralItems ? (
              <p className="cart-summary__note">
                Check out one model (any of its variations) or one plugin at a time. The rest stay
                in your cart.
              </p>
            ) : null}
            <p className="cart-summary__note">
              By checking out you agree to our{' '}
              <Link className="auth-link" to="/terms" target="_blank" rel="noreferrer">
                Terms of Service
              </Link>{' '}
              and{' '}
              <Link className="auth-link" to="/privacy" target="_blank" rel="noreferrer">
                Privacy Policy
              </Link>
              .
            </p>
            <WithdrawalWaiverNotice action="Checkout securely" />
            <Button
              type="button"
              className="cart-checkout-button cart-checkout-button--secure"
              isLoading={isRedirecting}
              disabled={selected.length === 0}
              onClick={() =>
                startCheckout(
                  selected.map((item) => ({
                    product_type: item.product_type,
                    product_id: item.product_id,
                    ...(item.package_kind ? { package_kind: item.package_kind } : {}),
                  })),
                )
              }
            >
              Checkout securely •
            </Button>
          </footer>
        ) : null}
      </aside>
    </div>
  )
}
