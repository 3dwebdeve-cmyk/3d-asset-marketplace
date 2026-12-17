import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { firstCategoriesPageQuery } from '../../hooks/useAllCategories'
import { loadModelCatalog, toModelCatalog } from './modelCatalog'
import { initialCatalog, initialDataTime } from '../../lib/initialData'
import { CatalogSort } from '../../components/ui/CatalogSort'
import { CATALOG_SORT_OPTIONS } from '../../components/ui/catalogSortOptions'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Pagination } from '../../components/ui/Pagination'
import { SoftwareIcon } from '../../components/SoftwareIcon'
import { MODEL_FORMAT_FILTERS } from '../../components/softwareFilters'
import { SiteHeroImage } from '../../components/SiteHeroImage'
import { MODELS_HERO_IMAGE_SRC, PRODUCTS_BANNER_IMAGE_SRC, categoryBanner } from '../../lib/heroBanners'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { buildCategoryTree } from '../../lib/categoryTree'
import { activateOnKey } from '../../lib/keyboard'
import { trackCategoryClick } from '../../lib/trackCategoryClick'
import { ALL_MODELS_SEO, buildCategoryTitle, categoryPath, getCategorySeo } from '../../lib/categorySeo'
import { buildBreadcrumbJsonLd, buildItemListJsonLd, buildPageTitle } from '../../lib/seo'
import { EAGER_CARDS } from '../../lib/pictureCopies'
import { MODEL_PAGE_SIZE, catalogPagePath, hasCatalogFilters, readCatalogPage } from '../../lib/modelCatalogSeo'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import { ProductCard } from '../Products/ProductCard'
import '../../styles/plugins-browse.css'
import '../../styles/products-browse.css'
import '../../styles/models-browse.css'

const LOAD_MORE_SIZE = 25
const PRODUCTS_BANNER_CATEGORY_ID = 'eecb0550-9eeb-41ed-b48d-9da43948650c'

const FORMAT_OPTIONS = MODEL_FORMAT_FILTERS
type TraitKey = 'pbr_ready' | 'game_ready'

type SortOption = (typeof CATALOG_SORT_OPTIONS)[number]['value']

function readSortFromUrl(raw: string): SortOption {
  return CATALOG_SORT_OPTIONS.find((option) => option.value === raw)?.value ?? '-created_at'
}

function readTraitFromUrl(searchParams: URLSearchParams, key: TraitKey): boolean {
  const raw = searchParams.get(key)?.trim().toLowerCase() ?? ''
  return raw === '1' || raw === 'true' || raw === 'yes'
}

