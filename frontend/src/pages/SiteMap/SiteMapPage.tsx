import { Link } from 'react-router-dom'

import { useAllCategories } from '../../hooks/useAllCategories'
import { useBlogIndex } from '../../hooks/useBlogIndex'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { categoryPath } from '../../lib/categorySeo'
import { BLOG_PATH, blogPostPath } from '../../lib/blog'
import { GUIDES } from '../../lib/guides'
import '../../styles/site-map.css'

interface SiteLink {
  label: string
  to: string
}

const marketplace: SiteLink[] = [
  { label: 'Home', to: '/' },
  { label: 'All 3D Models', to: '/3d-models' },
  { label: 'All Categories', to: '/categories' },
  { label: 'Plugins', to: '/plugins' },
  { label: 'Custom Projects', to: '/custom-projects' },
]

const company: SiteLink[] = [
  { label: 'About Us', to: '/about' },
  { label: 'Contact Us', to: '/contact' },
  { label: 'Help & FAQ', to: '/faq' },
]

const legal: SiteLink[] = [
  { label: '3D Model License', to: '/license' },
  { label: 'Terms of Service', to: '/terms' },
  { label: 'Privacy Policy', to: '/privacy' },
  { label: 'Refund Policy', to: '/refunds' },
  { label: 'Cookie Policy', to: '/cookies' },
]

const featuredCategorySlugs = new Set([
  'furniture', 'electronics', 'food-drink', 'household', 'lights', 'products', 'industrial',
])

const ICON_PATHS: Record<string, string> = {
  marketplace: 'M3 4h2l2 11h12l2-8H6M9 20h.01M18 20h.01',
  categories: 'M12 2 3 7l9 5 9-5-9-5ZM3 12l9 5 9-5M3 17l9 5 9-5',
  more: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  guides: 'M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1ZM12 5v15',
  company: 'M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM22 20v-2a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  legal: 'M12 2 4 5v6c0 5 3.4 8.5 8 11 4.6-2.5 8-6 8-11V5l-8-3Z',
}

function SiteMapCard({ title, icon, links }: { title: string; icon: keyof typeof ICON_PATHS; links: SiteLink[] }) {
  return (
    <section className="site-map__card" aria-label={title}>
      <h2 className="site-map__card-title">
        <span className="site-map__card-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICON_PATHS[icon]} />
          </svg>
        </span>
        {title}
      </h2>
      {links.length > 0 ? (
        <ul className="site-map__links">
          {links.map(({ label, to }) => (
            <li key={to}>
              <Link to={to}><span aria-hidden="true">›</span>{label}</Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="site-map__empty">Categories will appear here as the catalogue grows.</p>
      )}
    </section>
  )
}

export function SiteMapPage() {
  const categories = useAllCategories()
  const blog = useBlogIndex()

  useDocumentSeo({
    title: 'Site Map | AssetHive3D',
    description: 'Explore AssetHive3D pages, 3D model categories, guides and policies.',
    canonicalPath: '/site-map',
  })

  const categoryLinks = (categories.data ?? []).map((category) => ({
    label: category.name,
    to: categoryPath(category.slug),
    slug: category.slug,
  }))
  const featured = categoryLinks.filter((item) => featuredCategorySlugs.has(item.slug))
  const more = categoryLinks.filter((item) => !featuredCategorySlugs.has(item.slug))
  const guides: SiteLink[] = [
    { label: '3D Model Guides', to: '/guides' },
    ...GUIDES.map((guide) => ({ label: guide.title.split(':')[0], to: `/guides/${guide.slug}` })),
    { label: 'Blog', to: BLOG_PATH },
    ...(blog.data?.posts ?? []).map((post) => ({ label: post.seo_title || post.title, to: blogPostPath(post.slug) })),
  ]

  return (
    <main className="site-map">
      <div className="site-map__inner">
        <nav className="site-map__breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Home</Link><span aria-hidden="true"> / </span><span>Site Map</span>
        </nav>
        <header className="site-map__header">
          <h1>Site Map</h1>
          <p>Explore 3D models, categories, guides and resources.</p>
        </header>

        <div className="site-map__grid">
          <SiteMapCard title="Marketplace" icon="marketplace" links={marketplace} />
          <SiteMapCard title="3D Model Categories" icon="categories" links={featured} />
          <SiteMapCard title="More Categories" icon="more" links={more} />
          <SiteMapCard title="Learning & Guides" icon="guides" links={guides} />
          <SiteMapCard title="Company & Support" icon="company" links={company} />
          <SiteMapCard title="Legal & Policies" icon="legal" links={legal} />
        </div>
      </div>
    </main>
  )
}
