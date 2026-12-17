import { describe, expect, it } from 'vitest'

import { siteFooterHtml, siteHeaderHtml } from './siteChrome'

function parse(html: string): Document {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
}

describe('siteHeaderHtml', () => {
  it('draws the header with the marketplace links and the current page marked', () => {
    const doc = parse(siteHeaderHtml('/plugins/uv-tools'))
    const links = Array.from(doc.querySelectorAll('.navbar__primary-links a'), (a) => [a.getAttribute('href'), a.textContent])
    expect(links).toEqual([
      ['/', 'Home'], ['/3d-models', '3D Models'], ['/plugins', 'Plugins'],
      ['/custom-projects', 'Custom Projects'], ['/blog', 'Blog'], ['/about', 'About'], ['/contact', 'Contact'],
    ])
    expect(doc.querySelector('[aria-current="page"]')?.textContent).toBe('Plugins')
    expect(doc.querySelector('a[href="/login"]')?.textContent).toBe('Login')
    expect(doc.querySelector('a[href="/register"]')?.textContent).toBe('Sign Up')
    expect(doc.querySelector('a.navbar__explore-trigger')?.getAttribute('href')).toBe('/categories')
  })

  it('names the models link "3D Models" on every page, as the app does', () => {
    const label = (path: string) => parse(siteHeaderHtml(path)).querySelector('.navbar__primary-links a[href="/3d-models"]')?.textContent
    expect(label('/')).toBe('3D Models')
    expect(label('/home')).toBe('3D Models')
    expect(label('/plugins')).toBe('3D Models')
  })

  it('holds the signed-out actions and the signed-in ones, for the saved session hint to pick', () => {
    const doc = parse(siteHeaderHtml('/about'))
    const guest = doc.querySelector('[data-session="guest"]')!
    expect(Array.from(guest.querySelectorAll('a'), (a) => a.getAttribute('href'))).toEqual(['/login', '/register'])
    const signedIn = doc.querySelector('[data-session="signed-in"]')!
    expect(signedIn.classList.contains('navbar__account-actions')).toBe(true)
    expect(signedIn.querySelector('a.navbar__cart-button--desktop')?.getAttribute('href')).toBe('/cart')
    expect(signedIn.querySelector('a.navbar__account-trigger')?.getAttribute('href')).toBe('/profile')
    expect(signedIn.querySelector('.navbar__account-trigger .navbar__account-avatar')).not.toBeNull()
    // Narrow screens: the cart sits before the menu button, as in the app.
    const toolbar = Array.from(doc.querySelector('.navbar__toolbar')!.children, (el) => el.className)
    expect(toolbar).toEqual(['navbar__icon-btn navbar__cart-button navbar__cart-button--mobile', 'navbar__menu-button'])
  })

  it('searches the catalog without the app, plugins from plugin pages', () => {
    const models = parse(siteHeaderHtml('/3d-models/furniture')).querySelector('form[role="search"]')!
    expect(models.getAttribute('action')).toBe('/3d-models')
    expect(models.querySelector('input')?.getAttribute('name')).toBe('search')
    expect(parse(siteHeaderHtml('/plugins')).querySelector('form')?.getAttribute('action')).toBe('/plugins')
  })

  it('repeats the search box in a row under the header, for phones', () => {
    const doc = parse(siteHeaderHtml('/plugins'))
    const row = doc.querySelector('header + .navbar--search-row')!
    expect(row.querySelector('form')?.getAttribute('action')).toBe('/plugins')
    expect(row.querySelector('input')?.getAttribute('placeholder')).toBe('Search plugins...')
    expect(parse(siteHeaderHtml('/about')).querySelector('.navbar--search-row input')?.getAttribute('placeholder')).toBe('Search 3D models...')
    expect(doc.querySelectorAll('#navbar-category-select')).toHaveLength(1)
  })

  it('leaves the search box out on the home page and the category list, as the app does', () => {
    for (const path of ['/', '/categories']) {
      const doc = parse(siteHeaderHtml(path))
      expect(doc.querySelector('form')).toBeNull()
      expect(doc.querySelector('header')?.classList.contains('navbar--marketplace-home')).toBe(true)
    }
  })
})

describe('siteFooterHtml', () => {
  it('has the footer columns and links of the real footer', () => {
    const doc = parse(siteFooterHtml())
    expect(Array.from(doc.querySelectorAll('.site-footer__heading'), (h) => h.textContent)).toEqual([
      'Marketplace', '3D Model Categories', 'Company', 'Legal & Trust',
    ])
    expect(doc.querySelectorAll('.site-footer__link')).toHaveLength(19)
    expect(doc.querySelector('a[href="/terms"]')?.textContent).toBe('Terms of Service')
    expect(doc.querySelector('.site-footer__copy')?.textContent).toBe('© AssetHive3D. All rights reserved.')
    // Inside the grid, as in SiteFooter.tsx: outside it, the last legal link runs into the line.
    expect(doc.querySelector('.site-footer__inner > .site-footer__bottom')).not.toBeNull()
  })
})
