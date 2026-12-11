import type { CSSProperties, ReactNode } from 'react'

import { pageShapeFor } from '../../lib/pageShape'

/**
 * Loading skeletons: grey, gently shimmering shapes of what is about to appear (cards, table
 * rows, a form), in place of a spinner. Styles are in styles/skeleton.css, which index.html
 * links, so the same shapes also show before the app's code has loaded.
 *
 * Each skeleton is one status region whose label is read out ("Loading your orders..."); the
 * shapes themselves are hidden from screen readers.
 */

interface SkeletonFrameProps {
  label: string
  className?: string
  children: ReactNode
}

function SkeletonFrame({ label, className = '', children }: SkeletonFrameProps) {
  return (
    <div className={`ui-skeleton-frame ${className}`.trim()} role="status" aria-live="polite" aria-busy="true">
      <span className="ui-skeleton__label">{label}</span>
      <div className="ui-skeleton-frame__shapes" aria-hidden="true">{children}</div>
    </div>
  )
}

/** One grey shape. */
export function SkeletonBlock({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div className={`ui-skeleton ${className}`.trim()} style={style} />
}

function Line({ width = '100%', tall = false }: { width?: string; tall?: boolean }) {
  return <SkeletonBlock className={`ui-skeleton--line${tall ? ' ui-skeleton--title' : ''}`} style={{ width }} />
}

// Varied, repeatable widths, so rows do not look stamped out.
const WIDTHS = ['92%', '68%', '80%', '55%', '74%', '86%', '61%']
const width = (index: number) => WIDTHS[index % WIDTHS.length]

/** A few lines of text, such as a paragraph or a short status. */
export function LinesSkeleton({ label = 'Loading...', lines = 3 }: { label?: string; lines?: number }) {
  return (
    <SkeletonFrame label={label} className="ui-skeleton-lines">
      {Array.from({ length: lines }, (_, index) => <Line key={index} width={width(index)} />)}
    </SkeletonFrame>
  )
}

/** Model, plugin or category cards: a picture, a title and a price. */
export function CardGridSkeleton({ label = 'Loading...', count = 6 }: { label?: string; count?: number }) {
  return (
    <SkeletonFrame label={label} className="ui-skeleton-grid">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="ui-skeleton-card">
          <SkeletonBlock className="ui-skeleton-card__media" />
          <Line width={width(index)} />
          <Line width="35%" />
        </div>
      ))}
    </SkeletonFrame>
  )
}

/** An admin table: a header row and rows of cells. */
export function TableSkeleton({ label = 'Loading...', rows = 8, columns = 5 }: {
  label?: string
  rows?: number
  columns?: number
}) {
  const grid = { gridTemplateColumns: `2fr repeat(${Math.max(columns - 1, 0)}, 1fr)` }
  return (
    <SkeletonFrame label={label} className="ui-skeleton-table">
      <div className="ui-skeleton-table__row ui-skeleton-table__row--head" style={grid}>
        {Array.from({ length: columns }, (_, column) => <Line key={column} width="60%" />)}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="ui-skeleton-table__row" style={grid}>
          {Array.from({ length: columns }, (_, column) => <Line key={column} width={width(row + column)} />)}
        </div>
      ))}
    </SkeletonFrame>
  )
}

/** Rows with a small picture: cart lines, orders, downloads, reviews. */
export function ListSkeleton({ label = 'Loading...', rows = 4, thumbnail = true }: {
  label?: string
  rows?: number
  thumbnail?: boolean
}) {
  return (
    <SkeletonFrame label={label} className="ui-skeleton-list">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="ui-skeleton-list__row">
          {thumbnail ? <SkeletonBlock className="ui-skeleton-list__thumb" /> : null}
          <div className="ui-skeleton-list__text">
            <Line width={width(index)} />
            <Line width="40%" />
          </div>
          <SkeletonBlock className="ui-skeleton--line ui-skeleton-list__end" />
        </div>
      ))}
    </SkeletonFrame>
  )
}

/** A form: labels and fields, then a button; optionally a picture beside it. */
export function FormSkeleton({ label = 'Loading...', fields = 5, media = false }: {
  label?: string
  fields?: number
  media?: boolean
}) {
  const form = (
    <div className="ui-skeleton-form__fields">
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} className="ui-skeleton-form__field">
          <Line width="30%" />
          <SkeletonBlock className="ui-skeleton-form__input" />
        </div>
      ))}
      <SkeletonBlock className="ui-skeleton-form__button" />
    </div>
  )
  return (
    <SkeletonFrame label={label} className={`ui-skeleton-form${media ? ' ui-skeleton-form--media' : ''}`}>
      {media ? <SkeletonBlock className="ui-skeleton-form__media" /> : null}
      {form}
    </SkeletonFrame>
  )
}

