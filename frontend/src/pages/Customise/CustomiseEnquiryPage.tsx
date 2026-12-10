import { useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'

import { submitContactForm } from '../../api/contactApi'
import { getPublicPlugin } from '../../api/pluginsApi'
import { getPublicProduct } from '../../api/productsApi'
import { ErrorState } from '../../components/ui/ErrorState'
import { Button } from '../../components/ui/Button'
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
import { MultiChoices } from '../CustomProjects/LifestyleEnquiryForm'
import { ProjectEnquirySuccess } from '../CustomProjects/ProjectEnquirySuccess'
import {
  REFERENCE_FILE_ACCEPT,
  REFERENCE_FILE_HINT,
  REFERENCE_FILE_NOTE,
  referenceFilesProblem,
} from '../CustomProjects/referenceFiles'
import { NotFoundPage } from '../NotFound/NotFoundPage'
import '../CustomProjects/lifestyle-enquiry.css'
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

  if (itemQuery.isError) {
    return (
      <main className="customise-enquiry">
        <ErrorState
          title={`Could not load this ${kind}`}
          description={getApiErrorMessage(itemQuery.error, 'Check your connection and try again.')}
          action={<Button variant="secondary" onClick={() => itemQuery.refetch()}>Try again</Button>}
        />
      </main>
    )
  }

  if (!item) {
    return (
      <main className="customise-enquiry" aria-busy="true">
        <p className="customise-enquiry__loading" role="status">Loading…</p>
      </main>
    )
  }

  if (confirmation) {
    return (
      <main className="customise-enquiry">
        <ProjectEnquirySuccess confirmation={confirmation} />
      </main>
    )
  }

  return (
    <main className="customise-enquiry">
      <Link to={itemPath} className="customise-enquiry__back">← Back to {item.name}</Link>
      <div className="customise-enquiry__layout">
        <aside
          className={`customise-enquiry__item${picture ? ' customise-enquiry__item--with-image' : ''}`}
          aria-label={`${label} to customise`}
        >
          <p className="customise-enquiry__eyebrow">{label} to customise</p>
          {picture ? (
            <img className="customise-enquiry__image" src={picture.src} alt={item.name} />
          ) : null}
          <h1 className="customise-enquiry__name">{item.name}</h1>
          <Link to={itemPath} className="customise-enquiry__view">View {kind}</Link>
        </aside>

        <section className="lifestyle-form customise-enquiry__form" aria-label={`Customise this ${kind}`}>
          <form onSubmit={submit}>
            <header>
              <div>
                <h2>Customise this {kind}</h2>
                <p>Tell us what to change. Our team will reply by email.</p>
              </div>
            </header>

            <section className="lifestyle-form__section">
              <h3>01 — WHAT TO CHANGE</h3>
              <MultiChoices
                title="What would you like changed?"
                hint="(select all that apply)"
                options={CHANGE_OPTIONS[kind]}
                value={data.changes}
                onChange={(value) => set('changes', value)}
              />
              <label className="customise-enquiry__details">
                Describe the changes <b>*</b>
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

            <section className="lifestyle-form__section">
              <h3>02 — FILES</h3>
              <div
                className="lifestyle-form__drop"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault()
                  addFiles(event.dataTransfer.files)
                }}
              >
                <strong>Choose file or Drag and drop reference here</strong>
                <small>{REFERENCE_FILE_HINT}</small>
                <button type="button" onClick={() => fileInput.current?.click()}>Browse files</button>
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
              <small>{REFERENCE_FILE_NOTE}</small>
              {files.length > 0 ? (
                <ul className="lifestyle-form__files">
                  {files.map((file, index) => (
                    <li key={`${file.name}-${index}`}>
                      {file.name}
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

            <section className="lifestyle-form__section">
              <h3>03 — BUDGET AND TIMING</h3>
              <div className="lifestyle-form__grid">
                <label>
                  Budget
                  <select value={data.budget} onChange={(event) => set('budget', event.target.value)}>
                    {BUDGETS.map((budget) => <option key={budget}>{budget}</option>)}
                  </select>
                </label>
                <label>
                  Needed by <span>(optional)</span>
                  <input type="date" value={data.neededBy} onChange={(event) => set('neededBy', event.target.value)} />
                </label>
              </div>
            </section>

            <section className="lifestyle-form__section">
              <h3>04 — YOUR DETAILS</h3>
              <div className="lifestyle-form__grid">
                <label>
                  Full name <b>*</b>
                  <input required maxLength={120} autoComplete="name" value={name} onChange={(event) => setTyped((current) => ({ ...current, name: event.target.value }))} />
                </label>
                <label>
                  Email <b>*</b>
                  <input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setTyped((current) => ({ ...current, email: event.target.value }))} />
                </label>
                <label>
                  Company <span>(optional)</span>
                  <input maxLength={160} autoComplete="organization" value={data.company} onChange={(event) => set('company', event.target.value)} />
                </label>
              </div>
            </section>

            {error ? <p className="lifestyle-form__error" role="alert">{error}</p> : null}
            <footer>
              <span />
              <div>
                <button className="lifestyle-form__submit" type="submit" disabled={pending}>
                  {pending ? 'Sending…' : 'Send enquiry →'}
                </button>
              </div>
            </footer>
          </form>
        </section>
      </div>
    </main>
  )
}
