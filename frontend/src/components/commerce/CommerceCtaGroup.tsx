import { Link, useLocation } from 'react-router-dom'

import { AuthEntryButton } from '../auth/AuthEntryButton'
import { AddToCartButton } from '../cart/AddToCartButton'
import { Button } from '../ui/Button'
import { WishlistToggle } from '../wishlist/WishlistToggle'
import { WithdrawalWaiverNotice } from './WithdrawalWaiver'
import { useBuyNow } from '../../hooks/useBuyNow'
import { useOwnedItems } from '../../hooks/useOwnedItems'
import { downloadDeadlineLabel } from '../../lib/downloadTerms'
import { useAuthStore } from '../../store/authStore'

export type CommerceCtaVariant = 'buybox' | 'stacked'

/** A plugin's buy box. A model is sold per package on its page (PackageOptions). */
export interface CommerceCtaGroupProps {
  productType: 'plugin'
  productId: string
  productName: string
  productSlug: string
  variant?: CommerceCtaVariant
  showWishlist?: boolean
  showCheckoutNote?: boolean
  showShare?: boolean
  useStandardGuestLabels?: boolean
}

export function CommerceCtaGroup({
  productType,
  productId,
  productName,
  productSlug,
  variant = 'stacked',
  showWishlist = false,
  showCheckoutNote = false,
  showShare = true,
  useStandardGuestLabels = false,
}: CommerceCtaGroupProps) {
  const location = useLocation()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const accessToken = useAuthStore((state) => state.accessToken)
  const { buyNow, isRedirecting } = useBuyNow()
  const { isOwned, downloadsLeft, downloadsExpireAt } = useOwnedItems()
  const isSignedIn = isAuthenticated && Boolean(accessToken)
  const owned = isSignedIn && isOwned(productType, productId)
  const left = owned ? downloadsLeft(productType, productId) : null
  const ownedNote = owned ? (
    <p className="product-detail-cta__owned">
      You already own this plugin
      {left !== null
        ? ` · ${left} ${left === 1 ? 'download' : 'downloads'} left, ${downloadDeadlineLabel(
            downloadsExpireAt(productType, productId),
          )}`
        : ''}
      .
    </p>
  ) : null
  const returnTo = location.pathname
  const pathSegment = 'plugins'
  const itemLabel = 'Plugin'
  const isBuybox = variant === 'buybox'
  const buyLabel = isBuybox ? 'Buy Now' : 'Buy now'
  const showCart = !owned

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/${pathSegment}/${productSlug}`

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl)
        return
      }
    } catch {
      // Fall through to prompt-based share.
    }

    window.prompt(`Copy this ${itemLabel.toLowerCase()} link:`, shareUrl)
  }

  const buyButton = owned ? (
    <Link
      to="/dashboard/downloads"
      className={
        isBuybox
          ? 'ui-button ui-button--primary product-detail-cta__full product-detail-cta__link'
          : 'ui-button ui-button--primary product-detail-cta__buy product-detail-cta__link'
      }
    >
      Download
    </Link>
  ) : isSignedIn ? (
    <Button
      type="button"
      className={isBuybox ? 'product-detail-cta__full' : 'product-detail-cta__buy'}
      isLoading={isRedirecting}
      onClick={() => buyNow(productType, productId)}
    >
      {buyLabel}
    </Button>
  ) : (
    <AuthEntryButton
      mode="login"
      returnTo={returnTo}
      className={
        isBuybox
          ? 'ui-button ui-button--primary product-detail-cta__full product-detail-cta__link'
          : 'ui-button ui-button--primary product-detail-cta__buy product-detail-cta__link'
      }
    >
      {useStandardGuestLabels ? (isBuybox ? 'Buy Now' : 'Buy now') : 'Sign in to buy'}
    </AuthEntryButton>
  )

  const shareControl = !showShare ? null : isBuybox ? (
    <button
      type="button"
      className="product-detail-cta__share-link"
      onClick={() => {
        void handleShare()
      }}
      aria-label={`Share link for ${productName}`}
    >
      Share
    </button>
  ) : (
    <Button
      type="button"
      variant="secondary"
      className="product-detail-cta__chip"
      onClick={() => {
        void handleShare()
      }}
      aria-label={`Share link for ${productName}`}
    >
      Share
    </Button>
  )

  // Only a signed-in buyer who does not own the plugin sees Buy Now, so only they need the box.
  const waiverField = isSignedIn && !owned ? <WithdrawalWaiverNotice action={buyLabel} /> : null

  if (isBuybox) {
    return (
      <div className="product-detail-cta product-detail-cta--buybox">
        {waiverField}
        <div className="product-detail-cta__actions">
          {buyButton}
          {!showCart ? null : (
            <AddToCartButton
              productType={productType}
              productId={productId}
              productName={productName}
              variant="full"
              guestLabel={useStandardGuestLabels ? 'Add to cart' : undefined}
            />
          )}
        </div>
        {ownedNote}
        {shareControl}
      </div>
    )
  }

  return (
    <div className="product-detail-cta">
      {waiverField}
      {buyButton}
      {ownedNote}

      <div className="product-detail-cta__secondary">
        {!showCart ? null : (
          <AddToCartButton
            productType={productType}
            productId={productId}
            productName={productName}
          />
        )}

        {showWishlist ? (
          <WishlistToggle
            productType={productType}
            productId={productId}
            productName={productName}
            variant="chip"
          />
        ) : null}

        {shareControl}
      </div>

      {showCheckoutNote ? (
        <p className="product-detail-cta__note">
          Buy now adds this item to your cart and opens Stripe checkout. Package downloads unlock
          after payment. No package files are exposed on this page.
        </p>
      ) : null}
    </div>
  )
}
