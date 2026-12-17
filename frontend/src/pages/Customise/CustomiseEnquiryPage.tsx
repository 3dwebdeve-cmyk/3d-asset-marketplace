import { useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'

import { submitContactForm } from '../../api/contactApi'
import { getPublicPlugin } from '../../api/pluginsApi'
import { getPublicProduct } from '../../api/productsApi'
import { CUSTOM_PROJECTS_HERO_IMAGE_SRC, SiteHeroImage } from '../../components/SiteHeroImage'
import { ErrorState } from '../../components/ui/ErrorState'
import { FormSkeleton } from '../../components/ui/Skeleton'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { getApiErrorMessage, isHttpNotFound } from '../../lib/apiError'
import { productGalleryImages } from '../../lib/productPage'
import {
  createEnquiryReference,
  saveEnquiryConfirmation,
  type ProjectEnquiryConfirmation,
} from '../../lib/projectEnquiryConfirmation'
import { useAuthStore } from '../../store/authStore'
import type { PublicPluginDetail } from '../../types/plugin'
import type { PublicProductDetail } from '../../types/product'
import { ProjectEnquirySuccess } from '../CustomProjects/ProjectEnquirySuccess'
import { REFERENCE_FILE_ACCEPT, REFERENCE_FILE_HINT, referenceFilesProblem } from '../CustomProjects/referenceFiles'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import './customise-enquiry.css'

export type CustomiseKind = 'model' | 'plugin'

const CHANGE_OPTIONS: Record<CustomiseKind, string[]> = {
  model: [
    'Colour / material', 'Size / dimensions', 'Shape', 'Add / remove parts',
    'Logo / branding', 'File format', 'Poly count', 'Other',
  ],
  plugin: ['New feature', 'Software / version support', 'UI change', 'Fix a problem', 'Other'],
}

const BUDGETS = ['Not sure yet', 'Under $500', '$500–$1,000', '$1,000–$5,000', '$5,000–$10,000', '$10,000+']

const EMPTY = { changes: '', details: '', budget: 'Not sure yet', neededBy: '', company: '' }
type Brief = typeof EMPTY

/** The custom-projects banner, with this page's own heading. */
function CustomiseBanner({ kind, sent }: { kind: CustomiseKind; sent: boolean }) {
  return (
    <div className="custom-studio customise-enquiry__banner">
      <section className="hero" aria-labelledby="customise-enquiry-title">
        <SiteHeroImage alt="Custom 3D projects banner" src={CUSTOM_PROJECTS_HERO_IMAGE_SRC} width={4224} height={992} />
        <div className="hero-content">
          <h1 id="customise-enquiry-title">{sent ? 'Request sent' : `Customise this ${kind}`}</h1>
          <p className="hero-description">
            {sent
              ? 'Thank you. Our team will review your request and reply by email.'
              : 'Tell us what you\u2019d like to change. Our team will reply by email.'}
          </p>
        </div>
      </section>
    </div>
  )
}

/** Tick-box chips; the answers are kept as one comma-separated string. */
function ChangeChips({ options, value, onChange }: { options: string[]; value: string; onChange: (value: string) => void }) {
  const selected = value ? value.split(', ') : []
  const toggle = (option: string) =>
    onChange((selected.includes(option) ? selected.filter((item) => item !== option) : [...selected, option]).join(', '))
  return (
    <fieldset className="customise-enquiry__chips">
      <legend>What would you like changed? <span>(select all that apply)</span></legend>
      <div>
        {options.map((option) => (
          <label key={option}>
            <input type="checkbox" checked={selected.includes(option)} onChange={() => toggle(option)} />
            <span>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3.2 3L13 4.5" /></svg>
              {option}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * "Customise this model / plugin": one item per enquiry, taken from the address. The enquiry is
 * emailed to the team only; the server looks the item up again from its type and slug.
 */
export function CustomiseEnquiryPage({ kind }: { kind: CustomiseKind }) {
  const { slug = '' } = useParams<{ slug: string }>()
  const trimmedSlug = slug.trim()
  const label = kind === 'model' ? 'Model' : 'Plugin'
  const itemPath = `/${kind === 'model' ? 'products' : 'plugins'}/${trimmedSlug}`

  // Same query as the item's own page, so coming from there shows it at once.
  const itemQuery = useQuery<PublicProductDetail | PublicPluginDetail>({
    queryKey: [kind === 'model' ? 'public-product-detail' : 'public-plugin-detail', trimmedSlug],
    queryFn: () => (kind === 'model' ? getPublicProduct(trimmedSlug) : getPublicPlugin(trimmedSlug)),
    enabled: Boolean(trimmedSlug),
  })
  const item = itemQuery.data
  const picture = item ? productGalleryImages(item.name, item.thumbnail, item.images)[0] : undefined
  const isNotFound = !trimmedSlug || isHttpNotFound(itemQuery.error)

  useDocumentSeo({
    title: item ? `Customise ${item.name} | AssetHive3D` : `Customise this ${kind} | AssetHive3D`,
    description: `Ask our team to customise this ${kind} for you.`,
    // One near-copy of this page exists for every item: keep them all out of search results.
    robots: 'noindex, nofollow',
  })

  const user = useAuthStore((state) => state.user)
  const [data, setData] = useState<Brief>(EMPTY)
  // Null until the visitor types: until then a signed-in visitor's own name and email show.
  const [typed, setTyped] = useState<{ name: string | null; email: string | null }>({ name: null, email: null })
  const name = typed.name ?? user?.full_name ?? ''
  const email = typed.email ?? user?.email ?? ''
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [confirmation, setConfirmation] = useState<ProjectEnquiryConfirmation | null>(null)
  const [reference] = useState(createEnquiryReference)
  const fileInput = useRef<HTMLInputElement>(null)

  const set = (key: keyof Brief, value: string) => setData((current) => ({ ...current, [key]: value }))

  function addFiles(incoming: FileList | null) {
    if (!incoming) return
    const next = [...files, ...Array.from(incoming)]
    const problem = referenceFilesProblem(next)
    if (problem) {
      setError(problem)
      return
    }
    setFiles(next)
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!item) return
    setError('')
    if (!data.details.trim()) {
      setError(`Please describe what you would like changed.`)
      return
    }
    if (name.trim().length < 2) {
      setError('Enter your full name (at least two characters).')
      return
    }
    const message = [
      `Reference: ${reference}`,
      `Service: ${label} customisation`,
      `Changes wanted: ${data.changes || 'Not specified'}`,
      `Change details: ${data.details.trim()}`,
      `Budget: ${data.budget}`,
      `Needed by: ${data.neededBy || 'Not specified'}`,
      `Company: ${data.company.trim() || 'Not specified'}`,
      `Attached reference files: ${files.map((file) => file.name).join(', ') || 'None'}`,
    ].join('\n')
    setPending(true)
    try {
      await submitContactForm({
        name: name.trim(),
        email: email.trim(),
        // The server replaces this with the item's real name.
        subject: `Customise ${kind}: ${item.name}`.slice(0, 200),
        message,
        attachments: files,
        customise_type: kind,
        customise_slug: item.slug,
      })
      setConfirmation(saveEnquiryConfirmation({
        reference,
        service: `${label} customisation`,
        project: item.name,
        name: name.trim(),
        email: email.trim(),
        message,
      }))
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not send your enquiry. Please try again.'))
    } finally {
      setPending(false)
    }
  }

  if (isNotFound) {
    return <NotFoundPage />
  }

  let content: ReactNode
  if (itemQuery.isError) {
    content = (
      <ErrorState
        title={`Could not load this ${kind}`}
        error={itemQuery.error}
        onRetry={() => void itemQuery.refetch()}
      />
    )
  } else if (!item) {
    content = <FormSkeleton label={`Loading this ${kind}...`} fields={4} media />
  } else if (confirmation) {
    content = (
      <ProjectEnquirySuccess
        confirmation={confirmation}
        title="Customisation request sent!"
        intro={<>
          Thanks{confirmation.name.trim() ? ` ${confirmation.name.trim().split(/\s+/)[0]}` : ''}, we&rsquo;ve received your
          request to customise <strong>{item.name}</strong>. Our team will review it and reply
          to <strong>{confirmation.email}</strong>.
        </>}
        item={{ name: item.name, kind, image: picture?.src, to: itemPath }}
      />
    )
  } else {
    content = (
      <div className="customise-enquiry__layout">
        <aside
          className={`customise-enquiry__item${picture ? ' customise-enquiry__item--with-image' : ''}`}
          aria-label={`${label} to customise`}
        >
          {picture ? (
            <img className="customise-enquiry__image" src={picture.src} alt={item.name} />
          ) : null}
          <h2 className="customise-enquiry__name">{item.name}</h2>
          <Link to={itemPath} className="customise-enquiry__view">View {kind}</Link>
        </aside>

        <form className="customise-enquiry__form" aria-label={`Customise this ${kind}`} onSubmit={submit}>
          <section className="customise-enquiry__section">
            <h2>What would you like to change?</h2>
            <ChangeChips options={CHANGE_OPTIONS[kind]} value={data.changes} onChange={(value) => set('changes', value)} />
            <label className="customise-enquiry__field">
              <span className="customise-enquiry__label">Describe the changes <b>*</b></span>
              <textarea
                required
                maxLength={3000}
                value={data.details}
                onChange={(event) => set('details', event.target.value)}
                placeholder={kind === 'model'
                  ? 'e.g. Make it 20% taller, change the wood to walnut and add our logo on the back.'
                  : 'e.g. Add a batch export option and support for Blender 4.2.'}
              />
            </label>
          </section>

          <section className="customise-enquiry__section">
            <h2>Reference files</h2>
            <div
              className="customise-enquiry__drop"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                addFiles(event.dataTransfer.files)
              }}
            >
              <svg className="customise-enquiry__drop-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 16V4m0 0-5 5m5-5 5 5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
              <div className="customise-enquiry__drop-text">
                <strong>Choose files or drag and drop here</strong>
                <small>{REFERENCE_FILE_HINT}</small>
                <button type="button" onClick={() => fileInput.current?.click()}>Browse files</button>
              </div>
              <input
                ref={fileInput}
                type="file"
                multiple
                accept={REFERENCE_FILE_ACCEPT}
                hidden
                aria-label="Reference files"
                onChange={(event) => {
                  addFiles(event.target.files)
                  event.target.value = ''
                }}
              />
            </div>
            {files.length > 0 ? (
              <ul className="customise-enquiry__files">
                {files.map((file, index) => (
                  <li key={`${file.name}-${index}`}>
                    <span>{file.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                      aria-label={`Remove ${file.name}`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="customise-enquiry__section">
            <h2>Budget and timing</h2>
            <div className="customise-enquiry__grid">
              <label className="customise-enquiry__field">
                <span className="customise-enquiry__label">Budget</span>
                <select value={data.budget} onChange={(event) => set('budget', event.target.value)}>
                  {BUDGETS.map((budget) => <option key={budget}>{budget}</option>)}
                </select>
              </label>
              <label className="customise-enquiry__field">
                <span className="customise-enquiry__label">Needed by <i>(optional)</i></span>
                <input type="date" value={data.neededBy} onChange={(event) => set('neededBy', event.target.value)} />
              </label>
            </div>
          </section>

          <section className="customise-enquiry__section">
            <h2>Contact details</h2>
            <div className="customise-enquiry__grid">
              <label className="customise-enquiry__field">
                <span className="customise-enquiry__label">Full name <b>*</b></span>
                <input required maxLength={120} autoComplete="name" value={name} onChange={(event) => setTyped((current) => ({ ...current, name: event.target.value }))} />
              </label>
              <label className="customise-enquiry__field">
                <span className="customise-enquiry__label">Email <b>*</b></span>
                <input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setTyped((current) => ({ ...current, email: event.target.value }))} />
              </label>
              <label className="customise-enquiry__field">
                <span className="customise-enquiry__label">Company <i>(optional)</i></span>
                <input maxLength={160} autoComplete="organization" value={data.company} onChange={(event) => set('company', event.target.value)} />
              </label>
            </div>
          </section>

          {error ? <p className="customise-enquiry__error" role="alert">{error}</p> : null}
          <div className="customise-enquiry__actions">
            <button className="customise-enquiry__submit" type="submit" disabled={pending}>
              {pending ? 'Sending…' : 'Send enquiry'}
              {pending ? null : (
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11m-4-4.5L15.5 10 11 14.5" /></svg>
              )}
            </button>
          </div>
        </form>
      </div>
    )
  }

  return (
    <main className="customise-enquiry" aria-busy={!item && !itemQuery.isError ? true : undefined}>
      <CustomiseBanner kind={kind} sent={Boolean(confirmation)} />
      <div className="customise-enquiry__content">{content}</div>
    </main>
  )
}