export function ModelsBrowsePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { key: locationKey } = useLocation()
  const [batch, setBatch] = useState({ locationKey, visibleCount: LOAD_MORE_SIZE })
  if (batch.locationKey !== locationKey) {
    setBatch({ locationKey, visibleCount: LOAD_MORE_SIZE })
  }
  const { visibleCount } = batch
  const navigate = useNavigate()
  const { categorySlug } = useParams()
  const slugFromPath = categorySlug?.trim().toLowerCase() ?? ''
  // Old links used ?category=<id>. They keep working and are redirected to the readable address.
  const legacyCategory = searchParams.get('category')?.trim() ?? ''

  const { data: categoriesData } = useQuery(firstCategoriesPageQuery)
  const urlCategory = useMemo(() => {
    const list = categoriesData?.results
    if (!list) return null
    if (slugFromPath) return list.find((cat) => cat.slug.toLowerCase() === slugFromPath) ?? null
    if (legacyCategory) {
      const wanted = legacyCategory.toLowerCase()
      return list.find((cat) => cat.id === legacyCategory || cat.slug.toLowerCase() === wanted) ?? null
    }
    return null
  }, [categoriesData?.results, slugFromPath, legacyCategory])
  // An id the list does not know is passed through unchanged, exactly as before.
  const categoryFromUrl = urlCategory?.id ?? (slugFromPath ? '' : legacyCategory)
  // Wait for the category list before loading products, so a category page never flashes all models.
  const categoryPending = Boolean(slugFromPath || legacyCategory) && !categoriesData
  const categoryNotFound = Boolean(slugFromPath) && Boolean(categoriesData) && !urlCategory
  const searchFromUrl = searchParams.get('search')?.trim() ?? ''
  const sortFromUrl = readSortFromUrl(searchParams.get('ordering')?.trim() ?? '')

  const pbrReadyFromUrl = readTraitFromUrl(searchParams, 'pbr_ready')
  const gameReadyFromUrl = readTraitFromUrl(searchParams, 'game_ready')

  const [searchInput, setSearchInput] = useState(searchFromUrl)
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(categoryFromUrl)
  const [sortOrdering, setSortOrdering] = useState<SortOption>(sortFromUrl)
  const currentPage = readCatalogPage(searchParams)
  const [traits, setTraits] = useState<Record<TraitKey, boolean>>({
    pbr_ready: pbrReadyFromUrl,
    game_ready: gameReadyFromUrl,
  })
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
    if (categoryFromUrl) {
      trackCategoryClick(categoryFromUrl)
    }
  }, [categoryFromUrl])

  useEffect(() => {
    if (slugFromPath || !legacyCategory || !urlCategory) return
    const next = new URLSearchParams(searchParams)
    next.delete('category')
    const query = next.toString()
    navigate(`${categoryPath(urlCategory.slug)}${query ? `?${query}` : ''}`, { replace: true })
  }, [slugFromPath, legacyCategory, urlCategory, searchParams, navigate])

  useEffect(() => {
    setSearchInput(searchFromUrl)
  }, [searchFromUrl])

  useEffect(() => {
    setSortOrdering(sortFromUrl)
  }, [sortFromUrl])

  useEffect(() => {
    setTraits({
      pbr_ready: pbrReadyFromUrl,
      game_ready: gameReadyFromUrl,
    })
  }, [pbrReadyFromUrl, gameReadyFromUrl])

  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300)

  const formats = searchParams.get('formats')?.split(',').filter(Boolean) ?? []
  const licenses = searchParams.get('licenses')?.split(',').filter(Boolean) ?? []
  const minPrice = Math.max(0, Math.min(200, Number(searchParams.get('min_price')) || 0))
  const maxPrice = Math.max(minPrice, Math.min(200, Number(searchParams.get('max_price') ?? 200) || 0))
  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    next.delete('page')
    setSearchParams(next, { replace: true })
  }
  const toggleFilter = (key: string, current: string[], value: string) => {
    const values = value.split(',')
    const active = values.every((item) => current.includes(item))
    updateFilter(key, (active ? current.filter((item) => !values.includes(item)) : [...new Set([...current, ...values])]).join(','))
  }

  const handleSortChange = (sort: SortOption) => {
    setSortOrdering(sort)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('page')
    if (sort === '-created_at') {
      nextParams.delete('ordering')
    } else {
      nextParams.set('ordering', sort)
    }
    setSearchParams(nextParams, { replace: true })
  }

  /** Move to a category's own address (or back to all models), keeping the other filters. */
  const goToCategory = (category: { id: string; slug: string } | null) => {
    setSelectedCategoryId(category?.id ?? '')
    const next = new URLSearchParams(searchParams)
    next.delete('category')
    next.delete('page')
    const query = next.toString()
    navigate(`${category ? categoryPath(category.slug) : '/3d-models'}${query ? `?${query}` : ''}`, { replace: true })
  }

  const handleResetFilters = () => {
    setSearchInput('')
    setSelectedCategoryId('')
    setSortOrdering('-created_at')
    setTraits({
      pbr_ready: false,
      game_ready: false,
    })

    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('page')
    nextParams.delete('category')
    nextParams.delete('search')
    nextParams.delete('rigged')
    nextParams.delete('animated')
    nextParams.delete('pbr_ready')
    nextParams.delete('game_ready')
    nextParams.delete('ordering')
    for (const key of ['formats', 'licenses', 'min_price', 'max_price']) nextParams.delete(key)
    const query = nextParams.toString()
    navigate(`/3d-models${query ? `?${query}` : ''}`, { replace: true })
  }


  const {
    data: productsData,
    isLoading,
    isError,
    error,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    queryKey: [
      'public-models-browse',
      selectedCategoryId,
      debouncedSearch,
      sortOrdering,
      traits.pbr_ready,
      traits.game_ready,
    ],
    queryFn: () =>
      loadModelCatalog({
        category_id: selectedCategoryId || undefined,
        search: debouncedSearch || undefined,
        ordering: sortOrdering,
        pbr_ready: traits.pbr_ready || undefined,
        game_ready: traits.game_ready || undefined,
      }),
    staleTime: 60 * 1000,
    // The page came with its catalog when the Worker drew it (worker/modelsBrowse.ts): only for the
    // clean address, newest first and unfiltered, as the Worker asked for it.
    initialData: () => {
      if (debouncedSearch || sortOrdering !== '-created_at' || traits.pbr_ready || traits.game_ready) return undefined
      const served = initialCatalog(selectedCategoryId)
      return served ? toModelCatalog(served.results) : undefined
    },
    initialDataUpdatedAt: initialDataTime,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === selectedCategoryId ? previousData : undefined,
    // Not until the page's category matches the address, so no request ever asks for every model first.
    enabled: !categoryPending && !categoryNotFound && (!(slugFromPath || legacyCategory) || selectedCategoryId === categoryFromUrl),
  })

  const priceMatches = (product: NonNullable<typeof productsData>[number]) => {
    const price = Number(product.discount_price ?? product.price)
    return price >= minPrice && (maxPrice === 200 || price <= maxPrice)
  }
  const priceFiltered = (productsData ?? []).filter(priceMatches)
  const formatCounts = Object.fromEntries(FORMAT_OPTIONS.map(({ value }) => [value,
    priceFiltered.filter((product) => value.split(',').some((format) => product.formats.includes(format))).length,
  ]))
  const filteredProducts = priceFiltered.filter((product) =>
    (formats.length === 0 || formats.some((format) => product.formats.includes(format))) &&
    (licenses.length === 0 || licenses.includes(product.license_type)),
  )
  const totalCount = filteredProducts.length
  const pageStart = (currentPage - 1) * MODEL_PAGE_SIZE
  const products = filteredProducts.slice(pageStart, pageStart + visibleCount)
  const totalPages = Math.ceil(totalCount / MODEL_PAGE_SIZE)
  const canLoadMore = visibleCount < MODEL_PAGE_SIZE && pageStart + visibleCount < totalCount
  const showPagination = visibleCount === MODEL_PAGE_SIZE && currentPage < totalPages
  const pageOutOfRange = currentPage > Math.max(totalPages, 1) && productsData !== undefined &&
    !isFetching && !isPlaceholderData && !categoryPending && selectedCategoryId === categoryFromUrl &&
    searchInput.trim() === debouncedSearch && sortOrdering === sortFromUrl &&
    traits.pbr_ready === pbrReadyFromUrl && traits.game_ready === gameReadyFromUrl
  const hasActiveTrait = Object.values(traits).some(Boolean)
  const isFiltered =
    Boolean(searchInput) ||
    Boolean(selectedCategoryId) ||
    sortOrdering !== '-created_at' ||
    hasActiveTrait || formats.length > 0 || licenses.length > 0 || minPrice > 0 || maxPrice < 200

  const selectedCategory = useMemo(() => {
    if (!selectedCategoryId) return null
    return categoriesData?.results.find((cat) => cat.id === selectedCategoryId) ?? null
  }, [categoriesData?.results, selectedCategoryId])
  // Subcategories are listed under their parent; picking a parent includes them.
  const categoryTree = useMemo(
    () => buildCategoryTree(categoriesData?.results ?? []),
    [categoriesData?.results],
  )

  const categorySeo = selectedCategory
    ? getCategorySeo(selectedCategory.slug, selectedCategory.name, selectedCategory.description)
    : null
  const emptyCategory = Boolean(selectedCategory) && productsData !== undefined && productsData.length === 0
  const seoCopy = categorySeo ?? ALL_MODELS_SEO
  const pagePath = selectedCategory ? categoryPath(selectedCategory.slug) : '/3d-models'
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: '3D Models', path: '/3d-models' },
    ...(selectedCategory ? [{ name: seoCopy.h1, path: pagePath }] : []),
  ]
  const listedProducts = products.map((product) => ({ name: product.name, path: `/products/${product.slug}` }))
  useDocumentSeo({
    title: categorySeo ? buildCategoryTitle(categorySeo) : buildPageTitle(ALL_MODELS_SEO.title),
    description: seoCopy.description,
    // Filtered and searched views all point back to the clean address of the page.
    canonicalPath: hasCatalogFilters(searchParams) ? pagePath : catalogPagePath(pagePath, currentPage),
    // Searches, placeholder categories and categories with nothing in them are not worth indexing.
    robots: searchFromUrl || (categorySeo && !categorySeo.indexable) || emptyCategory ? 'noindex, follow' : undefined,
    jsonLd: [
      buildBreadcrumbJsonLd(crumbs),
      ...(listedProducts.length > 0 ? [buildItemListJsonLd(seoCopy.h1, listedProducts)] : []),
    ],
  })

  if (categoryNotFound || pageOutOfRange) {
    return <NotFoundPage />
  }

  // Until the category list arrives, take the category from the address, so the banner and heading
  // are right from the first paint instead of showing "all models" and then switching.
  const heroSlug = selectedCategory?.slug ?? (categoriesData ? '' : slugFromPath)
  const heroCopy = categorySeo ?? (heroSlug
    ? getCategorySeo(heroSlug, heroSlug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' '))
    : ALL_MODELS_SEO)
  const heroTitle = heroCopy.h1
  const usesProductsBanner =
    selectedCategoryId === PRODUCTS_BANNER_CATEGORY_ID || heroSlug === 'products'
  const usesFurnitureBanner = heroSlug === 'furniture'
  const usesElectronicsBanner = heroSlug === 'electronics'
  const usesCharacterBanner = heroSlug === 'character'
  const usesPlantsBanner = heroSlug === 'plants-vegetation'
  const usesToysBanner = heroSlug === 'toys'
  const usesInteriorBanner = heroSlug === 'interior-3d-models'
  const usesInteractiveBanner = heroSlug === 'interactive-webar'
  const heroImageSrc = usesProductsBanner
    ? PRODUCTS_BANNER_IMAGE_SRC
    : heroSlug
      ? categoryBanner(heroSlug)
      : MODELS_HERO_IMAGE_SRC

  return (
    <main className="plugins-browse models-browse">
      <section
        className={`plugins-browse-hero site-hero-banner${usesFurnitureBanner ? ' plugins-browse-hero--furniture' : ''}${usesElectronicsBanner ? ' plugins-browse-hero--electronics' : ''}${usesProductsBanner ? ' plugins-browse-hero--products' : ''}${usesCharacterBanner ? ' plugins-browse-hero--character' : ''}${usesPlantsBanner ? ' plugins-browse-hero--plants' : ''}${usesToysBanner ? ' plugins-browse-hero--toys' : ''}${usesInteriorBanner ? ' plugins-browse-hero--interior' : ''}${usesInteractiveBanner ? ' plugins-browse-hero--interactive' : ''}`}
      >
        <SiteHeroImage
          alt={`${heroTitle} banner`}
          src={heroImageSrc}
          width={heroSlug && !usesElectronicsBanner ? undefined : 2804}
          height={heroSlug && !usesElectronicsBanner ? undefined : 561}
        />
        <div className="site-hero-banner__overlay" />
        <div className="plugins-browse-hero__container">
          <h1 className="plugins-browse-hero__title">{heroTitle}</h1>
          {/* The same introduction the first HTML response shows (worker/index.ts). */}
          <p className="plugins-browse-hero__subtitle">{heroCopy.intro}</p>
        </div>
      </section>

      <div className="plugins-browse__body">
        <aside
          className={`plugins-filters${filtersOpen ? ' plugins-filters--open' : ''}`}
          aria-label="3D model filters"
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
            <svg className="model-filters__settings" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M10 15v6" /></svg>
          </div>

          <div className="plugins-filters__panel">
          <div className="plugins-filters__group" ref={categoryDropdownRef}>
            <label className="plugins-filters__label" id="model-category-label">
              Category
            </label>
            <div className="custom-select-dropdown">
              <button
                type="button"
                id="model-category-trigger"
                aria-labelledby="model-category-label model-category-trigger"
                className={`custom-select-trigger${categoryDropdownOpen ? ' custom-select-trigger--open' : ''}`}
                aria-expanded={categoryDropdownOpen}
                aria-haspopup="listbox"
                onClick={() => setCategoryDropdownOpen((open) => !open)}
              >
                <span className="custom-select-label">
                  {selectedCategory?.name ?? 'All categories'}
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
                      setCategoryDropdownOpen(false)
                      goToCategory(null)
                    }}
                  >
                    All categories
                  </li>
                  {categoryTree.flatMap(({ category, children }) =>
                    [category, ...children].map((option) => (
                      <li
                        key={option.id}
                        role="option"
                        tabIndex={0}
                        onKeyDown={activateOnKey}
                        aria-selected={selectedCategoryId === option.id}
                        className={`custom-select-option${option !== category ? ' custom-select-option--child' : ''}${selectedCategoryId === option.id ? ' custom-select-option--active' : ''}`}
                        onClick={() => {
                          setCategoryDropdownOpen(false)
                          trackCategoryClick(option.id)
                          goToCategory(option)
                        }}
                      >
                        {option.name}
                      </li>
                    )),
                  )}
                </ul>
              ) : null}

              <select
                id="model-category"
                aria-label="Category"
                value={selectedCategoryId}
                onChange={(event) => {
                  const value = event.target.value
                  if (value) trackCategoryClick(value)
                  goToCategory(categoriesData?.results.find((cat) => cat.id === value) ?? null)
                }}
                className="custom-select-native"
                tabIndex={-1}
                aria-hidden="true"
              >
                <option value="">All categories</option>
                {categoryTree.flatMap(({ category, children }) => [
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>,
                  ...children.map((child) => (
                    <option key={child.id} value={child.id}>
                      {`  ${child.name}`}
                    </option>
                  )),
                ])}
              </select>
            </div>
          </div>

          <fieldset className="plugins-filters__fieldset software-filters">
            <legend>Software</legend>
            {FORMAT_OPTIONS.map(({ value, label, icon, color, badge }) => (
              <label className="plugins-filters__option software-filter__row" key={value}>
                <input type="checkbox" checked={value.split(',').every((item) => formats.includes(item))} onChange={() => toggleFilter('formats', formats, value)} />
                <SoftwareIcon icon={icon} color={color} badge={badge} />
                <span>{label}</span><span className="plugins-filters__option-count">{isLoading ? '\u2014' : formatCounts[value]}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="plugins-filters__fieldset">
            <legend>Price</legend>
            <div className="plugins-filters__price-range">
              <div className="plugins-filters__price-track" style={{ left: `${minPrice / 2}%`, right: `${100 - maxPrice / 2}%` }} />
              <input aria-label="Minimum price" type="range" min="0" max="200" value={minPrice} onChange={(e) => updateFilter('min_price', String(Math.min(Number(e.target.value), maxPrice)))} />
              <input aria-label="Maximum price" type="range" min="0" max="200" value={maxPrice} onChange={(e) => updateFilter('max_price', String(Math.max(Number(e.target.value), minPrice)))} />
            </div>
            <div className="plugins-filters__price-labels"><span>${minPrice}</span><span>${maxPrice}{maxPrice === 200 ? '+' : ''}</span></div>
          </fieldset>
          <button type="button" className="plugins-filters__clear" onClick={handleResetFilters}>
            <span aria-hidden="true">&#8635;</span> Clear Filters
          </button>
          </div>
        </aside>

        <section className="plugins-browse-main">
          <div className="plugins-browse-toolbar">
            <p className="plugins-browse-toolbar__count">
              3D model
            </p>
            <div className="plugins-browse-toolbar__controls">
              <CatalogSort options={CATALOG_SORT_OPTIONS} value={sortOrdering} onChange={handleSortChange} />
            </div>
          </div>

          {isLoading || categoryPending || selectedCategoryId !== categoryFromUrl ? (
            <div className="plugins-grid" aria-label="Loading 3D models">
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
              title="Failed to load 3D models"
              error={error}
              onRetry={() => void refetch()}
            />
          ) : products.length === 0 ? (
            <div className="plugins-browse-state">
              <h3>No 3D Models Found</h3>
              <p>
                Try adjusting your search query, clearing filters, or choosing a different
                category.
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
                {products.map((product, index) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    priority={index === 0 ? 'first' : index < EAGER_CARDS ? 'eager' : undefined}
                  />
                ))}
              </div>

              {canLoadMore && (
                <div className="models-browse__load-more">
                  <Button
                    variant="secondary"
                    className="models-browse__load-more-button"
                    onClick={() => setBatch(({ visibleCount }) => ({
                      locationKey,
                      visibleCount: Math.min(visibleCount + LOAD_MORE_SIZE, MODEL_PAGE_SIZE),
                    }))}
                  >
                    Load more models
                    <svg className="models-browse__load-more-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true" focusable="false">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </Button>
                </div>
              )}
              {showPagination && (
                <Pagination
                  page={currentPage}
                  totalPages={totalPages}
                  onPageChange={(page) => {
                    const next = new URLSearchParams(searchParams)
                    if (page === 1) next.delete('page')
                    else next.set('page', String(page))
                    setSearchParams(next)
                  }}
                />
              )}
            </>
          )}
        </section>
      </div>
    </main>
  )
}
