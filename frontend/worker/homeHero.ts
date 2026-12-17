/**
 * The home page's hero as plain HTML, for the page the Worker renders before the app takes over.
 * It uses the app's own classes (src/styles/home-hero.css, linked from index.html), so it looks
 * exactly like the app's hero and nothing moves when the app replaces it.
 *
 * Without the app it still works: the search box and the links go to the catalog with the same
 * search or order the app's buttons use. Keep in step with src/components/MarketplaceHero.tsx.
 */
import { HOME_HEADING } from '../src/lib/homeContent'
import { escapeHtml } from './html'

const ARROW_UP_RIGHT = (size: number) =>
  `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">` +
  '<path d="M4 12 12 4M6 4h6v6" stroke-linecap="round" stroke-linejoin="round"></path></svg>'
const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">' +
  '<circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.6-3.6" stroke-linecap="round"></path></svg>'
const ARROW_RIGHT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
  '<path d="M5 12h14M14 7l5 5-5 5" stroke-linecap="round" stroke-linejoin="round"></path></svg>'

// The same lists as MarketplaceHero.tsx. The app shows "Trending" as the chosen order.
const TRENDING_TAGS: ReadonlyArray<readonly [string, string]> = [
  ['3D Models', ''], ['Furniture', 'Furniture'], ['Interior', 'Interior'], ['Lighting', 'Lighting'], ['Plants', 'Plants'],
]
const SORT_PILLS: ReadonlyArray<readonly [string, string]> = [
  ['Newest', '-created_at'], ['Top Selling', '-total_downloads'], ['Trending', '-review_count'],
]
const ACTIVE_SORT = '-review_count'

function modelsUrl(search: string, ordering = ''): string {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  // Newest is the catalog's own order, so its address is the plain one.
  if (ordering && ordering !== '-created_at') params.set('ordering', ordering)
  const query = params.toString()
  return query ? `/3d-models?${query}` : '/3d-models'
}

/** The home hero. Its heading is the page's h1, labelled for the summary's aria-labelledby. */
export function homeHeroHtml(): string {
  const tags = TRENDING_TAGS.map(([label, search]) =>
    `<a class="home-marketplace-trending__chip" href="${escapeHtml(modelsUrl(search))}">${ARROW_UP_RIGHT(9)}${escapeHtml(label)}</a>`).join('')
  const sorts = SORT_PILLS.map(([label, ordering]) => {
    const active = ordering === ACTIVE_SORT
    return `<a class="home-marketplace-sort__btn${active ? ' home-marketplace-sort__btn--active' : ''}" href="${escapeHtml(modelsUrl('', ordering))}"` +
      `${active ? ' aria-current="true"' : ''}>${ARROW_UP_RIGHT(10)}${escapeHtml(label)}</a>`
  }).join('')
  return '<section class="home-marketplace-hero" aria-label="Marketplace search"><div class="home-marketplace-hero__stage">' +
    '<div class="home-marketplace-hero__backdrop" aria-hidden="true"></div><div class="home-marketplace-hero__shade" aria-hidden="true"></div>' +
    '<div class="home-marketplace-hero__content">' +
    `<h1 id="page-summary-title" class="home-marketplace-hero__title">${escapeHtml(HOME_HEADING)}</h1>` +
    '<form class="home-marketplace-search" role="search" action="/3d-models" method="get">' +
    `<label class="home-marketplace-search__field">${SEARCH_ICON}` +
    '<input type="search" name="search" maxlength="100" class="home-marketplace-search__input" aria-label="Search marketplace" placeholder="Search furniture, interiors, and lighting" /></label>' +
    `<button type="submit" class="home-marketplace-search__submit" aria-label="Search"><span>Search</span>${ARROW_RIGHT}</button></form>` +
    `<div class="home-marketplace-trending" aria-label="Trending searches"><span class="home-marketplace-trending__label">Trending:</span>${tags}</div>` +
    `<div class="home-marketplace-sort" role="group" aria-label="Sort 3D models">${sorts}</div>` +
    '</div></div></section>'
}
