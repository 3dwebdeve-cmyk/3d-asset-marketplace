import { PLUGINS_SEO } from '../../lib/seoPages'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CatalogSort } from '../../components/ui/CatalogSort'
import { CATALOG_SORT_OPTIONS } from '../../components/ui/catalogSortOptions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { buildPluginsPageGraph } from '../../lib/sitePagesSeo'
import { listPublicPluginCategories, listPublicPlugins } from '../../api/pluginsApi'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Pagination } from '../../components/ui/Pagination'
import { SoftwareIcon } from '../../components/SoftwareIcon'
import { SOFTWARE_FILTERS } from '../../components/softwareFilters'
import { PLUGINS_HERO_IMAGE_SRC, SiteHeroImage } from '../../components/SiteHeroImage'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import type { PluginOrdering, PublicPlugin } from '../../types/plugin'
import { PluginCard } from './PluginCard'
import { activateOnKey } from '../../lib/keyboard'
import '../../styles/plugins-browse.css'
import '../../styles/products-browse.css'

const PAGE_SIZE = 12

const FORMAT_FILTERS = SOFTWARE_FILTERS


function matchesFormat(formats: readonly string[], formatId: string): boolean {
  const filter = FORMAT_FILTERS.find((item) => item.id === formatId)
  return Boolean(filter?.value.split(',').some((extension) => formats.includes(extension)))
}

async function loadPluginCatalog(params: {
  categoryId: string
  search: string
  ordering: PluginOrdering
}) {
  const plugins: PublicPlugin[] = []
  let page = 1
  let hasNext = true

  while (hasNext) {
    const response = await listPublicPlugins({
      page,
      page_size: 100,
      category_id: params.categoryId || undefined,
      search: params.search || undefined,
      ordering: params.ordering,
    })
    plugins.push(...response.results)
    hasNext = Boolean(response.next)
    page += 1
  }

  return { plugins }
}

const PLUGIN_SORT_OPTIONS = CATALOG_SORT_OPTIONS.filter(
  (option) => option.value !== '-total_downloads' && option.value !== '-review_count' && option.value !== '-average_rating',
)

// How many plugins the page's structured data lists; the Worker lists the same number (worker/index.ts).
const PLUGIN_LIST_SEO_SIZE = 24

