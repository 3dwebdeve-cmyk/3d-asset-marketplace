import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { getSeoImageHistory, restoreSeoImageText } from '../../api/seoApi'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Pagination } from '../../components/ui/Pagination'
import { getApiErrorMessage } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import type { SeoImageText, SeoImageTextVersion } from '../../types/seo'

const FIELD_LABELS: Record<keyof SeoImageText, string> = {
  alt_text: 'Alt text',
  title: 'Title',
  caption: 'Caption',
  description: 'Description',
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function summary(version: SeoImageTextVersion): string {
  const parts = (Object.keys(FIELD_LABELS) as (keyof SeoImageText)[])
    .filter((field) => field in version.values)
    .map((field) => `${FIELD_LABELS[field]}: ${version.values[field] ? `“${version.values[field]}”` : 'built-in text'}`)
  return parts.join(' · ')
}

/** Every text save for one library picture (imageId) or one gallery (path), with restore. */
export function SeoImageHistory({ imageId, path }: { imageId?: string; path?: string }) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [confirming, setConfirming] = useState<string | null>(null)
  const key = ['seo', 'image-history', imageId ?? '', path ?? '', page]
  const historyQuery = useQuery({
    queryKey: key,
    queryFn: () => getSeoImageHistory({ image_id: imageId, path, page }),
    placeholderData: keepPreviousData,
  })
  const restore = useMutation({
    mutationFn: (versionId: string) => restoreSeoImageText(versionId),
    onSuccess: async () => {
      setConfirming(null)
      toast.success('Restored.')
      await queryClient.invalidateQueries({ queryKey: ['seo', 'image-history'] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'images'] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'image'] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'gallery'] })
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Could not restore that version.')),
  })

  if (historyQuery.isLoading) return <p className="seo-field__hint">Loading history…</p>
  if (historyQuery.isError) return <ErrorState title="Could not load the history" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
  const data = historyQuery.data
  if (!data?.results.length) return <p className="seo-field__hint">No saves yet. Every save will be listed here, and any of them can be put back.</p>
  return (
    <>
      <ol className="seo-history">
        {data.results.map((version) => (
          <li key={version.id} className="seo-history__item">
            <div>
              <strong>{version.action === 'restore' ? 'Restored' : 'Saved'}{version.label ? `: ${version.label}` : ''}</strong>
              <span className="seo-history__who">{formatWhen(version.created_at)}{version.saved_by_name ? ` by ${version.saved_by_name}` : ''}</span>
              <span className="seo-history__what">{summary(version)}</span>
            </div>
            {confirming === version.id ? (
              <span className="seo-history__actions">
                <Button isLoading={restore.isPending} onClick={() => restore.mutate(version.id)}>Confirm restore</Button>
                <Button variant="secondary" onClick={() => setConfirming(null)}>Cancel</Button>
              </span>
            ) : (
              <Button variant="secondary" onClick={() => setConfirming(version.id)}>Restore</Button>
            )}
          </li>
        ))}
      </ol>
      <Pagination page={page} totalPages={Math.ceil(data.count / 50)} onPageChange={setPage} ariaLabel="History pages" />
    </>
  )
}
