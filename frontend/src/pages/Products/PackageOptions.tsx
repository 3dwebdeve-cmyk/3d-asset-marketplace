import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { getBundleQuote } from '../../api/cartApi'
import { freeDownloadUrl } from '../../api/productsApi'
import { AuthEntryButton } from '../../components/auth/AuthEntryButton'
import { LayersIcon } from '../../components/categoryIcons'
import { WithdrawalWaiverNotice } from '../../components/commerce/WithdrawalWaiver'
import { Button } from '../../components/ui/Button'
import { useBuyNow } from '../../hooks/useBuyNow'
import { useCart } from '../../hooks/useCart'
import { useOwnedItems } from '../../hooks/useOwnedItems'
import { useCartUiStore } from '../../store/cartUiStore'
import { formatDateTime, formatFileSize, formatMoney } from '../../lib/format'
import { packageContentsText } from '../../lib/modelDetails'
import type { LineKind, PackageKind } from '../../lib/packages'
import { formatSaleEnd } from '../../lib/pricing'
import type { DownloadFile } from '../../types/download'
import type { BundleOffer, PublicProductDetail, PublicProductPackage } from '../../types/product'

interface PackageOptionsProps {
  product: Pick<PublicProductDetail, 'id' | 'slug' | 'name' | 'currency' | 'packages' | 'bundle'>
  /** A free model: every package is a free download, with no cart or checkout. */
  isFree: boolean
  /** What the buyer pressed to get here: Buy now (pay at once) or Add to cart. */
  intent?: 'buy' | 'cart'
  /** Close the popup around these options, before the cart panel opens. */
  onLeave?: () => void
}

const ALL_VARIATIONS: LineKind = 'bundle'
const WHOLE: PackageKind = 'whole'

/** A model's only package starts ticked; with several, the buyer picks. */
function startTicked(packages: PublicProductPackage[]): ReadonlySet<PackageKind> {
  return new Set(packages.length === 1 ? [packages[0].kind] : [])
}

function ArrowIcon() {
  return (
    <svg className="package-options__button-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12h16M13 5l7 7-7 7" />
    </svg>
  )
}

function CartIcon() {
  return (
    <svg className="package-options__button-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="17" cy="20" r="1.5" />
      <path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h7.4a1.5 1.5 0 0 0 1.5-1.2L20 8H7" />
    </svg>
  )
}

function DownloadsLeftNote({ file }: { file: DownloadFile | null }) {
  if (!file) return null
  if (!file.can_download) return null
  return (
    <span className="package-options__downloads-left">
      Download as often as you need
      {file.downloads_expire_at ? (
        <time dateTime={file.downloads_expire_at}>Until {formatDateTime(file.downloads_expire_at)}</time>
      ) : null}
    </span>
  )
}

function PackagePrice({ item, currency }: { item: PublicProductPackage; currency: string }) {
  if (item.discount_price) {
    return (
      <span className="package-options__price">
        <span className="package-options__price-current">{formatMoney(item.discount_price, currency)}</span>{' '}
        <s className="package-options__price-original">{formatMoney(item.price, currency)}</s>
        {item.sale_ends_at ? (
          <span className="package-options__sale-ends">Until {formatSaleEnd(item.sale_ends_at)}</span>
        ) : null}
      </span>
    )
  }
  return <span className="package-options__price-current">{formatMoney(item.price, currency)}</span>
}

/**
 * The model's packages: one row each with its contents, size and price. With several, the buyer
 * ticks the ones they want; a single one needs no tick and just shows what is inside. Then Buy
 * now goes straight to payment, or Add to cart puts them in the cart, as `intent` says. When
 * every variation is offered, ticking all of them costs the All variations price. Owned
 * packages offer the download.
 */
