/**
 * The site's header and footer as plain HTML, for the page the Worker renders before the app
 * takes over. They use the app's own classes (src/styles/navbar.css and the footer styles are
 * in the stylesheet every page loads), so the first screen already looks like the site.
 *
 * The header is the signed-out one: the Worker cannot know who is signed in, so a signed-in
 * visitor sees their account and cart appear when the app takes over. Without the app, links
 * still work and the search box searches the catalog; the menus open once the app is ready.
 * Keep these in step with src/components/Navbar.tsx and src/components/SiteFooter.tsx.
 */
import { escapeHtml } from './html'

const LOGO = '<img src="/images/AssetHive%203D.svg" alt="AssetHive3D" class="navbar__brand-logo" width="176" height="30" />'

const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>'
const MENU_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16" /></svg>'

const PRIMARY_LINKS: ReadonlyArray<readonly [string, string, (path: string) => boolean]> = [
  ['/', 'Home', (path) => path === '/' || path === '/home'],
  ['/3d-models', '3D Models', (path) => path.startsWith('/3d-models') || path.startsWith('/products')],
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

/** The signed-out site header for ``path``, as Navbar.tsx draws it. */
export function siteHeaderHtml(path: string): string {
  // The home page and the category list show no search box in the header (Navbar.tsx).
  const marketplaceHeader = path === '/' || path === '/home' || path === '/categories'
  const searchPath = path.startsWith('/plugins') ? '/plugins' : '/3d-models'
  const search = marketplaceHeader ? '' :
    `<form class="navbar__search" role="search" action="${searchPath}" method="get">` +
    `<input type="search" name="search" maxlength="100" class="navbar__search-input" placeholder="Search 3D models, plugins, creators..." aria-label="${searchPath === '/plugins' ? 'Search plugins' : 'Search 3D models'}" />` +
    `<button type="submit" class="navbar__search-submit" aria-label="Search">${SEARCH_ICON}</button></form>`
  const links = PRIMARY_LINKS.map(([href, label, isActive]) => link(href, label, 'navbar__link', isActive(path))).join('')

  return `<header class="navbar${marketplaceHeader ? ' navbar--marketplace-home' : ''} site-page-summary__navbar">` +
    '<nav class="navbar__inner" aria-label="Main">' +
    `<div class="navbar__start"><a class="navbar__brand" href="/" aria-label="AssetHive3D">${LOGO}</a>` +
    '<div class="navbar__explore navbar__explore--desktop"><a class="navbar__explore-trigger" href="/categories">Explore<span class="navbar__explore-trigger-chevron" aria-hidden="true"></span></a></div></div>' +
    search +
    // Narrow screens: the menu button leads to the footer's links until the app's menu works.
    `<div class="navbar__toolbar"><a class="navbar__menu-button" href="#site-page-summary-footer" aria-label="Open menu"><span class="navbar__menu-icon" aria-hidden="true">${MENU_ICON}</span></a></div>` +
    `<div class="navbar__actions navbar__actions--desktop"><div class="navbar__primary-links">${links}</div>` +
    '<div class="navbar__account-actions navbar__account-actions--guest"><div class="navbar__guest-auth-pill">' +
    '<a class="navbar__link" href="/login">Login</a><span class="navbar__guest-auth-divider" aria-hidden="true"></span>' +
    '<a class="navbar__link navbar__link--primary" href="/register">Sign Up</a></div></div></div>' +
    '</nav></header>'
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
  ['Company', [['/about', 'About Us'], ['/custom-projects', 'Hire a Freelancer'], ['/faq', 'Help & FAQ'], ['/contact', 'Contact']]],
  ['Legal & Trust', [
    ['/terms', 'Terms of Service'], ['/privacy', 'Privacy Policy'], ['/refunds', 'Refund Policy'],
    ['/license', 'License'], ['/cookies', 'Cookie Policy'],
  ]],
]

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
