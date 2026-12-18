import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { deleteSeoImage, getSeoImage, listSeoGalleries, listSeoImages, updateSeoImage, uploadSeoImage } from '../../api/seoApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Input } from '../../components/ui/Input'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { seoGalleryPath } from '../../config/adminPaths'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { getApiErrorMessage } from '../../lib/apiError'
import { toast } from '../../lib/toast'
import type { SeoGalleryKind, SeoImageErrors, SeoImageText, SeoImageTextField, SeoLibraryImage } from '../../types/seo'
import { SeoImageHistory } from './SeoImageHistory'
import { IMAGE_TEXT_LIMITS, altTextWarning } from './seoImageText'
import '../../styles/seo-console.css'

const LIBRARY_PAGE_SIZE = 24
const GALLERY_PAGE_SIZE = 25
const EMPTY_TEXT: SeoImageText = { alt_text: '', title: '', caption: '', description: '' }
const TEXT_FIELDS: { field: SeoImageTextField; label: string; hint: string; multiline?: boolean }[] = [
  { field: 'alt_text', label: 'Alt text', hint: 'What the picture shows, for search engines and people who cannot see it. Skip "image of".' },
  { field: 'title', label: 'Title', hint: 'A short name for the picture, shown in the library.' },
  { field: 'caption', label: 'Caption', hint: 'Text shown under the picture where it is used.', multiline: true },
  { field: 'description', label: 'Description', hint: 'Notes about the picture for the team.', multiline: true },
]
const TABS: { value: 'library' | SeoGalleryKind; label: string }[] = [
  { value: 'library', label: 'Image library' },
  { value: 'model', label: '3D model pictures' },
  { value: 'plugin', label: 'Plugin pictures' },
]

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function errorsOf(error: unknown): SeoImageErrors | undefined {
  return isAxiosError<SeoImageErrors>(error) ? error.response?.data : undefined
}

function TextFields({ idPrefix, value, errors, onChange }: {
  idPrefix: string
  value: SeoImageText
  errors?: Record<string, string>
  onChange: (next: SeoImageText) => void
}) {
  return (
    <>
      {TEXT_FIELDS.map(({ field, label, hint, multiline }) => {
        const id = `${idPrefix}-${field}`
        const length = value[field].length
        const over = length > IMAGE_TEXT_LIMITS[field]
        const warning = field === 'alt_text' ? altTextWarning(value[field]) : null
        return (
          <div key={field} className="seo-field">
            <label htmlFor={id} className="form-field__label">{label}</label>
            {multiline ? (
              <textarea id={id} className="ui-input seo-field__textarea" rows={3} value={value[field]}
                onChange={(event) => onChange({ ...value, [field]: event.target.value })} />
            ) : (
              <Input id={id} value={value[field]} hasError={Boolean(errors?.[field]) || over}
                onChange={(event) => onChange({ ...value, [field]: event.target.value })} />
            )}
            <p className={`seo-field__count${over ? ' seo-field__count--over' : ''}`}>{length} / {IMAGE_TEXT_LIMITS[field]}</p>
            {errors?.[field] ? <p className="form-field__error" role="alert">{errors[field]}</p> : null}
            {warning ? <p className="seo-field__hint seo-field__hint--warn">{warning}</p> : null}
            <p className="seo-field__hint">{hint}</p>
          </div>
        )
      })}
    </>
  )
}

