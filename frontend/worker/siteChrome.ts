/**
 * The site's header and footer as plain HTML, for the page the Worker renders before the app
 * takes over. They use the app's own classes (src/styles/navbar.css and the footer styles are
 * in the stylesheet every page loads), so the first screen already looks like the site.
 *
 * The Worker cannot know who is signed in, so the header holds both the signed-out actions
 * (Login, Sign Up) and the signed-in ones (cart, account), and the browser's saved session hint
 * picks which show (src/lib/sessionHint.ts, src/styles/preloader.css). Without the app, links
 * still work and the search box searches the catalog; the menus open once the app is ready.
 * Keep these in step with src/components/Navbar.tsx and src/components/SiteFooter.tsx.
 */
import { SITE_BENEFITS, SITE_BENEFIT_ICON_COLOR } from '../src/lib/siteBenefits'
import { escapeHtml } from './html'

const LOGO = '<img src="/images/AssetHive%203D.svg" alt="AssetHive3D" class="navbar__brand-logo" width="176" height="30" />'

const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>'
const CART_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3h3.2l2.4 11.5a1.5 1.5 0 0 0 1.5 1.2h8.8a1.5 1.5 0 0 0 1.5-1.2L22 6.5H6.2" /><path d="M10 6.5v8" /><path d="M14 6.5v8" /><path d="M18 6.5v6" /><circle cx="9" cy="20.5" r="1.5" fill="currentColor" stroke="none" /><circle cx="18" cy="20.5" r="1.5" fill="currentColor" stroke="none" /></svg>'
const MENU_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16" /></svg>'

const PRIMARY_LINKS: ReadonlyArray<readonly [string, string, (path: string) => boolean]> = [
  ['/', 'Home', (path) => path === '/' || path === '/home'],
  // A model page marks no link, as in the app (Navbar.tsx's isModelsRoute).
  ['/3d-models', '3D Models', (path) => path.startsWith('/3d-models')],
  ['/plugins', 'Plugins', (path) => path.startsWith('/plugins')],
  ['/custom-projects', 'Custom Projects', (path) => path.startsWith('/custom-projects')],
  ['/about', 'About', (path) => path === '/about'],
  ['/contact', 'Contact', (path) => path === '/contact'],
]

function link(href: string, label: string, className: string, active = false): string {
  const current = active ? ' aria-current="page"' : ''
  const activeClass = active ? ` ${className}--active` : ''
  return `<a class="${className}${activeClass}" href="${escapeHtml(href)}"${current}>${escapeHtml(label)}</a>`
}

/** The cart, as Navbar.tsx draws it for a signed-in customer; a link to the cart page here. */
function cartLink(placement: 'desktop' | 'mobile'): string {
  return `<a class="navbar__icon-btn navbar__cart-button navbar__cart-button--${placement}" href="/cart" aria-label="Cart">${CART_ICON}</a>`
}

/** The site header for ``path``, as Navbar.tsx draws it, signed out or signed in. */
export function siteHeaderHtml(path: string): string {
  // The home page and the category list show no search box in the header (Navbar.tsx).
  const marketplaceHeader = path === '/' || path === '/home' || path === '/categories'
  const searchPath = path.startsWith('/plugins') ? '/plugins' : '/3d-models'
  const searchLabel = searchPath === '/plugins' ? 'Search plugins' : 'Search 3D models'
  const searchForm = (placeholder: string, triggerId: string) =>
    `<form class="navbar__search" role="search" action="${searchPath}" method="get">` +
    // Narrow screens: the category picker before the box (shown by src/styles/preloader.css).
    `<div class="navbar__search-cat"><button type="button"${triggerId} class="navbar__search-cat-trigger" aria-expanded="false" aria-haspopup="menu" aria-label="All Categories">` +
    '<span class="navbar__search-cat-trigger-label">All Categories</span><span class="navbar__search-cat-trigger-chevron" aria-hidden="true"></span></button></div>' +
    `<input type="search" name="search" maxlength="100" class="navbar__search-input" placeholder="${placeholder}" aria-label="${searchLabel}" />` +
    `<button type="submit" class="navbar__search-submit" aria-label="Search">${SEARCH_ICON}</button></form>`
  const search = marketplaceHeader ? '' : searchForm('Search 3D models, plugins, creators...', ' id="navbar-category-select"')
  // Phones: search in its own row under the header, as in the app. CSS shows one of the two.
  const phoneSearch = marketplaceHeader ? '' :
    `<div class="navbar navbar--search-row">${searchForm(`${searchLabel}...`, '')}</div>`
  // The app's home page names the models link "3D Model" (Navbar.tsx); every other page "3D Models".
  const home = path === '/' || path === '/home'
  const links = PRIMARY_LINKS.map(([href, label, isActive]) =>
    link(href, home && href === '/3d-models' ? '3D Model' : label, 'navbar__link', isActive(path))).join('')

  return `<header class="navbar${marketplaceHeader ? ' navbar--marketplace-home' : ''} site-page-summary__navbar">` +
    '<nav class="navbar__inner" aria-label="Main">' +
    `<div class="navbar__start"><a class="navbar__brand" href="/" aria-label="AssetHive3D">${LOGO}</a>` +
    '<div class="navbar__explore navbar__explore--desktop"><a class="navbar__explore-trigger" href="/categories">Explore<span class="navbar__explore-trigger-chevron" aria-hidden="true"></span></a></div></div>' +
    search +
    // Narrow screens: the menu button leads to the footer's links until the app's menu works.
    `<div class="navbar__toolbar">${cartLink('mobile')}<a class="navbar__menu-button" href="#site-page-summary-footer" aria-label="Open menu"><span class="navbar__menu-icon" aria-hidden="true">${MENU_ICON}</span></a></div>` +
    `<div class="navbar__actions navbar__actions--desktop"><div class="navbar__primary-links">${links}</div>` +
    '<div class="navbar__account-actions navbar__account-actions--guest" data-session="guest"><div class="navbar__guest-auth-pill">' +
    '<a class="navbar__link" href="/login">Login</a><span class="navbar__guest-auth-divider" aria-hidden="true"></span>' +
    '<a class="navbar__link navbar__link--primary" href="/register">Sign Up</a></div></div>' +
    `<div class="navbar__account-actions" data-session="signed-in">${cartLink('desktop')}` +
    '<div class="navbar__account"><a class="navbar__account-trigger" href="/profile" aria-label="Your account">' +
    '<span class="navbar__account-avatar" aria-hidden="true"></span></a></div></div></div>' +
    '</nav></header>' + phoneSearch
}

