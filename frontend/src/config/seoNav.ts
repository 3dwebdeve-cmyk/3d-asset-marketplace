import type { AdminIconName } from '../components/admin/AdminIcon'
import { SEO_BASE, seoPath } from './adminPaths'

export interface SeoNavItem {
  label: string
  to: string
  icon: AdminIconName
  end?: boolean
  enabled: boolean
  /** Shown with a "Soon" badge until its phase ships. */
  comingSoon?: boolean
}

/**
 * The SEO console's sections. Each later phase switches its item on:
 * Pages (phase 2), Redirects (phase 3), Images (phase 4), Blog (phase 5).
 */
export const seoNavItems: SeoNavItem[] = [
  { label: 'Home', to: SEO_BASE, icon: 'home', end: true, enabled: true },
  { label: 'Pages', to: seoPath('pages'), icon: 'document', enabled: false, comingSoon: true },
  { label: 'Redirects', to: seoPath('redirects'), icon: 'link', enabled: false, comingSoon: true },
  { label: 'Images', to: seoPath('images'), icon: 'image', enabled: false, comingSoon: true },
  { label: 'Blog', to: seoPath('blog'), icon: 'list', enabled: false, comingSoon: true },
]
