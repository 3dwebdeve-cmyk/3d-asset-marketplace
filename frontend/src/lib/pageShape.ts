/** The loading skeleton shapes for a whole page (components/ui/Skeleton.tsx, PageSkeleton). */
export type PageShape = 'catalog' | 'product' | 'account' | 'admin' | 'form' | 'text'

/** Which page shape fits an address, for loading before the page's own code is known. */
export function pageShapeFor(pathname: string): PageShape {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  if (path.startsWith('/console') || path.startsWith('/admin')) return 'admin'
  if (/^\/(products|plugins)\/[^/]+$/.test(path)) return 'product'
  if (path.endsWith('/customise') || path === '/profile' || path === '/contact' || path === '/custom-projects') return 'form'
  if (path.startsWith('/dashboard') || path === '/cart' || path.startsWith('/checkout')) return 'account'
  if (path === '/' || path === '/categories' || path === '/sales' || path === '/free-3d-models'
    || path.startsWith('/3d-models') || path === '/plugins' || path === '/products') return 'catalog'
  return 'text'
}