/** One record, such as an order or a payment: a title, facts and a box of lines. */
export function DetailSkeleton({ label = 'Loading...' }: { label?: string }) {
  return (
    <SkeletonFrame label={label} className="ui-skeleton-detail">
      <Line width="45%" tall />
      <div className="ui-skeleton-detail__facts">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index}>
            <Line width="50%" />
            <Line width={width(index)} />
          </div>
        ))}
      </div>
      <div className="ui-skeleton-detail__box">
        {Array.from({ length: 3 }, (_, index) => <Line key={index} width={width(index + 2)} />)}
      </div>
    </SkeletonFrame>
  )
}

/** Dashboard figures: a row of tiles and a chart. */
export function StatsSkeleton({ label = 'Loading...', tiles = 4 }: { label?: string; tiles?: number }) {
  return (
    <SkeletonFrame label={label} className="ui-skeleton-stats">
      <div className="ui-skeleton-stats__tiles">
        {Array.from({ length: tiles }, (_, index) => (
          <div key={index} className="ui-skeleton-stats__tile">
            <Line width="55%" />
            <Line width="35%" tall />
          </div>
        ))}
      </div>
      <SkeletonBlock className="ui-skeleton-stats__chart" />
    </SkeletonFrame>
  )
}

/** The shape of a model or plugin page: the picture beside the title, price and buy button. */
export function ProductPageSkeleton({ label = 'Loading...' }: { label?: string }) {
  return (
    <SkeletonFrame label={label} className="ui-skeleton-product">
      <SkeletonBlock className="ui-skeleton-product__media" />
      <div className="ui-skeleton-product__info">
        <Line width="75%" tall />
        <Line width="40%" />
        <Line />
        <Line width="65%" />
        <SkeletonBlock className="ui-skeleton-form__button" />
      </div>
    </SkeletonFrame>
  )
}

/**
 * A whole page while the app starts or a page's code loads, shaped for the address.
 * ``withHeader`` adds the site header, for the moments before the app has drawn its own.
 */
export function PageSkeleton({ label = 'Loading...', pathname, withHeader = false }: {
  label?: string
  pathname: string
  withHeader?: boolean
}) {
  const shape = pageShapeFor(pathname)
  const body = {
    catalog: (
      <>
        <div className="ui-skeleton-page__intro"><Line width="45%" tall /><Line width="70%" /></div>
        <CardGridSkeleton label={label} count={8} />
      </>
    ),
    product: <ProductPageSkeleton label={label} />,
    account: (
      <>
        <div className="ui-skeleton-page__intro"><Line width="30%" tall /></div>
        <ListSkeleton label={label} rows={4} />
      </>
    ),
    admin: (
      <div className="ui-skeleton-page__admin">
        <div className="ui-skeleton-page__sidebar" aria-hidden="true">
          {Array.from({ length: 8 }, (_, index) => <Line key={index} width={width(index)} />)}
        </div>
        <div className="ui-skeleton-page__admin-main">
          <div className="ui-skeleton-page__intro"><Line width="30%" tall /></div>
          <TableSkeleton label={label} rows={8} />
        </div>
      </div>
    ),
    form: (
      <>
        <div className="ui-skeleton-page__intro"><Line width="40%" tall /></div>
        <FormSkeleton label={label} fields={4} media={pathname.endsWith('/customise')} />
      </>
    ),
    text: (
      <>
        <div className="ui-skeleton-page__intro"><Line width="50%" tall /></div>
        <LinesSkeleton label={label} lines={7} />
      </>
    ),
  }[shape]

  return (
    <div className={`ui-skeleton-page ui-skeleton-page--${shape}`}>
      {withHeader && shape !== 'admin' ? <SiteHeaderSkeleton /> : null}
      <div className="ui-skeleton-page__body">{body}</div>
    </div>
  )
}

/** The site header's shape: the logo, the menu and the account buttons. */
function SiteHeaderSkeleton() {
  return (
    <div className="ui-skeleton-header" aria-hidden="true">
      <SkeletonBlock className="ui-skeleton-header__logo" />
      <div className="ui-skeleton-header__nav">
        {Array.from({ length: 4 }, (_, index) => <SkeletonBlock key={index} className="ui-skeleton--line" />)}
      </div>
      <SkeletonBlock className="ui-skeleton-header__search" />
      <SkeletonBlock className="ui-skeleton-header__icon" />
      <SkeletonBlock className="ui-skeleton-header__icon" />
    </div>
  )
}
