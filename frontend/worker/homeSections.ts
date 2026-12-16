/**
 * The home page's sections under the hero, as plain HTML, for the page the Worker renders before
 * the app takes over: the three service links and "Trending Categories". They use the app's own
 * markup and classes (the home page's stylesheets, linked by seo.ts), so they look exactly like
 * the app's and nothing moves when it replaces them. Keep in step with ProductsBrowsePage.tsx and
 * CategoryTile.tsx; a test compares them element for element.
 */
import { LOCAL_CATEGORY_IMAGES, responsiveImageProps } from '../src/components/categoryImages'
import { categoryPath } from '../src/lib/categorySeo'
import { BROWSE_SERVICES } from '../src/lib/homeContent'
import { categoryIconSvg } from './categoryIcons'
import { safeImageSrc } from './homeRails'
import { escapeHtml } from './html'

export interface HomeCategory {
  name: string
  slug: string
  image?: string | null
}

export function homeServicesHtml(noPlugins = false): string {
  const cards = BROWSE_SERVICES.map((service) =>
    '<article class="browse-service-card"><div class="browse-service-card__copy">' +
    `<h2 class="browse-service-card__title">${escapeHtml(service.title)}</h2>` +
    `<p class="browse-service-card__text">${escapeHtml(service.description)}</p>` +
    `<a class="browse-service-card__btn" href="${escapeHtml(service.path)}">${escapeHtml(noPlugins && service.path === '/plugins' ? 'Coming Soon' : service.buttonText)}</a></div>` +
    '<div class="browse-service-card__art" aria-hidden="true">' +
    `<img src="${escapeHtml(service.iconSrc)}" alt="${escapeHtml(service.title)}" width="${service.iconWidth}" height="${service.iconHeight}" class="browse-service-card__icon-img" loading="lazy" decoding="async" /></div>` +
    '</article>').join('')
  return '<section class="browse-service-cards" aria-labelledby="marketplace-services-heading">' +
    '<h2 id="marketplace-services-heading" class="visually-hidden">Explore the AssetHive3D marketplace</h2>' +
    `${cards}</section>`
}

function categoryTileHtml(category: HomeCategory): string {
  const slug = category.slug.trim().toLowerCase()
  const localImage = LOCAL_CATEGORY_IMAGES[slug]
  const imageSrc = localImage ?? safeImageSrc(category.image) ?? ''
  let media = '<div class="browse-category-card__placeholder" aria-hidden="true"></div>'
  if (imageSrc) {
    const image = responsiveImageProps(imageSrc, Boolean(localImage))
    const responsive = 'srcSet' in image && image.srcSet && image.sizes
      ? ` srcset="${escapeHtml(image.srcSet)}" sizes="${escapeHtml(image.sizes)}"` : ''
    media = `<img src="${escapeHtml(image.src)}"${responsive} width="1000" height="566" alt="${escapeHtml(`${category.name} 3D model collection`)}" ` +
      'class="browse-category-card__image" loading="lazy" decoding="async" />'
  }
  return `<a class="browse-category-card browse-category-card--${escapeHtml(slug)}" href="${escapeHtml(categoryPath(slug))}" aria-label="${escapeHtml(`Browse ${category.name} 3D models`)}">` +
    `<div class="browse-category-card__media">${media}<div class="browse-category-card__overlay" aria-hidden="true"></div></div>` +
    `<div class="browse-category-card__content"><div class="browse-category-card__icon-badge" aria-hidden="true">${categoryIconSvg(slug)}</div>` +
    `<span class="browse-category-card__name">${escapeHtml(category.name)}</span></div></a>`
}

/** "Trending Categories", with the categories already in the app's order (homeTrendingCategories). */
export function homeCategoriesHtml(categories: readonly HomeCategory[]): string {
  const tiles = categories.length
    ? categories.map(categoryTileHtml).join('')
    : '<p class="browse-rail__empty">Categories will appear here as the catalog grows.</p>'
  return '<section class="browse-rail-section browse-rail-section--categories" aria-labelledby="trending-categories-heading" role="region">' +
    '<div class="browse-rail-section__header"><h2 id="trending-categories-heading" class="browse-rail-section__title">Trending Categories</h2>' +
    '<a class="browse-rail-section__view-all" href="/categories">View all categories →</a></div>' +
    `<div class="browse-category-grid">${tiles}</div></section>`
}
