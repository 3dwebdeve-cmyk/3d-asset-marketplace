import { Link } from 'react-router-dom'

import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { SEO_IMAGES, SEO_PAGES, SEO_REDIRECTS } from '../../config/adminPaths'
import { useAuthStore } from '../../store/authStore'
import '../../styles/seo-console.css'

/**
 * What the SEO console offers. Each section opens here as its phase ships; until then this
 * page lists what is coming. It lists only what the team can do (docs/SEO_CONSOLE_PLAN.md).
 */
const SECTIONS: { title: string; points: string[]; to?: string }[] = [
  {
    title: 'Pages',
    to: SEO_PAGES,
    points: [
      'Google title, description and keywords for every page, model, plugin, category and blog page.',
      'How each page looks when shared on Facebook, LinkedIn, X or WhatsApp.',
      'Index or noindex for each page, and its canonical address.',
      'A Google preview while you type. Structured data updates by itself.',
    ],
  },
  {
    title: 'Redirects',
    to: SEO_REDIRECTS,
    points: [
      'Send any old address to a new one with a simple From and To list (301 redirects).',
    ],
  },
  {
    title: 'Images',
    to: SEO_IMAGES,
    points: [
      'Upload pictures, and give each one alt text, a title, a caption and a description.',
      'Alt text for the pictures on model and plugin pages.',
    ],
  },
  {
    title: 'Blog',
    points: [
      'Write, edit and publish posts, now or at a date and time you pick.',
      'Authors, categories, tags, cover pictures and a full preview before publishing.',
    ],
  },
]

export function SeoHomePage() {
  const fullName = useAuthStore((state) => state.user?.full_name)
  const firstName = fullName?.trim().split(/\s+/)[0]

  return (
    <AdminPageShell
      titleId="seo-home-title"
      eyebrow={firstName ? `Welcome, ${firstName}` : 'SEO console'}
      title="SEO console"
      subtitle="Your workspace for search and sharing. Pages, Redirects and Images are open now; the other sections open here one by one. Every change you save is kept in a history you can restore from."
    >
      <ul className="seo-home__sections">
        {SECTIONS.map((section) => (
          <li key={section.title} className="seo-home__section">
            <h2 className="seo-home__section-title">
              {section.to ? <Link to={section.to}>{section.title}</Link> : <>{section.title} <span className="admin-sidebar__badge">Soon</span></>}
            </h2>
            <ul className="seo-home__points">
              {section.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </AdminPageShell>
  )
}