export function PackageOptions({ product, isFree, intent = 'buy', onLeave }: PackageOptionsProps) {
  const location = useLocation()
  const { isSignedIn, isInCart, addPackages, isPending, addPackagesErrorMessage } = useCart()
  const { ownedPackages, ownedLoaded, libraryFile } = useOwnedItems()
  const { buyNow, isRedirecting, errorMessage: buyErrorMessage } = useBuyNow()
  const [ticked, setTicked] = useState<ReadonlySet<PackageKind>>(() => startTicked(product.packages))

  const owned = isSignedIn ? ownedPackages(product.id) : new Set<PackageKind>()
  const ownsEverything = product.packages.length > 0 && product.packages.every((item) => owned.has(item.kind))
  const inCart = (kind: LineKind) => isSignedIn && isInCart('product', product.id, kind)
  // In the cart is not bought: such a package stays tickable, so Buy now is always reachable.
  const buyable = (kind: PackageKind) => !owned.has(kind)
  const selected = product.packages.filter((item) => ticked.has(item.kind) && buyable(item.kind))
  const total = selected.reduce((sum, item) => sum + Number(item.effective_price), 0)
  const busy = isPending || isRedirecting
  const openCartDrawer = useCartUiStore((state) => state.openDrawer)
  const openCart = () => {
    onLeave?.()
    openCartDrawer()
  }
  const single = product.packages.length === 1
  const forCart = intent === 'cart'

  // A buyer who owns some packages is offered only the rest: ask the server for that price.
  const ownsSome = isSignedIn && owned.size > 0
  const restOffer = useQuery({
    queryKey: ['bundle-quote', product.id],
    queryFn: () => getBundleQuote(product.id),
    enabled: ownsSome && !isFree && !ownsEverything,
  })
  // Until the buyer's library has loaded, the offer is not known: show none rather than the wrong price.
  const offer: BundleOffer | undefined = !ownedLoaded ? undefined : ownsSome ? restOffer.data : product.bundle

  if (product.packages.length === 0) {
    return <p className="package-options__empty">This model is not for sale yet.</p>
  }

  // Whole File (sold beside one variation) already holds that variation: ticking one unticks the other.
  const toggle = (kind: PackageKind) =>
    setTicked((current) => {
      if (current.has(kind)) {
        const next = new Set(current)
        next.delete(kind)
        return next
      }
      if (kind === WHOLE) return new Set([kind])
      const next = new Set(current)
      next.delete(WHOLE)
      next.add(kind)
      return next
    })

  const selectedKinds = selected.map((item) => item.kind)
  const allVariationsInCart = inCart(ALL_VARIATIONS)
  const showAllVariations = !isFree && !ownsEverything && offer?.eligible === true
  // Every package the bundle covers is ticked: the buyer pays the All variations price, not the sum.
  const allTicked =
    showAllVariations &&
    offer !== undefined &&
    offer.kinds.length > 0 &&
    selectedKinds.length === offer.kinds.length &&
    offer.kinds.every((kind) => selectedKinds.includes(kind))
  const payAsBundle = allTicked && offer !== undefined
  const bundleAlreadyInCart = payAsBundle && allVariationsInCart
  const payKinds: LineKind[] = payAsBundle ? [ALL_VARIATIONS] : selectedKinds
  // Adding a line that is already there would raise its quantity: add only the others.
  const kindsToAdd = payKinds.filter((kind) => !inCart(kind))
  const hasSelection = selected.length > 0
  const anyInCart = allVariationsInCart || product.packages.some((item) => inCart(item.kind))
  const errorMessage = forCart ? addPackagesErrorMessage : buyErrorMessage
  const error = errorMessage ? (
    <p className="package-options__error" role="alert">{errorMessage}</p>
  ) : null
  const goToCart = (
    <Button type="button" variant="secondary" onClick={openCart}>
      <CartIcon />
      Go to cart
    </Button>
  )

  return (
    <section className="package-options" aria-labelledby={`package-options-${product.id}`}>
      <h2 id={`package-options-${product.id}`} className="package-options__title">
        {isFree ? 'Free downloads' : single ? 'What you get' : 'Choose your packages'}
      </h2>
      <ul className="package-options__list">
        {product.packages.map((item) => {
          const id = `package-${product.id}-${item.kind}`
          const isOwned = owned.has(item.kind)
          const isInCartNow = forCart && !isOwned && inCart(item.kind)
          const tickable = !isFree && !single && buyable(item.kind)
          return (
            <li key={item.kind} className={`package-options__row${isOwned && !isFree ? ' package-options__row--owned' : ''}`}>
              <div className="package-options__main">
                {tickable ? (
                  <input
                    id={id}
                    type="checkbox"
                    className="package-options__check"
                    checked={ticked.has(item.kind)}
                    onChange={() => toggle(item.kind)}
                    disabled={busy}
                  />
                ) : null}
                <div className="package-options__text">
                  {tickable ? (
                    <label htmlFor={id} className="package-options__label">{item.label}</label>
                  ) : (
                    <span className="package-options__label">{item.label}</span>
                  )}
                  <p className="package-options__description">{item.description}</p>
                  {packageContentsText(item.contents) ? (
                    <p className="package-options__contents">
                      <span className="package-options__contents-label">In the zip:</span>{' '}
                      {packageContentsText(item.contents)}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="package-options__side">
                <span className="package-options__size">{formatFileSize(item.file_size)}</span>
                {isFree ? (
                  <a className="ui-button ui-button--primary package-options__action" href={freeDownloadUrl(product.slug, item.kind)}>
                    Free download
                  </a>
                ) : isOwned ? (
                  <>
                    <Link className="ui-button ui-button--secondary package-options__action" to="/dashboard/downloads">
                      Download
                    </Link>
                    <DownloadsLeftNote file={libraryFile('product', product.id, item.kind)} />
                  </>
                ) : (
                  <>
                    <PackagePrice item={item} currency={product.currency} />
                    {isInCartNow ? (
                      <button type="button" className="package-options__in-cart" onClick={openCart}>In cart</button>
                    ) : null}
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {showAllVariations && offer ? (
        <div className={`package-options__bundle${payAsBundle ? ' package-options__bundle--active' : ''}`}>
          <h3 className="package-options__bundle-title">All variations</h3>
          <p className="package-options__bundle-description">
            {offer.kinds.length} packages in one download (the whole zip), with {offer.discount_percent}% off the total.
          </p>
          <p className="package-options__bundle-price">
            <s className="package-options__price-original">{formatMoney(offer.subtotal, product.currency)}</s>{' '}
            <span className="package-options__price-current">{formatMoney(offer.price, product.currency)}</span>
          </p>
        </div>
      ) : null}

      {isFree ? null : ownsEverything ? (
        <p className="package-options__owned">
          <LayersIcon className="package-options__owned-icon" />
          You own every package of this model.
        </p>
      ) : (
        <div className="package-options__footer">
          <p className="package-options__total" aria-live="polite">
            {!hasSelection ? (
              'Tick the packages you want.'
            ) : payAsBundle && offer ? (
              <>
                All {offer.kinds.length} packages, {offer.discount_percent}% off:{' '}
                <s className="package-options__price-original">{formatMoney(offer.subtotal, product.currency)}</s>{' '}
                <span className="package-options__total-pay">{formatMoney(offer.price, product.currency)}</span>
              </>
            ) : (
              `${selected.length} package${selected.length === 1 ? '' : 's'}: ${formatMoney(total.toFixed(2), product.currency)}`
            )}
          </p>
          {/* A guest always sees the sign-in button, ticked or not: buying a paid model needs an account. */}
          {!isSignedIn ? (
            <AuthEntryButton
              mode="login"
              returnTo={location.pathname}
              className="ui-button ui-button--primary package-options__sign-in"
            >
              Sign in to buy
            </AuthEntryButton>
          ) : forCart ? (
            <>
              {bundleAlreadyInCart ? (
                <p className="package-options__total">All variations is in your cart.</p>
              ) : null}
              {error}
              <div className="package-options__actions">
                {hasSelection && kindsToAdd.length === 0 ? null : (
                  <Button
                    type="button"
                    isLoading={isPending}
                    disabled={busy || !hasSelection}
                    onClick={() => addPackages(product.id, kindsToAdd, openCart)}
                  >
                    <CartIcon />
                    Add to cart
                  </Button>
                )}
                {(hasSelection ? kindsToAdd.length === 0 : anyInCart) ? goToCart : null}
              </div>
            </>
          ) : (
            <>
              <WithdrawalWaiverNotice action="Buy now" />
              {error}
              <div className="package-options__actions">
                <Button
                  type="button"
                  isLoading={isRedirecting}
                  disabled={busy || !hasSelection}
                  onClick={() => buyNow('product', product.id, payKinds)}
                >
                  Buy now
                  <ArrowIcon />
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
