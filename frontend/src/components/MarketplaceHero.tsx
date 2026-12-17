import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { HOME_HEADING } from '../lib/homeContent'
import { SERVER_CONTENT_START_CLASS } from './ui/Preloader'

interface TrendingTag {
  label: string
  search: string
}

interface SortPill {
  label: string
  ordering: string
}

/** How far the banner zooms in by the time it has scrolled out of view. */
const HERO_MAX_ZOOM = 0.22
/** Time constant of the zoom easing; larger feels softer and lags the scroll more. */
const HERO_ZOOM_SMOOTHING_MS = 90

const TRENDING_TAGS: readonly TrendingTag[] = [
  { label: '3D Models', search: '' },
  { label: 'Furniture', search: 'Furniture' },
  { label: 'Interior', search: 'Interior' },
  { label: 'Lighting', search: 'Lighting' },
  { label: 'Plants', search: 'Plants' },
]

const SORT_PILLS: readonly SortPill[] = [
  { label: 'Newest', ordering: '-created_at' },
  { label: 'Top Selling', ordering: '-total_downloads' },
  { label: 'Trending', ordering: '-review_count' },
]

function ArrowUpRightIcon({ size = 9 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <path d="M4 12 12 4M6 4h6v6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SearchIcon({ size = 18, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" strokeLinecap="round" />
    </svg>
  )
}

function ArrowRightIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path d="M5 12h14M14 7l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function MarketplaceHero() {
  const navigate = useNavigate()
  const stageRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const [searchInput, setSearchInput] = useState('')
  const [activeSort, setActiveSort] = useState<string>('-review_count')
  const [activeTag, setActiveTag] = useState<string | null>(null)

  // Only the hero that took over from the server's copy skips its arrive animation (motion.css);
  // once it leaves the page, the next visit animates as usual.
  useEffect(() => () => document.documentElement.classList.remove(SERVER_CONTENT_START_CLASS), [])

  // Use the same eased scroll position for the backdrop and headline layers.
  useEffect(() => {
    const stage = stageRef.current
    const backdrop = backdropRef.current
    if (!stage || !backdrop) return
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let distance = 1
    let target = 1
    let current = 1
    let frame: number | null = null
    let lastTime = 0
    const apply = () => {
      const scale = current.toFixed(4)
      backdrop.style.transform = `scale3d(${scale}, ${scale}, 1)`
      stage.style.setProperty('--hero-scroll-progress', ((current - 1) / HERO_MAX_ZOOM).toFixed(4))
    }
    const measure = () => {
      const rect = stage.getBoundingClientRect()
      distance = Math.max(1, rect.top + window.scrollY + rect.height)
    }
    const readTarget = () => {
      const progress = Math.max(0, Math.min(1, window.scrollY / distance))
      target = preference?.matches ? 1 : 1 + progress * HERO_MAX_ZOOM
    }
    const step = (time: number) => {
      frame = null
      const elapsed = lastTime ? Math.min(64, time - lastTime) : 16
      lastTime = time
      current += (target - current) * (1 - Math.exp(-elapsed / HERO_ZOOM_SMOOTHING_MS))
      if (preference?.matches || Math.abs(target - current) < 0.0002) {
        current = target
        lastTime = 0
      } else {
        frame = requestAnimationFrame(step)
      }
      apply()
    }
    const schedule = () => {
      readTarget()
      if (frame === null) frame = requestAnimationFrame(step)
    }
    const onResize = () => {
      measure()
      schedule()
    }
    measure()
    readTarget()
    current = target
    apply()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', onResize)
    preference?.addEventListener('change', schedule)
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', onResize)
      preference?.removeEventListener('change', schedule)
      backdrop.style.removeProperty('transform')
      stage.style.removeProperty('--hero-scroll-progress')
    }
  }, [])

  const navigateToModels = (search: string, ordering = '') => {
    const params = new URLSearchParams()
    const query = search.trim().slice(0, 100)
    if (query) params.set('search', query)
    // Newest is the catalog's own order, so its address is the plain one.
    if (ordering && ordering !== '-created_at') params.set('ordering', ordering)
    const queryString = params.toString()
    navigate(queryString ? `/3d-models?${queryString}` : '/3d-models')
  }

  const onSearchSubmit = (event: FormEvent) => {
    event.preventDefault()
    navigateToModels(searchInput)
  }

  const handleTagClick = (tag: TrendingTag) => {
    setActiveTag(tag.label)
    setSearchInput(tag.search)
    navigateToModels(tag.search)
  }

  const handleSortClick = (pill: SortPill) => {
    setActiveSort(pill.ordering)
    navigateToModels(searchInput, pill.ordering)
  }

  return (
    <section className="home-marketplace-hero" aria-label="Marketplace search">
      <div className="home-marketplace-hero__stage" ref={stageRef}>
        <div className="home-marketplace-hero__backdrop" ref={backdropRef} aria-hidden="true" />
        <div className="home-marketplace-hero__shade" aria-hidden="true" />

        <div className="home-marketplace-hero__content">
          <h1 className="home-marketplace-hero__title">
            {HOME_HEADING}
          </h1>

          <form
            className="home-marketplace-search"
            onSubmit={onSearchSubmit}
            role="search"
          >
            <label className="home-marketplace-search__field">
              <SearchIcon size={17} strokeWidth={1.7} />
              <input
                type="search"
                className="home-marketplace-search__input"
                aria-label="Search marketplace"
                placeholder="Search furniture, interiors, and lighting"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </label>
            <button
              type="submit"
              className="home-marketplace-search__submit"
              aria-label="Search"
            >
              <span>Search</span>
              <ArrowRightIcon />
            </button>
          </form>

          <div className="home-marketplace-trending" aria-label="Trending searches">
            <span className="home-marketplace-trending__label">Trending:</span>
            {TRENDING_TAGS.map((tag) => (
              <button
                type="button"
                className={`home-marketplace-trending__chip${
                  activeTag === tag.label ? ' home-marketplace-trending__chip--active' : ''
                }`}
                key={tag.label}
                aria-pressed={activeTag === tag.label}
                onClick={() => handleTagClick(tag)}
              >
                <ArrowUpRightIcon />
                {tag.label}
              </button>
            ))}
          </div>

          <div className="home-marketplace-sort" role="group" aria-label="Sort 3D models">
            {SORT_PILLS.map((pill) => (
              <button
                type="button"
                key={pill.label}
                className={`home-marketplace-sort__btn${
                  activeSort === pill.ordering ? ' home-marketplace-sort__btn--active' : ''
                }`}
                aria-pressed={activeSort === pill.ordering}
                onClick={() => handleSortClick(pill)}
              >
                <ArrowUpRightIcon size={10} />
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
