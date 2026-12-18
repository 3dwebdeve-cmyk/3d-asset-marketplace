import { Fragment } from 'react'
import { Link } from 'react-router-dom'

import { parseInline } from '../../lib/blogBody'

/** A line of a post's text: plain words, **bold**, links to the site's pages and to other sites. */
export function BlogText({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, index) => {
        if (part.kind === 'bold') return <strong key={index}>{part.text}</strong>
        if (part.kind === 'link') {
          return part.external
            ? <a key={index} href={part.href} rel="noopener noreferrer">{part.text}</a>
            : <Link key={index} to={part.href}>{part.text}</Link>
        }
        return <Fragment key={index}>{part.text}</Fragment>
      })}
    </>
  )
}

export function BlogCrumbs({ crumbs, lastLabel }: { crumbs: { name: string; path: string }[]; lastLabel?: string }) {
  return (
    <nav className="blog-page__crumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1
          return (
            <li key={crumb.path}>
              <Link to={crumb.path} aria-current={last ? 'page' : undefined}>{last && lastLabel ? lastLabel : crumb.name}</Link>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
