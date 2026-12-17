/**
 * The 3D models page (all models, or one category) as plain HTML, for the page the Worker renders
 * before the app takes over: the same markup and classes as ModelsBrowsePage.tsx, SiteHeroImage,
 * CatalogSort, SoftwareIcon and ProductCard (a test compares them element for element), so the
 * page's stylesheets (linked by worker/seo.ts) draw it exactly like the app.
 *
 * Drawn as the app first shows a clean address: newest first, no filters, the first 25 models.
 * Without the app every card is still a link; the filters, sort and "Load more" start working
 * once the app is ready.
 */
import { CATALOG_SORT_OPTIONS } from '../src/components/ui/catalogSortOptions'
import { MODEL_FORMAT_FILTERS } from '../src/components/softwareFilters'
import { buildCategoryTree } from '../src/lib/categoryTree'
import { ALL_MODELS_SEO, getCategorySeo } from '../src/lib/categorySeo'
import { HERO_IMAGE_SIZES, MODELS_HERO_IMAGE_SRC, PRODUCTS_BANNER_IMAGE_SRC, categoryBanner, heroSrcSet } from '../src/lib/heroBanners'
import { MODEL_PAGE_SIZE } from '../src/lib/modelCatalogSeo'
import { EAGER_CARDS } from '../src/lib/pictureCopies'
import type { CategoryPublic } from '../src/types/category'
import type { PublicProduct } from '../src/types/product'
import { productCardHtml } from './homeRails'
import { escapeHtml } from './html'

// ModelsBrowsePage.tsx: the first batch of cards, and the category that shows the products banner.
const LOAD_MORE_SIZE = 25
const PRODUCTS_BANNER_CATEGORY_ID = 'eecb0550-9eeb-41ed-b48d-9da43948650c'
// Category pages whose banner has its own class (plugins-browse-hero--<name>).
const BANNER_CLASSES: Readonly<Record<string, string>> = {
  furniture: 'furniture',
  electronics: 'electronics',
  character: 'character',
  'plants-vegetation': 'plants',
  toys: 'toys',
  'interior-3d-models': 'interior',
  'interactive-webar': 'interactive',
}
// The order the app writes those classes in.
const BANNER_ORDER = ['furniture', 'electronics', 'products', 'character', 'plants', 'toys', 'interior', 'interactive']

export interface ModelsBrowseView {
  /** The category of a category page; undefined on /3d-models. */
  category?: CategoryPublic
  /** The categories the app's first category page lists (the filter's options). */
  categories: readonly CategoryPublic[]
  /** The catalog page's models, newest first, as the API answered. */
  products: readonly PublicProduct[]
  /** All models of the listing, across pages (the API's count). */
  total: number
  page: number
  /** Every model of the listing is here, so the software counts are known. */
  complete: boolean
  /** Crawlable links to the neighbouring catalog pages. */
  pagination?: { previous?: string; next?: string }
}

const sortIcon = (path: string) =>
  `<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"></path></svg>`

function heroHtml(category: CategoryPublic | undefined): string {
  const slug = category?.slug ?? ''
  const copy = category ? getCategorySeo(category.slug, category.name, category.description) : ALL_MODELS_SEO
  const products = category?.id === PRODUCTS_BANNER_CATEGORY_ID || slug === 'products'
  const electronics = slug === 'electronics'
  const src = products ? PRODUCTS_BANNER_IMAGE_SRC : slug ? categoryBanner(slug) : MODELS_HERO_IMAGE_SRC
  const srcset = heroSrcSet(src)
  // SiteHeroImage: a category banner keeps the default size, like the app.
  const [width, height] = slug && !electronics ? [1920, 480] : [2804, 561]
  const active = new Set([BANNER_CLASSES[slug], products ? 'products' : undefined])
  const modifiers = BANNER_ORDER.filter((name) => active.has(name)).map((name) => ` plugins-browse-hero--${name}`).join('')
  return `<section class="plugins-browse-hero site-hero-banner${modifiers}">` +
    `<img class="site-hero-banner__image" src="${escapeHtml(src)}"${srcset ? ` srcset="${escapeHtml(srcset)}"` : ''} alt="${escapeHtml(copy.h1)} banner" aria-hidden="true" width="${width}" height="${height}" sizes="${HERO_IMAGE_SIZES}" decoding="async" fetchpriority="high">` +
    '<div class="site-hero-banner__overlay"></div><div class="plugins-browse-hero__container">' +
    `<h1 id="page-summary-title" class="plugins-browse-hero__title">${escapeHtml(copy.h1)}</h1>` +
    `<p class="plugins-browse-hero__subtitle">${escapeHtml(copy.intro)}</p></div></section>`
}

function softwareIconHtml(icon: string, color: string, badge?: string): string {
  if (badge) {
    const wide = badge.length > 1
    return `<span class="software-filter__badge${wide ? ' software-filter__badge--text' : ''}"${wide ? ` style="background: ${escapeHtml(color)};"` : ''} aria-hidden="true">${escapeHtml(badge)}</span>`
  }
  const source = `url(&quot;/images/software/${escapeHtml(icon)}.svg&quot;)`
  return `<span class="software-filter__icon" aria-hidden="true" style="mask-image: ${source}; -webkit-mask-image: ${source}; background-color: ${escapeHtml(color)};"></span>`
}