function UploadForm({ onUploaded }: { onUploaded: (image: SeoLibraryImage) => void }) {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState<SeoImageText>(EMPTY_TEXT)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const upload = useMutation({
    mutationFn: () => uploadSeoImage(file as File, text),
    onSuccess: async (image) => {
      toast.success('Uploaded to the library.')
      setFile(null)
      setText(EMPTY_TEXT)
      setErrors({})
      if (fileRef.current) fileRef.current.value = ''
      await queryClient.invalidateQueries({ queryKey: ['seo', 'images'] })
      onUploaded(image)
    },
    onError: (error) => {
      const body = errorsOf(error)
      setErrors(body?.errors ?? { image: getApiErrorMessage(error, 'Could not upload the picture.') })
    },
  })
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!file) {
      setErrors({ image: 'Choose a picture to upload.' })
      return
    }
    upload.mutate()
  }
  return (
    <form className="seo-section seo-upload" onSubmit={onSubmit} noValidate aria-labelledby="seo-upload-title">
      <h2 id="seo-upload-title" className="seo-section__title">Upload a picture</h2>
      <div className="seo-field">
        <label htmlFor="seo-upload-file" className="form-field__label">Picture</label>
        <input ref={fileRef} id="seo-upload-file" type="file" accept="image/jpeg,image/png,image/webp"
          onChange={(event) => { setFile(event.target.files?.[0] ?? null); setErrors({}) }} />
        {errors.image ? <p className="form-field__error" role="alert">{errors.image}</p> : null}
        <p className="seo-field__hint">JPG, PNG or WebP, up to 5 MB. It is saved as WebP, which loads faster.</p>
      </div>
      <TextFields idPrefix="seo-upload" value={text} errors={errors} onChange={setText} />
      <div className="seo-editor__actions">
        <Button type="submit" isLoading={upload.isPending}>Upload</Button>
      </div>
    </form>
  )
}

function ImageEditor({ imageId, onClose }: { imageId: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const imageQuery = useQuery({ queryKey: ['seo', 'image', imageId], queryFn: () => getSeoImage(imageId) })
  const [draft, setDraft] = useState<SeoImageText | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const image = imageQuery.data
  const text: SeoImageText = draft ?? (image ? { alt_text: image.alt_text, title: image.title, caption: image.caption, description: image.description } : EMPTY_TEXT)

  const save = useMutation({
    mutationFn: () => updateSeoImage(imageId, text),
    onSuccess: async (saved) => {
      toast.success(saved.changed === false ? 'Nothing changed.' : 'Saved.')
      setDraft(null)
      setErrors({})
      await queryClient.invalidateQueries({ queryKey: ['seo', 'images'] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'image', imageId] })
      await queryClient.invalidateQueries({ queryKey: ['seo', 'image-history'] })
    },
    onError: (error) => setErrors(errorsOf(error)?.errors ?? { alt_text: getApiErrorMessage(error, 'Could not save.') }),
  })
  const remove = useMutation({
    mutationFn: () => deleteSeoImage(imageId),
    onSuccess: async () => {
      toast.success('Deleted from the library.')
      await queryClient.invalidateQueries({ queryKey: ['seo', 'images'] })
      onClose()
    },
    onError: (error) => {
      setConfirmDelete(false)
      toast.error(errorsOf(error)?.errors?.id ?? getApiErrorMessage(error, 'Could not delete the picture.'))
    },
  })
  const copy = async () => {
    if (!image) return
    try {
      await navigator.clipboard.writeText(image.file_url)
      toast.success('Address copied.')
    } catch {
      toast.error('Could not copy. Select the address and copy it instead.')
    }
  }

  if (imageQuery.isLoading) return <p className="seo-field__hint">Loading the picture…</p>
  if (imageQuery.isError || !image) return <ErrorState title="Could not load the picture" error={imageQuery.error} onRetry={() => void imageQuery.refetch()} />
  return (
    <section className="seo-section seo-image-editor" aria-labelledby="seo-image-editor-title">
      <header className="seo-image-editor__head">
        <h2 id="seo-image-editor-title" className="seo-section__title">{image.title || image.original_name || 'Picture'}</h2>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </header>
      <div className="seo-image-editor__body">
        <img className="seo-image-editor__preview" src={image.file_url} alt={image.alt_text} />
        <dl className="seo-image-editor__facts">
          <dt>Size</dt><dd>{image.width} × {image.height} pixels, {formatSize(image.size_bytes)}</dd>
          <dt>Uploaded</dt><dd>{formatWhen(image.created_at)}{image.uploaded_by_name ? ` by ${image.uploaded_by_name}` : ''}</dd>
          <dt>Used as share image on</dt><dd>{image.used_by?.length ? image.used_by.join(', ') : 'No pages yet'}</dd>
        </dl>
      </div>
      <div className="seo-field">
        <label htmlFor="seo-image-address" className="form-field__label">Address</label>
        <div className="seo-image-editor__address">
          <Input id="seo-image-address" value={image.file_url} readOnly onFocus={(event) => event.target.select()} />
          <Button variant="secondary" onClick={() => void copy()}>Copy address</Button>
        </div>
      </div>
      <TextFields idPrefix="seo-image" value={text} errors={errors} onChange={setDraft} />
      <div className="seo-editor__actions">
        <Button isLoading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {confirmDelete ? (
          <span className="seo-history__actions">
            <Button isLoading={remove.isPending} onClick={() => remove.mutate()}>Delete for good</Button>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <span className="seo-field__hint">The file is removed and cannot be brought back.</span>
          </span>
        ) : (
          <Button variant="secondary" onClick={() => setConfirmDelete(true)}>Delete</Button>
        )}
      </div>
      <h3 className="seo-section__subtitle">History</h3>
      <SeoImageHistory imageId={imageId} />
    </section>
  )
}

