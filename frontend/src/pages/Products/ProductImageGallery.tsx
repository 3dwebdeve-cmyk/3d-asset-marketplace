import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react'
import { Link } from 'react-router-dom'

import { SizedImage } from '../../components/SizedImage'
import { LazyModelViewer } from '../../components/viewer/LazyModelViewer'
import type { ModelViewerProps } from '../../components/viewer/ModelViewer'
import { isSafePreviewModelUrl } from '../../components/viewer/isSafePreviewModelUrl'
import type { ProductImage } from '../../types/product'
import { pictureCopy, STAGE_SIZES, STAGE_WIDTHS, THUMBNAIL_WIDTH } from '../../lib/pictureCopies'
import { productGalleryImages, type GalleryImage } from '../../lib/productPage'
import { ProductImagePreview } from './ProductImagePreview'
import { hasSpin } from '../../lib/spin'
import { ProductSpinViewer } from './ProductSpinViewer'
import { ZoomableImage } from './ZoomableImage'

type StageViewMode = 'model' | 'image' | 'spin' | 'customise'

/** One item of the stage, in gallery order: see buildStageItems. */
type StageItem = { mode: 'model' } | { mode: 'spin' } | { mode: 'customise' } | { mode: 'image'; index: number }

/** The last gallery item: a link to ask for this one model or plugin to be customised. */
export interface GalleryCustomiseCard {
  href: string
  itemLabel: 'model' | 'plugin'
}

interface ProductImageGalleryProps {
  productName: string
  thumbnail: string
  images: ProductImage[]
  previewModelUrl: string
  viewerPresentation?: ModelViewerProps['presentation']
  /** 360° frames; the 360° item appears only with all 36. It is second, never first. */
  spinImages?: string[]
  showStageChrome?: boolean
  showPreviewModeThumbs?: boolean
  stageOverlays?: ReactNode
  heading?: ReactNode
  description?: ReactNode
  preferImagePreview?: boolean
  customise?: GalleryCustomiseCard
}


/** Width ÷ height of the stage until the first render's real shape is known. */
const DEFAULT_STAGE_RATIO = 1.9
const MIN_STAGE_RATIO = 0.5
const MAX_STAGE_RATIO = 3
const stageRatioCache = new Map<string, number>()

function clampStageRatio(ratio: number): number {
  return Math.min(MAX_STAGE_RATIO, Math.max(MIN_STAGE_RATIO, ratio))
}

/**
 * The real shape of the product's first render, so the stage (3D viewer, 360° and
 * images alike) hugs it at every screen size with no empty bands around it.
 */
function useStageRatio(image: GalleryImage | undefined): number {
  const src = image?.src
  const known = image?.aspectRatio && Number.isFinite(image.aspectRatio) && image.aspectRatio > 0
    ? clampStageRatio(image.aspectRatio)
    : undefined
  const [measured, setMeasured] = useState<{ src: string; ratio: number } | null>(null)

  useEffect(() => {
    if (!src || known !== undefined || stageRatioCache.has(src) || typeof Image === 'undefined') return
    let cancelled = false
    const probe = new Image()
    probe.decoding = 'async'
    probe.onload = () => {
      if (cancelled || !probe.naturalWidth || !probe.naturalHeight) return
      const ratio = clampStageRatio(probe.naturalWidth / probe.naturalHeight)
      stageRatioCache.set(src, ratio)
      setMeasured({ src, ratio })
    }
    const copy = pictureCopy(src, THUMBNAIL_WIDTH)
    if (copy !== src) probe.onerror = () => { if (!cancelled) probe.src = src }
    probe.src = copy
    return () => {
      cancelled = true
      probe.onload = null
      probe.onerror = null
    }
  }, [src, known])

  if (known !== undefined) return known
  if (!src) return DEFAULT_STAGE_RATIO
  return stageRatioCache.get(src) ?? (measured?.src === src ? measured.ratio : DEFAULT_STAGE_RATIO)
}

/**
 * The 3D preview (when there is one), then the images, with the 360° always second:
 * after the 3D preview, or after the first image when there is no 3D preview.
 * The customise card, when there is one, is always last.
 */
