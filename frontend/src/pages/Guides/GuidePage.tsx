import { Link, useParams } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { buildGuideGraph, guideCrumbs, guideMeta } from '../../lib/guideSeo'
import { GUIDES_PATH, getGuide } from '../../lib/guides'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import '../../styles/guides.css'

export function GuidePage() {
  const { slug = '' } = useParams()
  const guide = getGuide(slug)
  // An unknown address, or one in another letter case, is not a second copy of a guide.
  const found = guide && guide.slug === slug ? guide : undefined

  useDocumentSeo(found
    ? { ...guideMeta(found), structuredData: buildGuideGraph(found) }
    : { title: '404 - Page Not Found', robots: 'noindex, nofollow' })

  if (!found) return <NotFoundPage />
  const crumbs = guideCrumbs(found)

  return (
    <main className="guide-page">
      <article className="guide-page__inner">
        <nav className="guide-page__crumbs" aria-label="Breadcrumb">
          <ol>
            {crumbs.map((crumb, index) => (
              <li key={crumb.path}>
                <Link to={crumb.path} aria-current={index === crumbs.length - 1 ? 'page' : undefined}>
                  {index === crumbs.length - 1 ? found.title : crumb.name}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        <h1>{found.h1}</h1>
        <p className="guide-page__intro">{found.intro}</p>
        {found.sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs?.map((text) => <p key={text}>{text}</p>)}
            {section.list && <ul>{section.list.map((item) => <li key={item}>{item}</li>)}</ul>}
            {section.steps && <ol>{section.steps.map((item) => <li key={item}>{item}</li>)}</ol>}
          </section>
        ))}
        <section className="guide-page__related">
          <h2>Keep reading</h2>
          <ul>
            {found.related.map((link) => <li key={link.path}><Link to={link.path}>{link.label}</Link></li>)}
          </ul>
        </section>
        <p className="guide-page__all"><Link to={GUIDES_PATH}>All 3D model guides</Link></p>
      </article>
    </main>
  )
}
