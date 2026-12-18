import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'

import { listSeoPages } from '../../api/seoApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { ErrorState } from '../../components/ui/ErrorState'
import { Input } from '../../components/ui/Input'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { seoPageEditPath } from '../../config/adminPaths'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import type { SeoPageFilter } from '../../types/seo'
import { fixedPageName } from './seoPageDefaults'
import '../../styles/seo-console.css'

const PAGE_SIZE = 25
const FILTERS: { value: SeoPageFilter; label: string }[] = [
  { value: '', label: 'All pages' },
  { value: 'edited', label: 'Edited pages' },
  { value: 'noindex', label: 'Noindex pages' },
  { value: 'canonical', label: 'Canonical set' },
]

function formatWhen(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Every public page: search, filter by kind, and open one to edit its tags. */
export function SeoPagesPage() {
  // Kept in the address, so Back from a page returns to the same list.
  const [params, setParams] = useSearchParams()
  const search = params.get('search') ?? ''
  const group = params.get('group') ?? ''
  const filter = (params.get('filter') ?? '') as SeoPageFilter
  const page = Math.max(1, Number(params.get('page')) || 1)
  const debouncedSearch = useDebouncedValue(search)

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }

  const pagesQuery = useQuery({
    queryKey: ['seo', 'pages', { search: debouncedSearch, group, filter, page }],
    queryFn: () => listSeoPages({ search: debouncedSearch || undefined, group: group || undefined, filter: filter || undefined, page, page_size: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })
  const data = pagesQuery.data

  return (
    <AdminPageShell
      titleId="seo-pages-title"
      eyebrow="SEO console"
      title="Page tags"
      subtitle="Choose a page to set its Google title and description, how it looks when shared, whether search engines may list it, and its canonical address."
    >
      <div className="admin-filters seo-pages__filters">
        <div className="seo-pages__search">
          <Input
            type="search"
            aria-label="Search pages"
            placeholder="Search by name or address..."
            value={search}
            onChange={(event) => update({ search: event.target.value })}
          />
        </div>
        <select className="ui-input" aria-label="Filter by kind of page" value={group} onChange={(event) => update({ group: event.target.value })}>
          <option value="">All kinds</option>
          {(data?.groups ?? []).map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <select className="ui-input" aria-label="Filter by status" value={filter} onChange={(event) => update({ filter: event.target.value })}>
          {FILTERS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.value === 'noindex' && data ? `${item.label} (${data.noindex_count})` : item.label}
            </option>
          ))}
        </select>
      </div>

      {pagesQuery.isLoading ? (
        <TableSkeleton label="Loading pages..." />
      ) : pagesQuery.isError ? (
        <ErrorState title="Could not load the pages" error={pagesQuery.error} onRetry={() => void pagesQuery.refetch()} />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table seo-pages__table">
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col">Kind</th>
                <th scope="col">Status</th>
                <th scope="col">Last saved</th>
              </tr>
            </thead>
            <tbody>
              {data?.results.map((item) => (
                <tr key={item.path}>
                  <td>
                    <Link className="seo-pages__name" to={seoPageEditPath(item.path)}>{fixedPageName(item.path) ?? item.name}</Link>
                    <span className="seo-pages__path">{item.path}</span>
                  </td>
                  <td>{item.group}</td>
                  <td>
                    <span className="seo-badges">
                      {item.edited ? <span className="seo-badge seo-badge--edited">Edited</span> : <span className="seo-badge">Built-in</span>}
                      {item.noindex ? <span className="seo-badge seo-badge--noindex">Noindex</span> : null}
                      {item.redirected ? <span className="seo-badge seo-badge--noindex">Redirected</span> : null}
                      {item.canonical_path ? <span className="seo-badge seo-badge--canonical" title={`Canonical: ${item.canonical_path}`}>Canonical</span> : null}
                    </span>
                  </td>
                  <td>
                    {item.updated_at ? (
                      <span className="seo-pages__saved">{formatWhen(item.updated_at)}{item.updated_by_name ? <span>by {item.updated_by_name}</span> : null}</span>
                    ) : <span className="seo-pages__saved seo-pages__saved--none">Never</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.results.length === 0 ? <p className="home-page__subtitle">No pages match.</p> : null}
          <footer className="seo-pages__footer">
            <span>{data?.count ?? 0} pages</span>
            <Pagination page={page} totalPages={Math.ceil((data?.count ?? 0) / PAGE_SIZE)} onPageChange={(next) => update({ page: next > 1 ? String(next) : '' })} ariaLabel="Page list pages" />
          </footer>
        </div>
      )}
    </AdminPageShell>
  )
}