function LibraryTab() {
  const [params, setParams] = useSearchParams()
  const search = params.get('search') ?? ''
  const page = Math.max(1, Number(params.get('page')) || 1)
  const selected = params.get('image')
  const debounced = useDebouncedValue(search)
  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('page' in changes) && !('image' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }
  const imagesQuery = useQuery({
    queryKey: ['seo', 'images', { search: debounced, page }],
    queryFn: () => listSeoImages({ search: debounced || undefined, page, page_size: LIBRARY_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })
  const data = imagesQuery.data
  return (
    <>
      {selected ? <ImageEditor key={selected} imageId={selected} onClose={() => update({ image: '' })} /> : <UploadForm onUploaded={(image) => update({ image: image.id })} />}
      <div className="admin-filters seo-pages__filters">
        <div className="seo-pages__search">
          <Input type="search" aria-label="Search the library" placeholder="Search by title, alt text or file name..." value={search}
            onChange={(event) => update({ search: event.target.value })} />
        </div>
      </div>
      {imagesQuery.isLoading ? (
        <TableSkeleton label="Loading the library..." />
      ) : imagesQuery.isError ? (
        <ErrorState title="Could not load the library" error={imagesQuery.error} onRetry={() => void imagesQuery.refetch()} />
      ) : (
        <>
          {data?.results.length ? (
            <ul className="seo-library">
              {data.results.map((image) => (
                <li key={image.id}>
                  <button type="button" className={`seo-library__card${selected === image.id ? ' seo-library__card--selected' : ''}`}
                    onClick={() => update({ image: image.id })} aria-label={`Edit ${image.title || image.original_name || 'picture'}`}>
                    <img src={image.file_url} alt="" loading="lazy" />
                    <span className="seo-library__name">{image.title || image.original_name || 'Untitled'}</span>
                    <span className={image.alt_text ? 'seo-library__alt' : 'seo-library__alt seo-library__alt--missing'}>{image.alt_text || 'No alt text yet'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="home-page__subtitle">{debounced ? 'No pictures match.' : 'The library is empty. Upload the first picture above.'}</p>
          )}
          <footer className="seo-pages__footer">
            <span>{data?.count ?? 0} pictures</span>
            <Pagination page={page} totalPages={Math.ceil((data?.count ?? 0) / LIBRARY_PAGE_SIZE)}
              onPageChange={(next) => update({ page: next > 1 ? String(next) : '' })} ariaLabel="Library pages" />
          </footer>
        </>
      )}
    </>
  )
}

function GalleryTab({ kind }: { kind: SeoGalleryKind }) {
  const [params, setParams] = useSearchParams()
  const search = params.get('search') ?? ''
  const missing = params.get('filter') === 'missing'
  const page = Math.max(1, Number(params.get('page')) || 1)
  const debounced = useDebouncedValue(search)
  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }
  const listQuery = useQuery({
    queryKey: ['seo', 'galleries', { kind, search: debounced, missing, page }],
    queryFn: () => listSeoGalleries({ kind, search: debounced || undefined, filter: missing ? 'missing' : undefined, page, page_size: GALLERY_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })
  const data = listQuery.data
  const noun = kind === 'model' ? '3D models' : 'plugins'
  return (
    <>
      <p className="seo-field__hint">
        Write alt text for each picture on a {kind === 'model' ? 'model' : 'plugin'} page. A picture without it keeps its built-in text, such as “Oak Chair 3D model, image 2”.
      </p>
      <div className="admin-filters seo-pages__filters">
        <div className="seo-pages__search">
          <Input type="search" aria-label={`Search ${noun}`} placeholder={`Search ${noun}...`} value={search}
            onChange={(event) => update({ search: event.target.value })} />
        </div>
        <select className="ui-input" aria-label="Filter" value={missing ? 'missing' : ''} onChange={(event) => update({ filter: event.target.value })}>
          <option value="">All {noun}</option>
          <option value="missing">Pictures without alt text</option>
        </select>
      </div>
      {listQuery.isLoading ? (
        <TableSkeleton label={`Loading ${noun}...`} />
      ) : listQuery.isError ? (
        <ErrorState title={`Could not load the ${noun}`} error={listQuery.error} onRetry={() => void listQuery.refetch()} />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table seo-pages__table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Pictures</th>
                <th scope="col">Alt text</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.results.map((item) => (
                <tr key={item.slug}>
                  <td>{item.name}<span className="seo-pages__path">{item.path}</span></td>
                  <td>{item.picture_count}</td>
                  <td>
                    {item.missing_count === 0
                      ? <span className="seo-badge seo-badge--edited">All written</span>
                      : <span className="seo-badge">{item.missing_count} to write</span>}
                  </td>
                  <td><Link className="ui-button ui-button--secondary" to={seoGalleryPath(kind, item.slug)}>Write alt text</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.results.length === 0 ? <p className="home-page__subtitle">Nothing matches.</p> : null}
          <footer className="seo-pages__footer">
            <span>{data?.count ?? 0} {noun}</span>
            <Pagination page={page} totalPages={Math.ceil((data?.count ?? 0) / GALLERY_PAGE_SIZE)}
              onPageChange={(next) => update({ page: next > 1 ? String(next) : '' })} ariaLabel={`${noun} pages`} />
          </footer>
        </div>
      )}
    </>
  )
}

/** Images: the SEO team's picture library, and alt text for model and plugin pictures. */
export function SeoImagesPage() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab = raw === 'model' || raw === 'plugin' ? raw : 'library'
  return (
    <AdminPageShell
      titleId="seo-images-title"
      eyebrow="SEO console"
      title="Images"
      subtitle="Upload pictures with their alt text, title, caption and description, and write alt text for the pictures on model and plugin pages."
    >
      <nav className="seo-tabs" aria-label="Image sections">
        {TABS.map((item) => (
          <button key={item.value} type="button" className={`seo-tabs__tab${tab === item.value ? ' seo-tabs__tab--active' : ''}`}
            aria-current={tab === item.value ? 'page' : undefined}
            onClick={() => setParams(item.value === 'library' ? {} : { tab: item.value }, { replace: true })}>
            {item.label}
          </button>
        ))}
      </nav>
      {tab === 'library' ? <LibraryTab /> : <GalleryTab key={tab} kind={tab} />}
      <p className="seo-field__hint seo-images__note">Pictures for model and plugin pages still come from the upload and review steps. Here you write their alt text.</p>
    </AdminPageShell>
  )
}