function buildStageItems(hasModel: boolean, hasSpinView: boolean, imageCount: number, hasCustomise = false): StageItem[] {
  const items: StageItem[] = [
    ...(hasModel ? [{ mode: 'model' as const }] : []),
    ...Array.from({ length: imageCount }, (_, index) => ({ mode: 'image' as const, index })),
  ]
  if (hasSpinView) {
    items.splice(Math.min(1, items.length), 0, { mode: 'spin' })
  }
  if (hasCustomise) {
    items.push({ mode: 'customise' })
  }
  return items
}

export function ProductImageGallery({
  productName,
  thumbnail,
  images,
  previewModelUrl,
  viewerPresentation,
  spinImages,
  showStageChrome = false,
  showPreviewModeThumbs = false,
  stageOverlays,
  heading,
  description,
  preferImagePreview = false,
  customise,
}: ProductImageGalleryProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const thumbnailRailRef = useRef<HTMLElement>(null)
  const thumbnailsRef = useRef<HTMLUListElement>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const galleryId = useId()
  const hasSafePreviewModel = isSafePreviewModelUrl(previewModelUrl)
  const hasSpinView = hasSpin(spinImages)

  // Warm the preview GLB in the HTTP cache without pulling Three.js into this chunk.
  useEffect(() => {
    const url = previewModelUrl.trim()
    if (preferImagePreview || !isSafePreviewModelUrl(url) || typeof fetch !== 'function') {
      return
    }
    const controller = new AbortController()
    void fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    }).catch(() => {
      // Preload is best-effort; the viewer will surface real load errors.
    })
    return () => controller.abort()
  }, [previewModelUrl, preferImagePreview])

  const galleryImages = useMemo(
    () => productGalleryImages(productName, thumbnail, images),
    [productName, thumbnail, images],
  )

  const [viewMode, setViewMode] = useState<StageViewMode>(() => {
    if (preferImagePreview && galleryImages.length > 0) return 'image'
    return hasSafePreviewModel ? 'model' : 'image'
  })
  const [activeIndex, setActiveIndex] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [imgErrorIds, setImgErrorIds] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    if (preferImagePreview && galleryImages.length > 0) {
      setViewMode('image')
    } else if (hasSafePreviewModel) {
      setViewMode('model')
    } else {
      setViewMode('image')
    }
  }, [hasSafePreviewModel, previewModelUrl, preferImagePreview, galleryImages.length])

  const safeIndex = galleryImages.length === 0 ? 0 : Math.min(activeIndex, galleryImages.length - 1)
  const activeImage = galleryImages[safeIndex] ?? null
  const activeFailed = activeImage ? imgErrorIds.has(activeImage.id) : true
  const showModelStage = hasSafePreviewModel && viewMode === 'model'
  const showSpinStage = hasSpinView && viewMode === 'spin'
  const hasCustomise = Boolean(customise)
  const showCustomiseStage = hasCustomise && viewMode === 'customise'
  const showImageStage = !showModelStage && !showSpinStage && !showCustomiseStage
  // The first render that loads: behind the 360° thumbnail and the customise card.
  const firstWorkingImage = galleryImages.find((image) => !imgErrorIds.has(image.id))
  const stageRatio = useStageRatio(firstWorkingImage)

  const markFailed = useCallback((id: string) => {
    setImgErrorIds((current) => {
      if (current.has(id)) {
        return current
      }
      const next = new Set(current)
      next.add(id)
      return next
    })
  }, [])

  const openLightbox = useCallback(() => {
    if (!activeImage || activeFailed) {
      return
    }
    setLightboxOpen(true)
  }, [activeImage, activeFailed])

  const closeLightbox = useCallback(() => {
    setLightboxOpen(false)
  }, [])

  // Previous / Next and the thumbnails walk one list that loops (see buildStageItems).
  const stageItems = useMemo(
    () => buildStageItems(hasSafePreviewModel, hasSpinView, galleryImages.length, hasCustomise),
    [hasSafePreviewModel, hasSpinView, galleryImages.length, hasCustomise],
  )

  const totalCount = stageItems.length || 1
  const currentMode: StageViewMode = showModelStage
    ? 'model'
    : showSpinStage ? 'spin' : showCustomiseStage ? 'customise' : 'image'
  const stageIndex = stageItems.findIndex((item) =>
    item.mode === 'image' ? currentMode === 'image' && item.index === safeIndex : item.mode === currentMode,
  )

  const moveStage = useCallback((offset: number) => {
    if (stageItems.length <= 1) {
      return
    }
    const from = Math.max(0, stageIndex)
    const target = stageItems[(from + offset + stageItems.length) % stageItems.length]
    if (target.mode === 'image') {
      setActiveIndex(target.index)
    }
    setViewMode(target.mode)
  }, [stageItems, stageIndex])

  const showPrevious = useCallback(() => moveStage(-1), [moveStage])
  const showNext = useCallback(() => moveStage(1), [moveStage])

  const selectImage = useCallback((index: number) => {
    setActiveIndex(index)
    setViewMode('image')
  }, [])

  // The fullscreen image view stays within images; stage navigation includes all media.
  const stepLightbox = useCallback((direction: number) => {
    if (galleryImages.length > 0) {
      selectImage((safeIndex + direction + galleryImages.length) % galleryImages.length)
    }
  }, [galleryImages.length, safeIndex, selectImage])

  const stagePosition = Math.max(0, stageIndex) + 1

  const hasThumbnails = galleryImages.length > 0 || hasCustomise ||
    (showPreviewModeThumbs && (hasSafePreviewModel || hasSpinView))

  // Swipe left or right on a render or the customise card to move through the gallery.
  const swipeHandlers = {
    onTouchStart: (event: TouchEvent) => {
      swiped.current = false
      const touch = event.touches.length === 1 ? event.touches[0] : null
      touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null
    },
    onTouchMove: (event: TouchEvent) => {
      if (event.touches.length !== 1) touchStart.current = null
    },
    onTouchCancel: () => { touchStart.current = null },
    onTouchEnd: (event: TouchEvent) => {
      const start = touchStart.current
      touchStart.current = null
      const touch = event.changedTouches[0]
      if (!start || !touch || event.touches.length > 0 || totalCount <= 1) return
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) return
      swiped.current = true
      if (dx < 0) showNext()
      else showPrevious()
    },
  }

  useEffect(() => {
    const rail = thumbnailRailRef.current
    const strip = thumbnailsRef.current
    if (!rail || !strip) return

    let frame: number | null = null
    let target = strip.scrollLeft
    let start = target
    let startedAt = 0
    let direction = 0
    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      target = strip.scrollLeft
    }
    const animate = (now: number) => {
      target = Math.min(target, Math.max(0, strip.scrollWidth - strip.clientWidth))
      const progress = Math.min(1, (now - startedAt) / 380)
      // Ease out like a gently settling carousel, without overshooting an edge.
      strip.scrollLeft = start + (target - start) * (1 - Math.pow(1 - progress, 3))
      frame = progress < 1 ? requestAnimationFrame(animate) : null
    }

    const onWheel = (event: WheelEvent) => {
      // Leave browser zoom and native horizontal trackpad gestures alone.
      if (event.ctrlKey || event.metaKey) return
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        stop()
        return
      }
      const maxScroll = strip.scrollWidth - strip.clientWidth
      if (maxScroll <= 0 || !event.cancelable) return

      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1)
      if ((delta < 0 && strip.scrollLeft <= 0) || (delta > 0 && strip.scrollLeft >= maxScroll - 1)) return

      event.preventDefault()
      if (frame === null || Math.sign(delta) !== direction) target = strip.scrollLeft
      target = Math.max(0, Math.min(maxScroll, target + delta))
      direction = Math.sign(delta)
      if (frame !== null) cancelAnimationFrame(frame)
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        strip.scrollLeft = target
        frame = null
        return
      }
      start = strip.scrollLeft
      startedAt = performance.now()
      frame = requestAnimationFrame(animate)
    }

    // A non-passive listener is required to prevent vertical page scrolling.
    rail.addEventListener('wheel', onWheel, { passive: false })
    rail.addEventListener('pointerdown', stop)
    rail.addEventListener('touchstart', stop, { passive: true })
    return () => {
      stop()
      rail.removeEventListener('wheel', onWheel)
      rail.removeEventListener('pointerdown', stop)
      rail.removeEventListener('touchstart', stop)
    }
  }, [hasThumbnails, stagePosition])

  // Move only the thumbnail strip, never the page, when the selected preview changes.
  const revealSelectedThumbnail = useCallback(() => {
    const strip = thumbnailsRef.current
    const selected = strip?.querySelector<HTMLButtonElement>('[aria-current="true"]')
    if (!strip || !selected) return
    const stripBounds = strip.getBoundingClientRect()
    const selectedBounds = selected.getBoundingClientRect()
    const inset = 4 // Keep the active outline inside the scroll viewport.
    let offset = 0
    if (selectedBounds.left < stripBounds.left + inset) {
      offset = selectedBounds.left - stripBounds.left - inset
    } else if (selectedBounds.right > stripBounds.right - inset) {
      offset = selectedBounds.right - stripBounds.right + inset
    }
    if (offset) {
      strip.scrollTo?.({
        left: strip.scrollLeft + offset,
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
    }
  }, [])

  useEffect(() => {
    revealSelectedThumbnail()
  }, [stagePosition, galleryImages, imgErrorIds, showPreviewModeThumbs, revealSelectedThumbnail])

  useEffect(() => {
    const strip = thumbnailsRef.current
    if (!strip || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(revealSelectedThumbnail)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [hasThumbnails, revealSelectedThumbnail])

  useEffect(() => {
    if (!lightboxOpen) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeLightbox()
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        stepLightbox(-1)
        return
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        stepLightbox(1)
      }
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [lightboxOpen, closeLightbox, stepLightbox])

  return (
    <div
      className="product-detail-gallery"
      style={{ '--stage-ratio': String(stageRatio) } as CSSProperties}
    >
      {heading}
      <div
        className={`product-detail-stage${showImageStage && !activeFailed ? ' product-detail-stage--image' : ''}`}
        ref={stageRef}
        role="region"
        aria-label={`${productName} media gallery`}
        tabIndex={0}
        onKeyDown={(event) => {
          if (lightboxOpen || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          // Arrow keys inside the model and 360° view belong to their own controls.
          if ((event.target as HTMLElement).closest('.product-detail-stage__viewer, .product-spin, input, textarea, select, [contenteditable="true"]')) return
          if (totalCount <= 1 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          if (event.key === 'ArrowLeft') showPrevious()
          else showNext()
        }}
      >
        {showModelStage ? (
          <div className="product-detail-stage__viewer">
            <LazyModelViewer
              modelUrl={previewModelUrl.trim()}
              presentation={viewerPresentation}
              ariaLabel={`Interactive 3D preview of ${productName}`}
            />
          </div>
        ) : showSpinStage && spinImages ? (
          <div className="product-detail-stage__spin">
            <ProductSpinViewer key={spinImages[0]} images={spinImages} productName={productName} />
          </div>
        ) : showCustomiseStage && customise ? (
          <div className="product-detail-stage__customise" {...swipeHandlers}>
            {firstWorkingImage ? (
              <SizedImage
                className="product-detail-stage__customise-backdrop"
                src={firstWorkingImage.src}
                widths={STAGE_WIDTHS}
                sizes={STAGE_SIZES}
                alt=""
                aria-hidden="true"
                onError={() => markFailed(firstWorkingImage.id)}
              />
            ) : null}
            <div className="product-detail-stage__customise-body">
              <p className="product-detail-stage__customise-title">Want this {customise.itemLabel} customised?</p>
              <Link
                to={customise.href}
                className="product-detail-stage__customise-button"
                onClick={(event) => {
                  // A swipe that ends on the button moves the gallery; it does not open the form.
                  if (swiped.current) {
                    swiped.current = false
                    event.preventDefault()
                  }
                }}
              >
                Customise this {customise.itemLabel}
              </Link>
            </div>
          </div>
        ) : !activeImage || activeFailed ? (
          <div
            className="product-detail-stage__empty"
            role="img"
            aria-label={`${productName} has no preview image`}
          >
            <p className="product-detail-stage__empty-title">No preview image</p>
            <p className="product-detail-stage__empty-body">
              {hasSafePreviewModel
                ? 'Interactive preview model is loading when available.'
                : 'No preview image or model is available for this product yet.'}
            </p>
          </div>
        ) : (
          <button
            type="button"
            className="product-detail-stage__main"
            onPointerDown={(event) => {
              if (event.pointerType === 'mouse') swiped.current = false
            }}
            onClick={() => {
              if (swiped.current) { swiped.current = false; return }
              openLightbox()
            }}
            {...swipeHandlers}
            aria-label={`View larger image of ${productName}`}
            aria-controls={`${galleryId}-lightbox`}
            aria-expanded={lightboxOpen}
          >
            <ProductImagePreview
              key={activeImage.src}
              src={activeImage.src}
              alt={activeImage.alt}
              edgeColors={activeImage.edgeColors}
              onError={() => markFailed(activeImage.id)}
            />
          </button>
        )}

        {totalCount > 1 ? (
          <span className="product-detail-stage__counter" role="status" aria-live="polite" aria-atomic="true">
            <span className="product-detail-stage__counter-label">Preview </span>{stagePosition} / {totalCount}
          </span>
        ) : null}
        {showStageChrome && stageOverlays ? (
          <div className="product-detail-stage__overlays">{stageOverlays}</div>
        ) : null}
      </div>

      {hasThumbnails ? (
        <section ref={thumbnailRailRef} className="product-detail-gallery__rail" aria-label="Gallery thumbnails">
          <div className="product-detail-gallery__rail-controls">
            <button
              type="button"
              className="product-detail-gallery__rail-nav"
              aria-label="Previous gallery item"
              aria-controls={`${galleryId}-thumbnails`}
              disabled={totalCount <= 1}
              onClick={showPrevious}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg>
            </button>
        <ul
          ref={thumbnailsRef}
          id={`${galleryId}-thumbnails`}
          className="product-detail-gallery__thumbs"
          aria-label="Product image thumbnails"
        >
          {stageItems.map((item) => {
            if (item.mode === 'model') {
              return showPreviewModeThumbs ? (
                <li key="model">
                  <button
                    type="button"
                    className={`product-detail-gallery__thumb${
                      showModelStage ? ' product-detail-gallery__thumb--active' : ''
                    }`}
                    onClick={() => setViewMode('model')}
                    aria-label="Show 3D preview"
                    aria-current={showModelStage ? 'true' : undefined}
                  >
                    <span className="product-detail-gallery__thumb-3d">
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 10 9-5M12 12 3 7m9 5v10" />
                      </svg>
                      <span>3D</span>
                    </span>
                  </button>
                </li>
              ) : null
            }

            if (item.mode === 'customise') {
              return customise ? (
                <li key="customise">
                  <button
                    type="button"
                    className={`product-detail-gallery__thumb product-detail-gallery__thumb--customise${
                      showCustomiseStage ? ' product-detail-gallery__thumb--active' : ''
                    }`}
                    onClick={() => setViewMode('customise')}
                    aria-label={`Show how to customise this ${customise.itemLabel}`}
                    aria-current={showCustomiseStage ? 'true' : undefined}
                  >
                    {firstWorkingImage ? (
                      <SizedImage
                        src={firstWorkingImage.src}
                        widths={[THUMBNAIL_WIDTH]}
                        alt={`${firstWorkingImage.alt} thumbnail`}
                        aria-hidden="true"
                        width={240}
                        height={240}
                        className="product-detail-gallery__thumb-image"
                        onError={() => markFailed(firstWorkingImage.id)}
                      />
                    ) : null}
                    <span className="product-detail-gallery__thumb-3d">
                      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
                        <path d="m13.5 6.5 4 4" />
                      </svg>
                      <span>Custom</span>
                    </span>
                  </button>
                </li>
              ) : null
            }

            if (item.mode === 'spin') {
              const backgroundImage = firstWorkingImage
              return showPreviewModeThumbs ? (
                <li key="spin">
                  <button
                    type="button"
                    className={`product-detail-gallery__thumb product-detail-gallery__thumb--spin${
                      showSpinStage ? ' product-detail-gallery__thumb--active' : ''
                    }`}
                    onClick={() => setViewMode('spin')}
                    aria-label="Show 360° view"
                    aria-current={showSpinStage ? 'true' : undefined}
                  >
                    {backgroundImage ? (
                      <SizedImage
                        src={backgroundImage.src}
                        widths={[THUMBNAIL_WIDTH]}
                        alt={`${backgroundImage.alt} thumbnail`}
                        aria-hidden="true"
                        width={240}
                        height={240}
                        className="product-detail-gallery__thumb-image"
                        onError={() => markFailed(backgroundImage.id)}
                      />
                    ) : null}
                    <span className="product-detail-gallery__thumb-3d">
                      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.5 8.6C20 9.5 21.5 10.7 21.5 12c0 2.8-4.3 5-9.5 5s-9.5-2.2-9.5-5 4.3-5 9.5-5" />
                        <path d="m10 5 2 2-2 2" />
                      </svg>
                      <span>360°</span>
                    </span>
                  </button>
                </li>
              ) : null
            }

            const { index } = item
            const image = galleryImages[index]
            if (imgErrorIds.has(image.id)) return null

            return (
              <li key={image.id}>
                <button
                  type="button"
                  className={`product-detail-gallery__thumb${
                    showImageStage && index === safeIndex
                      ? ' product-detail-gallery__thumb--active'
                      : ''
                  }`}
                  onClick={() => selectImage(index)}
                  aria-label={`Show image ${index + 1} of ${galleryImages.length}`}
                  aria-current={showImageStage && index === safeIndex ? 'true' : undefined}
                >
                  <SizedImage
                    src={image.src}
                    widths={[THUMBNAIL_WIDTH]}
                    alt={`${image.alt} thumbnail`}
                    aria-hidden="true"
                    width={240}
                    height={240}
                    className="product-detail-gallery__thumb-image"
                    loading="lazy"
                    decoding="async"
                    onError={() => markFailed(image.id)}
                  />
                </button>
              </li>
            )
          })}
        </ul>
            <button
              type="button"
              className="product-detail-gallery__rail-nav"
              aria-label="Next gallery item"
              aria-controls={`${galleryId}-thumbnails`}
              disabled={totalCount <= 1}
              onClick={showNext}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
            </button>
          </div>
        </section>
      ) : null}

      {description}
      {lightboxOpen && activeImage && !activeFailed ? (
        <div
          id={`${galleryId}-lightbox`}
          className="product-detail-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`${productName} image viewer`}
        >
          <button
            type="button"
            className="product-detail-lightbox__backdrop"
            aria-label="Close image viewer"
            onClick={closeLightbox}
          />
          <div className="product-detail-lightbox__content">
            <button
              type="button"
              className="product-detail-lightbox__close"
              onClick={closeLightbox}
              aria-label="Close image viewer"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
            <ZoomableImage
              key={activeImage.src}
              src={activeImage.src}
              alt={activeImage.alt}
            />
            {galleryImages.length > 1 ? (
              <>
                <button
                  type="button"
                  className="product-detail-lightbox__nav product-detail-lightbox__nav--prev"
                  onClick={() => stepLightbox(-1)}
                  aria-label="Previous image"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m14 6-6 6 6 6" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="product-detail-lightbox__nav product-detail-lightbox__nav--next"
                  onClick={() => stepLightbox(1)}
                  aria-label="Next image"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m10 6 6 6-6 6" />
                  </svg>
                </button>
              </>
            ) : null}
            <p className="product-detail-lightbox__counter" role="status" aria-live="polite" aria-atomic="true">
              {safeIndex + 1} / {galleryImages.length}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
