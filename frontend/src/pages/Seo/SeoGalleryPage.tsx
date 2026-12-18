import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { getSeoGallery, saveSeoGallery } from '../../api/seoApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Input } from '../../components/ui/Input'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { SEO_IMAGES } from '../../config/adminPaths'
import { getApiErrorMessage } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import type { SeoGalleryKind, SeoImageErrors } from '../../types/seo'
import { SeoImageHistory } from './SeoImageHistory'
import { IMAGE_TEXT_LIMITS, altTextWarning } from './seoImageText'
import '../../styles/seo-console.css'

/** Alt text for every picture on one model or plugin page (``?kind=model&slug=oak-chair``). */
export function SeoGalleryPage() {
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const kind: SeoGalleryKind = params.get('kind') === 'plugin' ? 'plugin' : 'model'
  const slug = params.get('slug') ?? ''
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const galleryQuery = useQuery({
    queryKey: ['seo', 'gallery', kind, slug],
    queryFn: () => getSeoGallery(kind, slug),
    enabled: Boolean(slug),
  })
  const gallery = galleryQuery.data
  const valueOf = (id: string, saved: string) => drafts[id] ?? saved
  // Pictures whose alt text differs from what is saved.
  const dirty = gallery ? gallery.pictures.filter((picture) => picture.id in drafts && drafts[picture.id] !== picture.alt_text) : []

  const save = useMutation({
    mutationFn: () => saveSeoGallery(kind, slug, dirty.map((picture) => ({ id: picture.id, alt_text: drafts[picture.id] }))),
    onSuccess: async (saved) => {
      queryClient.setQueryData(['seo', 'gallery', kind, slug], saved)
      setDrafts({})
      setErrors({})
      toast.success(saved.changed ? 'Saved. The page shows it within a few seconds.' : 'Nothing changed.')
      await queryClient.invalidateQueries({ queryKey: ['seo', 'galleries'] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'image-history'] })
    },
    onError: (error) => {
      const body = isAxiosError<SeoImageErrors>(error) ? error.response?.data : undefined
      if (body?.code === 'stale') {
        toast.error(body.errors?.pictures ?? 'The pictures changed. Reload and try again.')
        void galleryQuery.refetch()
        return
      }
      setErrors(body?.errors ?? {})
      if (!body?.errors) toast.error(getApiErrorMessage(error, 'Could not save the alt text.'))
    },
  })

  const backTo = `${SEO_IMAGES}?tab=${kind}`
  if (!slug) {
    return (
      <AdminPageShell titleId="seo-gallery-title" eyebrow="SEO console" title="Picture alt text" subtitle="">
        <p className="seo-field__hint">Choose a model or plugin from <Link to={backTo}>the list</Link>.</p>
      </AdminPageShell>
    )
  }
  return (
    <AdminPageShell
      titleId="seo-gallery-title"
      eyebrow="SEO console · Images"
      title={gallery ? gallery.name : 'Picture alt text'}
      subtitle="Describe what each picture shows. A picture left blank keeps its built-in text, shown in grey."
    >
      <p><Link to={backTo}>← Back to the list</Link>{gallery ? <> · <a href={gallery.path} target="_blank" rel="noreferrer">Open the page</a></> : null}</p>
      {galleryQuery.isLoading ? (
        <TableSkeleton label="Loading the pictures..." />
      ) : galleryQuery.isError || !gallery ? (
        <ErrorState title="Could not load the pictures" error={galleryQuery.error} onRetry={() => void galleryQuery.refetch()} />
      ) : (
        <>
          <ol className="seo-gallery">
            {gallery.pictures.map((picture, index) => {
              const value = valueOf(picture.id, picture.alt_text)
              const over = value.length > IMAGE_TEXT_LIMITS.alt_text
              const warning = altTextWarning(value)
              const fieldId = `seo-alt-${picture.id}`
              return (
                <li key={picture.id} className="seo-gallery__item">
                  <img className="seo-gallery__picture" src={picture.image_url} alt="" loading="lazy" />
                  <div className="seo-field">
                    <label htmlFor={fieldId} className="form-field__label">
                      Picture {index + 1}{picture.is_primary ? ' (main picture, also used when the page is shared)' : ''}
                    </label>
                    <Input id={fieldId} value={value} placeholder={picture.default_alt} hasError={over || Boolean(errors[picture.id])}
                      onChange={(event) => setDrafts((current) => ({ ...current, [picture.id]: event.target.value }))} />
                    <p className={`seo-field__count${over ? ' seo-field__count--over' : ''}`}>{value.length} / {IMAGE_TEXT_LIMITS.alt_text}</p>
                    {errors[picture.id] ? <p className="form-field__error" role="alert">{errors[picture.id]}</p> : null}
                    {warning ? <p className="seo-field__hint seo-field__hint--warn">{warning}</p> : null}
                    {picture.alt_text ? (
                      <button type="button" className="seo-link-button" onClick={() => setDrafts((current) => ({ ...current, [picture.id]: '' }))}>
                        Use the built-in text
                      </button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ol>
          <div className="seo-editor__actions">
            <Button isLoading={save.isPending} disabled={dirty.length === 0} onClick={() => save.mutate()}>
              {dirty.length > 1 ? `Save ${dirty.length} changes` : 'Save'}
            </Button>
            <Button variant="secondary" disabled={dirty.length === 0} onClick={() => { setDrafts({}); setErrors({}) }}>Undo changes</Button>
          </div>
          <section className="seo-section" aria-labelledby="seo-gallery-history-title">
            <h2 id="seo-gallery-history-title" className="seo-section__title">History</h2>
            <SeoImageHistory path={gallery.path} />
          </section>
        </>
      )}
    </AdminPageShell>
  )
}