const FOOTER_COLUMNS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
  ['Marketplace', [
    ['/', 'Home'], ['/3d-models', '3D Models'], ['/plugins', 'Blender & Unreal Plugins'],
    ['/custom-projects', 'Custom Projects'],
  ]],
  ['3D Model Categories', [
    ['/3d-models/furniture', 'Furniture 3D Models'], ['/3d-models/interior-3d-models', 'Interior 3D Models'],
    ['/3d-models/household', 'Household 3D Models'], ['/3d-models/lights', 'Lighting 3D Models'],
  ]],
  ['Company', [['/about', 'About Us'], ['/custom-projects', 'Hire a Freelancer'], ['/faq', 'Help & FAQ'], ['/guides', '3D Model Guides'], ['/contact', 'Contact']]],
  ['Legal & Trust', [
    ['/terms', 'Terms of Service'], ['/privacy', 'Privacy Policy'], ['/refunds', 'Refund Policy'],
    ['/license', 'License'], ['/cookies', 'Cookie Policy'],
  ]],
]

/** The strip of site features above the footer, as SiteBenefitsBanner.tsx draws it. */
export function siteBenefitsHtml(): string {
  const items = SITE_BENEFITS.map((item) => '<div class="site-features-banner__item"><span class="site-features-banner__icon">' +
    `<svg viewBox="${escapeHtml(item.viewBox)}" width="36" height="36" fill="none" aria-hidden="true">` +
    item.paths.map((d) => `<path fill="${SITE_BENEFIT_ICON_COLOR}" d="${escapeHtml(d)}"></path>`).join('') +
    `</svg></span><div class="site-features-banner__info"><p class="site-features-banner__title">${escapeHtml(item.title)}</p>` +
    `<p class="site-features-banner__text">${escapeHtml(item.text)}</p></div></div>`).join('')
  return `<section class="site-features-banner" aria-label="Our features"><div class="site-features-banner__content"><div class="site-features-banner__grid">${items}</div></div></section>`
}

/** The site footer, as SiteFooter.tsx draws it. */
export function siteFooterHtml(): string {
  const columns = FOOTER_COLUMNS.map(([heading, links]) =>
    `<div class="site-footer__col"><h2 class="site-footer__heading">${escapeHtml(heading)}</h2>` +
    links.map(([href, label]) => `<a class="site-footer__link" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`).join('') +
    '</div>').join('')
  return '<footer class="site-footer" id="site-page-summary-footer"><div class="site-footer__inner">' +
    '<div class="site-footer__brand-col"><a class="site-footer__brand" href="/">' +
    '<img src="/images/AssetHive%203D.svg?v=2" alt="AssetHive3D" width="176" height="30" /></a>' +
    '<p class="site-footer__blurb">AssetHive3D is a marketplace for furniture and interior 3D models, with Blender and ' +
    'Unreal plugins and custom 3D work for studios and creators.</p></div>' +
    `<nav class="site-footer__columns" aria-label="Footer">${columns}</nav>` +
    '<div class="site-footer__bottom"><p class="site-footer__copy">&copy; AssetHive3D. All rights reserved.</p></div></div></footer>'
}
