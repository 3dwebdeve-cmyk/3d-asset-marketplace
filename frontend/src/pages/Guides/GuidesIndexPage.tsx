import { Link } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { buildGuidesIndexGraph, guideCrumbs, guidesIndexMeta } from '../../lib/guideSeo'
import { GUIDES, GUIDES_SEO, guidePath } from '../../lib/guides'
import '../../styles/guides.css'

export function GuidesIndexPage() {
  useDocumentSeo({ ...guidesIndexMeta(), structuredData: buildGuidesIndexGraph() })
  const crumbs = guideCrumbs()

  return (
    <main className="guide-page">
      <div className="guide-page__inner">
        <nav className="guide-page__crumbs" aria-label="Breadcrumb">
          <ol>
            {crumbs.map((crumb, index) => (
              <li key={crumb.path}>
                <Link to={crumb.path} aria-current={index === crumbs.length - 1 ? 'page' : undefined}>{crumb.name}</Link>
              </li>
            ))}
          </ol>
        </nav>
        <h1>{GUIDES_SEO.h1}</h1>
        <p className="guide-page__intro">{GUIDES_SEO.intro}</p>
        <ul className="guide-page__cards">
          {GUIDES.map((guide) => (
            <li key={guide.slug}>
              <h2><Link to={guidePath(guide.slug)}>{guide.h1}</Link></h2>
              <p>{guide.description}</p>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