export function PluginsBrowsePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const categoryFromUrl = searchParams.get('category')?.trim() ?? ''
  const searchFromUrl = searchParams.get('search')?.trim() ?? ''

  const [searchInput, setSearchInput] = useState(searchFromUrl)
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categoryFromUrl)
  const [sortOrdering, setSortOrdering] = useState<PluginOrdering>('-created_at')
  const [currentPage, setCurrentPage] = useState(1)
  const [selectedFormats, setSelectedFormats] = useState<string[]>([])
  const [minPrice, setMinPrice] = useState(0)
  const [maxPrice, setMaxPrice] = useState(200)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false)
  const categoryDropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!categoryDropdownOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (!categoryDropdownRef.current?.contains(event.target as Node)) {
        setCategoryDropdownOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCategoryDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [categoryDropdownOpen])

  useEffect(() => {
    setSelectedCategoryId(categoryFromUrl)
    setCurrentPage(1)
  }, [categoryFromUrl])

  useEffect(() => {
    setSearchInput(searchFromUrl)
    setCurrentPage(1)
  }, [searchFromUrl])

  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300)

  const handleSortChange = (sort: PluginOrdering) => {
    setSortOrdering(sort)
    setCurrentPage(1)
  }

  const toggleFormat = (formatId: string) => {
    setSelectedFormats((current) =>
      current.includes(formatId)
        ? current.filter((item) => item !== formatId)
        : [...current, formatId],
    )
    setCurrentPage(1)
  }

  const handleResetFilters = () => {
    setSearchInput('')
    setSelectedCategoryId('')
    setSortOrdering('-created_at')
    setSelectedFormats([])
    setMinPrice(0)
    setMaxPrice(200)
    setCurrentPage(1)

    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('category')
    nextParams.delete('search')
    setSearchParams(nextParams, { replace: true })
  }

  const { data: categoriesData } = useQuery({
    queryKey: ['public-plugin-categories-list', { page_size: 100, is_active: true }],
    queryFn: () => listPublicPluginCategories({ page_size: 100, is_active: true }),
    staleTime: 1000 * 60 * 5,
  })

  const {
    data: pluginsData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      'public-plugins-browse',
      selectedCategoryId,
      debouncedSearch,
      sortOrdering,
    ],
    queryFn: () => loadPluginCatalog({
      categoryId: selectedCategoryId,
      search: debouncedSearch,
      ordering: sortOrdering,
    }),
    placeholderData: keepPreviousData,
  })

  const availablePlugins = useMemo(() => pluginsData?.plugins ?? [], [pluginsData?.plugins])
  const filteredPlugins = useMemo(
    () =>
      availablePlugins.filter((plugin) => {
        const price = Number(plugin.discount_price ?? plugin.price)
        const matchesSelectedFormats =
          selectedFormats.length === 0 ||
          selectedFormats.some((formatId) => matchesFormat(plugin.formats ?? [], formatId))
        const matchesPrice =
          price >= minPrice && (maxPrice >= 200 || price <= maxPrice)
        return matchesSelectedFormats && matchesPrice
      }),
    [availablePlugins, maxPrice, minPrice, selectedFormats],
  )
  const totalCount = filteredPlugins.length
  const totalPages = Math.ceil(totalCount / PAGE_SIZE)
  const plugins = filteredPlugins.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const formatCounts = useMemo(
    () =>
      Object.fromEntries(
        FORMAT_FILTERS.map((format) => [
          format.id,
          availablePlugins.filter((plugin) => matchesFormat(plugin.formats ?? [], format.id)).length,
        ]),
      ),
    [availablePlugins],
  )
  const isFiltered =
    Boolean(searchInput) ||
    Boolean(selectedCategoryId) ||
    sortOrdering !== '-created_at' ||
    selectedFormats.length > 0 ||
    minPrice > 0 ||
    maxPrice < 200

  const selectedCategoryName = useMemo(() => {
    if (!selectedCategoryId) return null
    return categoriesData?.results.find((cat) => cat.id === selectedCategoryId)?.name ?? null
  }, [categoriesData?.results, selectedCategoryId])

  const heroTitle = selectedCategoryName ?? 'Blender & Unreal Plugins and Tools'
  // Like an empty category, the plugin hub stays out of search until it has a plugin to show.
  // Matches the Worker (worker/index.ts) and the sitemap (backend/config/sitemap.py).
  const catalogEmpty = !isFiltered && !isError && pluginsData !== undefined && availablePlugins.length === 0
  useDocumentSeo({
    title: PLUGINS_SEO.title,
    description: PLUGINS_SEO.description,
    canonicalPath: '/plugins',
    robots: searchFromUrl || catalogEmpty ? 'noindex, follow' : undefined,
    // The same data the Worker puts in the first HTML; the list is the unfiltered page's plugins.
    structuredData: buildPluginsPageGraph(isFiltered ? [] : availablePlugins.slice(0, PLUGIN_LIST_SEO_SIZE)),
  })

  return (
    <main className="plugins-browse">
      <section className="plugins-browse-hero site-hero-banner">
        <SiteHeroImage alt="3D plugins and tools banner" src={PLUGINS_HERO_IMAGE_SRC} width={2804} height={561} />
        <div className="site-hero-banner__overlay" />
        <div className="plugins-browse-hero__container">
          <h1 className="plugins-browse-hero__title">{heroTitle}</h1>
        </div>
      </section>

      <div className="plugins-browse__body">
        <aside
          className={`plugins-filters${filtersOpen ? ' plugins-filters--open' : ''}`}
          aria-label="Plugin filters"
        >
          <div className="plugins-filters__header">
            <button
              type="button"
              className="plugins-filters__toggle"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <h2 className="plugins-filters__title">FILTERS</h2>
              <span className="plugins-filters__toggle-icon" aria-hidden="true">
                {filtersOpen ? '−' : '+'}
              </span>
            </button>
            <svg
              className="plugins-filters__header-icon"
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M7 14v6" />
            </svg>
          </div>

          <div className="plugins-filters__panel">
          <div className="plugins-filters__group" ref={categoryDropdownRef}>
            <label className="plugins-filters__label" id="plugin-category-label">
              Category
            </label>
            <div className="custom-select-dropdown">
              <button
                type="button"
                id="plugin-category-trigger"
                aria-labelledby="plugin-category-label plugin-category-trigger"
                className={`custom-select-trigger${categoryDropdownOpen ? ' custom-select-trigger--open' : ''}`}
                aria-expanded={categoryDropdownOpen}
                aria-haspopup="listbox"
                onClick={() => setCategoryDropdownOpen((open) => !open)}
              >
                <span className="custom-select-label">
                  {selectedCategoryName ?? 'All categories'}
                </span>
                <svg
                  className={`custom-select-arrow${categoryDropdownOpen ? ' custom-select-arrow--open' : ''}`}
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              {categoryDropdownOpen ? (
                <ul className="custom-select-menu" role="listbox" aria-label="Select Category">
                  <li
                    role="option"
                    tabIndex={0}
                    onKeyDown={activateOnKey}
                    aria-selected={selectedCategoryId === ''}
                    className={`custom-select-option${selectedCategoryId === '' ? ' custom-select-option--active' : ''}`}
                    onClick={() => {
                      setSelectedCategoryId('')
                      setCurrentPage(1)
                      setCategoryDropdownOpen(false)
                      const nextParams = new URLSearchParams(searchParams)
                      nextParams.delete('category')
                      setSearchParams(nextParams, { replace: true })
                    }}
                  >
                    All categories
                  </li>
                  {(categoriesData?.results ?? []).map((category) => (
                    <li
                      key={category.id}
                      role="option"
                      tabIndex={0}
                      onKeyDown={activateOnKey}
                      aria-selected={selectedCategoryId === category.id}
                      className={`custom-select-option${selectedCategoryId === category.id ? ' custom-select-option--active' : ''}`}
                      onClick={() => {
                        setSelectedCategoryId(category.id)
                        setCurrentPage(1)
                        setCategoryDropdownOpen(false)
                        const nextParams = new URLSearchParams(searchParams)
                        nextParams.set('category', category.id)
                        setSearchParams(nextParams, { replace: true })
                      }}
                    >
                      {category.name}
                    </li>
                  ))}
                </ul>
              ) : null}

              <select
                id="plugin-category"
                aria-label="Category"
                value={selectedCategoryId}
                onChange={(event) => {
                  const value = event.target.value
                  setSelectedCategoryId(value)
                  setCurrentPage(1)

                  const nextParams = new URLSearchParams(searchParams)
                  if (value) nextParams.set('category', value)
                  else nextParams.delete('category')

                  setSearchParams(nextParams, { replace: true })
                }}
                className="custom-select-native"
                tabIndex={-1}
                aria-hidden="true"
              >
                <option value="">All categories</option>
                {(categoriesData?.results ?? []).map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset className="plugins-filters__fieldset software-filters">
            <legend>Software</legend>
            {FORMAT_FILTERS.map((format) => (
              <label className="plugins-filters__option software-filter__row" key={format.id}>
                <input
                  type="checkbox"
                  checked={selectedFormats.includes(format.id)}
                  onChange={() => toggleFormat(format.id)}
                />
                <SoftwareIcon icon={format.icon} color={format.color} badge={format.badge} />
                <span>{format.label}</span>
                <span className="plugins-filters__option-count">{formatCounts[format.id]}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className="plugins-filters__fieldset">
            <legend>Price</legend>
            <div className="plugins-filters__price-range">
              <div
                className="plugins-filters__price-track"
                style={{ left: `${minPrice / 2}%`, right: `${100 - maxPrice / 2}%` }}
              />
              <input
                type="range"
                min="0"
                max="200"
                step="5"
                value={minPrice}
                aria-label="Minimum price"
                onChange={(event) => {
                  setMinPrice(Math.min(Number(event.target.value), maxPrice))
                  setCurrentPage(1)
                }}
              />
              <input
                type="range"
                min="0"
                max="200"
                step="5"
                value={maxPrice}
                aria-label="Maximum price"
                onChange={(event) => {
                  setMaxPrice(Math.max(Number(event.target.value), minPrice))
                  setCurrentPage(1)
                }}
              />
            </div>
            <div className="plugins-filters__price-labels">
              <span>${minPrice}</span>
              <span>${maxPrice}{maxPrice === 200 ? '+' : ''}</span>
            </div>
          </fieldset>

          <button
            type="button"
            className="plugins-filters__clear"
            onClick={handleResetFilters}
          >
            <span aria-hidden="true">↻</span> Clear Filters
          </button>
          </div>
        </aside>

        <section className="plugins-browse-main">
          <div className="plugins-browse-toolbar">
            <p className="plugins-browse-toolbar__count">
              Plugin
            </p>
            <div className="plugins-browse-toolbar__controls">
              <CatalogSort options={PLUGIN_SORT_OPTIONS} value={sortOrdering} onChange={handleSortChange} />
            </div>
          </div>

          {isLoading ? (
            <div className="plugins-grid" aria-label="Loading plugins">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="product-card-skeleton">
                  <div className="product-card-skeleton__media" />
                  <div className="product-card-skeleton__body">
                    <div className="product-card-skeleton__line product-card-skeleton__line--short" />
                    <div className="product-card-skeleton__line" />
                    <div className="product-card-skeleton__line product-card-skeleton__line--medium" />
                  </div>
                </div>
              ))}
            </div>
          ) : isError ? (
            <ErrorState
              title="Failed to load plugins"
              error={error}
              onRetry={() => void refetch()}
            />
          ) : plugins.length === 0 ? (
            <div className="plugins-browse-state">
              <h3>{catalogEmpty ? 'Plugins are coming soon' : 'No Plugins Found'}</h3>
              <p>
                {catalogEmpty
                  ? 'We are preparing Blender and Unreal plugins. Browse our 3D models in the meantime.'
                  : 'Try adjusting your search query, clearing filters, or choosing a different category.'}
              </p>
              {isFiltered ? (
                <Button variant="secondary" onClick={handleResetFilters}>
                  Clear Filters
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="plugins-grid">
                {plugins.map((plugin) => (
                  <PluginCard key={plugin.id} plugin={plugin} />
                ))}
              </div>

              <Pagination
                page={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
              />
            </>
          )}
        </section>
      </div>
    </main>
  )
}
