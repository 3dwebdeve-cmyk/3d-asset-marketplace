/**
 * SPA administrator control panel paths.
 *
 * Kept under `/console` so Compose/Nginx can proxy `/admin/` to Django admin
 * without stealing React deep links. REST APIs stay at `/api/v1/admin/…`.
 */

export const ADMIN_BASE = '/console'
export const ADMIN_LOGIN = `${ADMIN_BASE}/login`

/** Build a console path, e.g. adminPath('products') → `/console/products`. */
export function adminPath(subpath = ''): string {
  const trimmed = subpath.trim()
  if (!trimmed || trimmed === '/') {
    return ADMIN_BASE
  }
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return `${ADMIN_BASE}${withSlash}`
}

/** The SEO team's console. SEO Editors land here; Administrators can open it too. */
export const SEO_BASE = `${ADMIN_BASE}/seo`
export const SEO_LOGIN = `${SEO_BASE}/login`

/** Build an SEO console path, e.g. seoPath('pages') -> `/console/seo/pages`. */
export function seoPath(subpath = ''): string {
  const trimmed = subpath.trim()
  if (!trimmed || trimmed === '/') {
    return SEO_BASE
  }
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return `${SEO_BASE}${withSlash}`
}

/** Page tags (phase 2): the list, and one page's editor (?path=/about). */
export const SEO_PAGES = seoPath('pages')
export const SEO_PAGE_EDIT = seoPath('pages/edit')
/** 301 redirect rules (phase 3). */
export const SEO_REDIRECTS = seoPath('redirects')
/** Image library and picture alt text (phase 4). */
export const SEO_IMAGES = seoPath('images')
export const SEO_IMAGE_GALLERY = seoPath('images/gallery')
/** The blog: posts, categories, tags and authors (phase 5). */
export const SEO_BLOG = seoPath('blog')
export const SEO_BLOG_EDIT = seoPath('blog/edit')
/** A post exactly as readers will see it, live or not. Drawn with the site's own header. */
export const SEO_BLOG_PREVIEW = seoPath('blog/preview')

export type SeoBlogTab = 'posts' | 'categories' | 'tags' | 'authors'

export function seoBlogPath(tab: SeoBlogTab = 'posts'): string {
  return tab === 'posts' ? SEO_BLOG : `${SEO_BLOG}?tab=${tab}`
}

/** The editor for one post; no id: a new post. */
export function seoBlogEditPath(postId?: string): string {
  return postId ? `${SEO_BLOG_EDIT}?id=${encodeURIComponent(postId)}` : SEO_BLOG_EDIT
}

export function seoBlogPreviewPath(postId: string): string {
  return `${SEO_BLOG_PREVIEW}?id=${encodeURIComponent(postId)}`
}

export function isSeoBlogPreviewPath(pathname: string): boolean {
  return pathname.toLowerCase().replace(/\/+$/, '') === SEO_BLOG_PREVIEW
}

/** The alt text editor for one model's or plugin's pictures. */
export function seoGalleryPath(kind: 'model' | 'plugin', slug: string): string {
  return `${SEO_IMAGE_GALLERY}?${new URLSearchParams({ kind, slug }).toString()}`
}

export function seoPageEditPath(pagePath: string): string {
  return `${SEO_PAGE_EDIT}?path=${encodeURIComponent(pagePath)}`
}

export function isSeoConsolePath(pathname: string): boolean {
  const lowered = pathname.toLowerCase()
  return lowered === SEO_BASE || lowered.startsWith(`${SEO_BASE}/`)
}

export function isSeoLoginPath(pathname: string): boolean {
  return pathname.toLowerCase().replace(/\/+$/, '') === SEO_LOGIN
}

export function isAdminSpaPath(pathname: string): boolean {
  return pathname === ADMIN_BASE || pathname.startsWith(`${ADMIN_BASE}/`)
}

export function isAdminLoginPath(pathname: string): boolean {
  return pathname === ADMIN_LOGIN
}

/**
 * Map legacy Vite `/admin…` bookmarks to `/console…`.
 * In Docker, Nginx serves `/admin/` as Django — these routes only apply in Vite.
 */
export function legacyAdminToConsolePath(
  pathname: string,
  search = '',
): string | null {
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    const rest = pathname.slice('/admin'.length)
    return `${ADMIN_BASE}${rest}${search}`
  }
  return null
}