function filtersHtml(view: ModelsBrowseView): string {
  const selectedId = view.category?.id ?? ''
  const options = buildCategoryTree(view.categories).flatMap(({ category, children }) => [
    `<option value="${escapeHtml(category.id)}"${category.id === selectedId ? ' selected' : ''}>${escapeHtml(category.name)}</option>`,
    ...children.map((child) => `<option value="${escapeHtml(child.id)}"${child.id === selectedId ? ' selected' : ''}>${escapeHtml(`  ${child.name}`)}</option>`),
  ]).join('')
  const software = MODEL_FORMAT_FILTERS.map(({ value, label, icon, color, badge }) => {
    const formats = value.split(',')
    const count = view.complete
      ? String(view.products.filter((product) => formats.some((format) => (product.formats ?? []).includes(format))).length)
      : '\u2014'
    return '<label class="plugins-filters__option software-filter__row"><input type="checkbox">' +
      `${softwareIconHtml(icon, color, badge)}<span>${escapeHtml(label)}</span><span class="plugins-filters__option-count">${count}</span></label>`
  }).join('')
  return '<aside class="plugins-filters" aria-label="3D model filters"><div class="plugins-filters__header">' +
    '<button type="button" class="plugins-filters__toggle" aria-expanded="false"><h2 class="plugins-filters__title">FILTERS</h2>' +
    '<span class="plugins-filters__toggle-icon" aria-hidden="true">+</span></button>' +
    '<svg class="model-filters__settings" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M10 15v6"></path></svg>' +
    '</div><div class="plugins-filters__panel"><div class="plugins-filters__group">' +
    '<label class="plugins-filters__label" id="model-category-label">Category</label><div class="custom-select-dropdown">' +
    '<button type="button" id="model-category-trigger" aria-labelledby="model-category-label model-category-trigger" class="custom-select-trigger" aria-expanded="false" aria-haspopup="listbox">' +
    `<span class="custom-select-label">${escapeHtml(view.category?.name ?? 'All categories')}</span>` +
    '<svg class="custom-select-arrow" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg></button>' +
    `<select id="model-category" aria-label="Category" class="custom-select-native" tabindex="-1" aria-hidden="true"><option value=""${selectedId ? '' : ' selected'}>All categories</option>${options}</select>` +
    '</div></div>' +
    `<fieldset class="plugins-filters__fieldset software-filters"><legend>Software</legend>${software}</fieldset>` +
    '<fieldset class="plugins-filters__fieldset"><legend>Price</legend><div class="plugins-filters__price-range">' +
    '<div class="plugins-filters__price-track" style="left: 0%; right: 0%;"></div>' +
    '<input aria-label="Minimum price" type="range" min="0" max="200" value="0"><input aria-label="Maximum price" type="range" min="0" max="200" value="200"></div>' +
    '<div class="plugins-filters__price-labels"><span>$0</span><span>$200+</span></div></fieldset>' +
    '<button type="button" class="plugins-filters__clear"><span aria-hidden="true">\u21bb</span> Clear Filters</button>' +
    '</div></aside>'
}

function sortHtml(): string {
  const selected = CATALOG_SORT_OPTIONS[0]
  return '<div class="plugins-browse-toolbar__sort catalog-sort"><span>Sort by:</span><div class="catalog-sort__control">' +
    `<button class="catalog-sort__trigger" type="button" aria-label="Sort by: ${escapeHtml(selected.label)}" aria-expanded="false">` +
    `${sortIcon(selected.icon)}<span>${escapeHtml(selected.label)}</span>${sortIcon('m4 6 4 4 4-4')}</button></div></div>`
}

function listingHtml(view: ModelsBrowseView): string {
  const shown = view.products.slice(0, LOAD_MORE_SIZE)
  if (!shown.length) {
    // A category is a filter in the app, so its empty page offers to clear it.
    return '<div class="plugins-browse-state"><h3>No 3D Models Found</h3><p>Try adjusting your search query, clearing filters, or choosing a different category.</p>' +
      (view.category ? '<button type="button" class="ui-button ui-button--secondary" aria-busy="false">Clear Filters</button>' : '') + '</div>'
  }
  const pageStart = (view.page - 1) * MODEL_PAGE_SIZE
  const loadMore = pageStart + LOAD_MORE_SIZE < view.total
    ? '<div class="models-browse__load-more"><button type="button" class="ui-button ui-button--secondary models-browse__load-more-button" aria-busy="false">Load more models' +
      '<svg class="models-browse__load-more-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg></button></div>'
    : ''
  const links = view.pagination
  const pagination = links?.previous || links?.next
    ? `<nav aria-label="Catalog pagination">${links.previous ? `<a href="${escapeHtml(links.previous)}">Previous page</a>` : ''}${links.next ? `<a href="${escapeHtml(links.next)}">Next page</a>` : ''}</nav>`
    : ''
  return `<div class="plugins-grid">${shown.map((product, index) =>
    productCardHtml(product, false, index === 0 ? 'first' : index < EAGER_CARDS ? 'eager' : undefined)).join('')}</div>${loadMore}${pagination}`
}

/** ModelsBrowsePage.tsx for a clean catalog address, as it first shows it. */
export function modelsBrowseHtml(view: ModelsBrowseView): string {
  return `<div class="plugins-browse models-browse">${heroHtml(view.category)}<div class="plugins-browse__body">${filtersHtml(view)}` +
    '<section class="plugins-browse-main"><div class="plugins-browse-toolbar"><p class="plugins-browse-toolbar__count">3D model</p>' +
    `<div class="plugins-browse-toolbar__controls">${sortHtml()}</div></div>${listingHtml(view)}</section></div></div>`
}
