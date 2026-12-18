import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import {
  createSeoBlogCategory,
  createSeoBlogPost,
  deleteSeoBlogPost,
  getSeoBlogPost,
  getSeoBlogPostHistory,
  listSeoBlogAuthors,
  listSeoBlogCategories,
  listSeoBlogTags,
  restoreSeoBlogPost,
  saveSeoBlogPost,
} from '../../api/seoApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Input } from '../../components/ui/Input'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { SEO_BLOG, seoBlogEditPath, seoBlogPreviewPath, seoPageEditPath } from '../../config/adminPaths'
import { getApiErrorMessage } from '../../lib/apiError'
import { blogWordCount } from '../../lib/blogBody'
import { buildPageTitle } from '../../lib/seo'
import { formatIst, istInputToIso, isoToIstInput } from '../../lib/saleTime'
import { toast } from '../../lib/toast'
import type { SeoBlogErrors, SeoBlogPost, SeoBlogPostPayload, SeoBlogPostValues, SeoBlogState } from '../../types/seo'
import { DeleteWithRedirect, Field } from './SeoBlogParts'
import { SeoBlogTextEditor } from './SeoBlogTextEditor'
import { SeoLibraryPicker } from './SeoLibraryPicker'
import { GooglePreview } from './SeoPreviews'
import '../../styles/seo-console.css'

const EMPTY: SeoBlogPostValues = {
  title: '',
  slug: '',
  excerpt: '',
  body: '',
  cover_url: '',
  cover_alt: '',
  cover_caption: '',
  cover_caption_path: '',
  next_links: [],
  author_id: null,
  category_ids: [],
  primary_category_id: null,
  tag_names: [],
  seo_title: '',
  meta_description: '',
  status: 'draft',
  publish_at: null,
}
const MOST_USED = 12
const NEXT_LINKS_MAX = 4
const STATE_TEXT: Record<SeoBlogState, string> = {
  draft: 'Draft: only the SEO team can see it.',
  scheduled: 'Scheduled',
  live: 'Live',
}

type Action = 'draft' | 'publish' | 'schedule' | 'update'

function slugFrom(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120).replace(/-$/, '')
}

function errorBody(error: unknown): SeoBlogErrors | undefined {
  return isAxiosError<SeoBlogErrors>(error) ? error.response?.data : undefined
}

function sameValues(a: SeoBlogPostValues, b: SeoBlogPostValues): boolean {
  return JSON.stringify({ ...a, status: '', publish_at: '' }) === JSON.stringify({ ...b, status: '', publish_at: '' })
}

function Counter({ length, goal }: { length: number; goal: number }) {
  return <span className={`seo-counter${length > goal ? ' seo-counter--over' : ''}`}>{length} / {goal}</span>
}

function TagsField({ value, mostUsed, error, onChange }: { value: string[]; mostUsed: string[]; error?: string; onChange: (value: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const has = (name: string) => value.some((item) => item.toLowerCase() === name.toLowerCase())
  const add = (raw: string) => {
    const next = [...value]
    for (const name of raw.split(',').map((item) => item.trim()).filter(Boolean)) {
      if (!next.some((item) => item.toLowerCase() === name.toLowerCase())) next.push(name)
    }
    onChange(next)
    setDraft('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      add(draft)
    } else if (event.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1))
    }
  }
  const suggestions = mostUsed.filter((name) => !has(name))
  return (
    <div className="seo-field">
      <label htmlFor="seo-blog-tags" className="form-field__label">Tags</label>
      <div className={`seo-chips${error ? ' seo-chips--error' : ''}`}>
        {value.map((name) => (
          <span key={name} className="seo-chip">
            {name}
            <button type="button" aria-label={`Remove ${name}`} onClick={() => onChange(value.filter((item) => item !== name))}>×</button>
          </span>
        ))}
        <input id="seo-blog-tags" className="seo-chips__input" value={draft} placeholder={value.length ? '' : 'Type a tag and press Enter'}
          onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} onBlur={() => draft.trim() && add(draft)} />
      </div>
      {suggestions.length ? (
        <p className="seo-blog__suggestions">
          <span className="seo-field__hint">Most used:</span>
          {suggestions.map((name) => (
            <button key={name} type="button" className="seo-blog__suggestion" onClick={() => add(name)}>+ {name}</button>
          ))}
        </p>
      ) : null}
      {error ? <p className="form-field__error" role="alert">{error}</p> : null}
    </div>
  )
}

function PostHistory({ postId, onRestored }: { postId: string; onRestored: (post: SeoBlogPost) => void }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState<string | null>(null)
  const historyQuery = useQuery({ queryKey: ['seo', 'blog', 'history', postId], queryFn: () => getSeoBlogPostHistory(postId) })
  const restore = useMutation({
    mutationFn: (versionId: string) => restoreSeoBlogPost(versionId),
    onSuccess: async (post) => {
      setConfirming(null)
      toast.success(post.changed === false ? 'Nothing changed.' : 'Restored.')
      onRestored(post)
      await queryClient.invalidateQueries({ queryKey: ['seo', 'blog'] })
    },
    onError: (error) => {
      const body = errorBody(error)
      toast.error((body?.errors && Object.values(body.errors)[0]) || getApiErrorMessage(error, 'Could not restore that version.'))
    },
  })
  if (historyQuery.isLoading) return <p className="seo-field__hint">Loading history…</p>
  if (historyQuery.isError) return <ErrorState title="Could not load the history" error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
  const versions = historyQuery.data ?? []
  if (!versions.length) return <p className="seo-field__hint">Every save will be listed here, and any of them can be put back.</p>
  return (
    <ol className="seo-history">
      {versions.map((version, index) => (
        <li key={version.id} className="seo-history__item">
          <div>
            <strong>{version.action === 'restore' ? 'Restored' : 'Saved'}{index === 0 ? ' (current)' : ''}</strong>
            <span className="seo-history__who">{formatIst(version.created_at)}{version.saved_by_name ? ` by ${version.saved_by_name}` : ''}</span>
            <span className="seo-history__what">{version.values.title}</span>
          </div>
          {index === 0 ? null : confirming === version.id ? (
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
  )
}

function PostEditor({ post }: { post: SeoBlogPost | null }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const saved = post?.values ?? EMPTY
  const [form, setForm] = useState<SeoBlogPostValues>(saved)
  const [slugTouched, setSlugTouched] = useState(Boolean(post))
  const [schedule, setSchedule] = useState(saved.publish_at && post?.state === 'scheduled' ? isoToIstInput(saved.publish_at) : '')
  const [redirectOld, setRedirectOld] = useState(true)
  const [errors, setErrors] = useState<SeoBlogErrors['errors']>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [newCategory, setNewCategory] = useState('')
  const [deleting, setDeleting] = useState(false)

  const categoriesQuery = useQuery({ queryKey: ['seo', 'blog', 'categories'], queryFn: listSeoBlogCategories })
  const authorsQuery = useQuery({ queryKey: ['seo', 'blog', 'authors'], queryFn: listSeoBlogAuthors })
  const tagsQuery = useQuery({ queryKey: ['seo', 'blog', 'tags'], queryFn: listSeoBlogTags })

  // A new post starts with the only author, when there is just one.
  const authors = authorsQuery.data
  const authorId = form.author_id ?? (!post && authors?.length === 1 ? authors[0].id : null)

  const set = <K extends keyof SeoBlogPostValues>(key: K, value: SeoBlogPostValues[K]) => setForm((current) => ({ ...current, [key]: value }))
  const state: SeoBlogState = post?.state ?? 'draft'
  const slugChanged = Boolean(post && state === 'live' && form.slug !== saved.slug)
  const dirty = !post || !sameValues(form, saved)

  const save = useMutation({
    mutationFn: (action: Action) => {
      const payload: SeoBlogPostPayload = { ...form, author_id: authorId, redirect_old: redirectOld }
      if (action === 'draft') {
        payload.status = 'draft'
        payload.publish_at = null
      } else if (action === 'publish') {
        payload.status = 'published'
        payload.publish_at = null
      } else if (action === 'schedule') {
        payload.status = 'published'
        payload.publish_at = istInputToIso(schedule)
      } else {
        payload.status = saved.status
        payload.publish_at = saved.publish_at
      }
      return post ? saveSeoBlogPost(post.id, payload) : createSeoBlogPost(payload)
    },
    onSuccess: async (result, action) => {
      setErrors({})
      setFormError(null)
      const moved = result.redirected_from ? ` ${result.redirected_from} now redirects to ${result.path}.` : ''
      const message = result.changed === false ? 'Nothing changed.'
        : result.state === 'live' ? (action === 'publish' ? 'Published. It is on the blog within a few seconds.' : 'Saved. The live post shows it within a few seconds.')
          : result.state === 'scheduled' ? `Scheduled for ${formatIst(result.publish_at ?? '')}.`
            : 'Draft saved.'
      toast.success(message + moved)
      await queryClient.invalidateQueries({ queryKey: ['seo', 'blog'] })
      if (!post) navigate(seoBlogEditPath(result.id), { replace: true })
      else queryClient.setQueryData(['seo', 'blog', 'post', post.id], result)
    },
    onError: (error) => {
      const body = errorBody(error)
      setErrors(body?.errors ?? {})
      setFormError(body?.errors && Object.keys(body.errors).length
        ? 'Some fields need a look before this can be saved.'
        : getApiErrorMessage(error, 'Could not save the post.'))
    },
  })

  const addCategory = useMutation({
    mutationFn: () => createSeoBlogCategory({ name: newCategory }),
    onSuccess: async (category) => {
      setNewCategory('')
      setForm((current) => ({
        ...current,
        category_ids: [...current.category_ids, category.id],
        primary_category_id: current.primary_category_id ?? category.id,
      }))
      await queryClient.invalidateQueries({ queryKey: ['seo', 'blog', 'categories'] })
    },
    onError: (error) => {
      const body = errorBody(error)
      toast.error((body?.errors && Object.values(body.errors)[0]) || getApiErrorMessage(error, 'Could not add the category.'))
    },
  })

  const remove = useMutation({
    mutationFn: (redirectTo: string) => deleteSeoBlogPost(post?.id ?? '', redirectTo || undefined),
    onSuccess: async () => {
      toast.success('Post deleted. You can bring it back from the post list.')
      await queryClient.invalidateQueries({ queryKey: ['seo', 'blog'] })
      navigate(SEO_BLOG)
    },
    onError: (error) => toast.error(getApiErrorMessage(error, 'Could not delete the post.')),
  })

  const toggleCategory = (id: string, on: boolean) => setForm((current) => {
    const ids = on ? [...current.category_ids, id] : current.category_ids.filter((item) => item !== id)
    const primary = ids.includes(current.primary_category_id ?? '') ? current.primary_category_id : ids[0] ?? null
    return { ...current, category_ids: ids, primary_category_id: primary }
  })

  const origin = post?.site_origin ?? window.location.origin
  const path = `/blog/${form.slug || slugFrom(form.title) || 'your-post'}`
  const scheduleIso = istInputToIso(schedule)
  const onSchedule = () => {
    if (!scheduleIso || new Date(scheduleIso).getTime() <= Date.now()) {
      setErrors({ ...errors, publish_at: 'Pick a time in the future, or use Publish now.' })
      return
    }
    save.mutate('schedule')
  }
  const words = blogWordCount(form.body)
  const mostUsed = (tagsQuery.data ?? []).slice(0, MOST_USED).map((tag) => tag.name)

  return (
    <div className="seo-editor">
      <div className="seo-editor__main">
        {formError ? <Alert variant="error" message={formError} /> : null}

        <section className="seo-section" aria-labelledby="seo-blog-post-heading">
          <h2 id="seo-blog-post-heading" className="seo-section__title">Post</h2>
          <Field id="seo-blog-title" label="Title" value={form.title} error={errors?.title}
            hint="The heading readers see at the top of the post."
            onChange={(title) => setForm((current) => ({ ...current, title, slug: slugTouched ? current.slug : slugFrom(title) }))} />
          <Field id="seo-blog-slug" label="Web address" prefix="/blog/" value={form.slug} error={errors?.slug}
            hint="Filled from the title. Lower-case letters, numbers and hyphens."
            onChange={(slug) => { setSlugTouched(true); set('slug', slug) }} />
          {slugChanged ? (
            <label className="seo-switch">
              <input type="checkbox" checked={redirectOld} onChange={(event) => setRedirectOld(event.target.checked)} />
              <span>Send the old address /blog/{saved.slug} to the new one (301). Links and search results that use it keep working.</span>
            </label>
          ) : null}
          <div className="seo-field">
            <div className="seo-field__head">
              <label htmlFor="seo-blog-excerpt" className="form-field__label">Short summary</label>
              <Counter length={form.excerpt.length} goal={160} />
            </div>
            <textarea id="seo-blog-excerpt" className={`ui-input seo-field__textarea${errors?.excerpt ? ' ui-input--error' : ''}`} rows={3}
              value={form.excerpt} onChange={(event) => set('excerpt', event.target.value)} aria-describedby="seo-blog-excerpt-hint" />
            <p id="seo-blog-excerpt-hint" className="seo-field__hint">Shown on the blog's lists, and as the Google description unless you write one below.</p>
            {errors?.excerpt ? <p className="form-field__error" role="alert">{errors.excerpt}</p> : null}
          </div>
        </section>

        <section className="seo-section" aria-labelledby="seo-blog-text-heading">
          <h2 id="seo-blog-text-heading" className="seo-section__title">Text <span className="seo-field__hint">· {words} words, about {Math.max(1, Math.round(words / 200))} min read</span></h2>
          <SeoBlogTextEditor value={form.body} error={errors?.body} onChange={(body) => set('body', body)} />
        </section>

        <section className="seo-section" aria-labelledby="seo-blog-cover-heading">
          <h2 id="seo-blog-cover-heading" className="seo-section__title">Cover picture</h2>
          {form.cover_url ? <img className="seo-blog__cover" src={form.cover_url} alt="" /> : null}
          <SeoLibraryPicker onPick={(image) => setForm((current) => ({ ...current, cover_url: image.file_url, cover_alt: current.cover_alt || image.alt_text }))} />
          <Field id="seo-blog-cover" label="Picture address" value={form.cover_url} error={errors?.cover_url}
            hint="Choose one from the image library, or paste a full https:// address. 1600 × 900 pixels works best." onChange={(value) => set('cover_url', value)} />
          <Field id="seo-blog-cover-alt" label="Alt text" value={form.cover_alt} error={errors?.cover_alt}
            hint="What the picture shows, for people who cannot see it." onChange={(value) => set('cover_alt', value)} />
          <div className="seo-blog__grid">
            <Field id="seo-blog-caption" label="Caption (optional)" value={form.cover_caption} error={errors?.cover_caption}
              placeholder="Modern Chandelier Light 3D model" onChange={(value) => set('cover_caption', value)} />
            <Field id="seo-blog-caption-path" label="Caption links to" value={form.cover_caption_path} error={errors?.cover_caption_path}
              placeholder="/products/modern-chandelier-light" onChange={(value) => set('cover_caption_path', value)} />
          </div>
        </section>

        <section className="seo-section" aria-labelledby="seo-blog-filing-heading">
          <h2 id="seo-blog-filing-heading" className="seo-section__title">Author, categories and tags</h2>
          <div className="seo-field">
            <label htmlFor="seo-blog-author" className="form-field__label">Author</label>
            <select id="seo-blog-author" className="ui-input" value={authorId ?? ''} onChange={(event) => set('author_id', event.target.value || null)}>
              <option value="">Choose an author…</option>
              {authors?.map((author) => <option key={author.id} value={author.id}>{author.name}</option>)}
            </select>
            <p className="seo-field__hint">Add authors in Blog → Authors.</p>
            {errors?.author_id ? <p className="form-field__error" role="alert">{errors.author_id}</p> : null}
          </div>
          <fieldset className="seo-field seo-blog__categories">
            <legend className="form-field__label">Categories</legend>
            {categoriesQuery.data?.map((category) => {
              const ticked = form.category_ids.includes(category.id)
              return (
                <div key={category.id} className="seo-blog__category">
                  <label>
                    <input type="checkbox" checked={ticked} onChange={(event) => toggleCategory(category.id, event.target.checked)} /> {category.name}
                  </label>
                  {ticked ? (
                    <label className="seo-blog__primary">
                      <input type="radio" name="seo-blog-primary" checked={form.primary_category_id === category.id}
                        onChange={() => set('primary_category_id', category.id)} /> Main category
                    </label>
                  ) : null}
                </div>
              )
            })}
            <div className="seo-blog__add">
              <Input aria-label="New category name" placeholder="New category" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} />
              <Button variant="secondary" disabled={!newCategory.trim()} isLoading={addCategory.isPending} onClick={() => addCategory.mutate()}>Add category</Button>
            </div>
            {errors?.category_ids ? <p className="form-field__error" role="alert">{errors.category_ids}</p> : null}
            {errors?.primary_category_id ? <p className="form-field__error" role="alert">{errors.primary_category_id}</p> : null}
          </fieldset>
          <TagsField value={form.tag_names} mostUsed={mostUsed} error={errors?.tag_names} onChange={(value) => set('tag_names', value)} />
        </section>

        <section className="seo-section" aria-labelledby="seo-blog-links-heading">
          <h2 id="seo-blog-links-heading" className="seo-section__title">Buttons at the end</h2>
          <p className="seo-field__hint">Up to {NEXT_LINKS_MAX} buttons after the text, such as “Browse 3D models” → /3d-models. The first stands out.</p>
          {form.next_links.map((link, index) => (
            <div key={index} className="seo-blog__link-row">
              <Input aria-label={`Button ${index + 1} label`} placeholder="Browse 3D models" value={link.label}
                onChange={(event) => set('next_links', form.next_links.map((item, at) => (at === index ? { ...item, label: event.target.value } : item)))} />
              <Input aria-label={`Button ${index + 1} address`} placeholder="/3d-models" value={link.path}
                onChange={(event) => set('next_links', form.next_links.map((item, at) => (at === index ? { ...item, path: event.target.value } : item)))} />
              <Button variant="secondary" onClick={() => set('next_links', form.next_links.filter((_, at) => at !== index))}>Remove</Button>
            </div>
          ))}
          {form.next_links.length < NEXT_LINKS_MAX ? (
            <Button variant="secondary" onClick={() => set('next_links', [...form.next_links, { label: '', path: '' }])}>Add a button</Button>
          ) : null}
          {errors?.next_links ? <p className="form-field__error" role="alert">{errors.next_links}</p> : null}
        </section>

        <section className="seo-section" aria-labelledby="seo-blog-google-heading">
          <h2 id="seo-blog-google-heading" className="seo-section__title">Google</h2>
          <div className="seo-field">
            <div className="seo-field__head">
              <label htmlFor="seo-blog-seo-title" className="form-field__label">SEO title</label>
              <Counter length={buildPageTitle(form.seo_title || form.title).length} goal={60} />
            </div>
            <Input id="seo-blog-seo-title" value={form.seo_title} placeholder={form.title} hasError={Boolean(errors?.seo_title)}
              onChange={(event) => set('seo_title', event.target.value)} />
            <p className="seo-field__hint">The blue link in Google; “| AssetHive3D” is added. Empty: the title.</p>
            {errors?.seo_title ? <p className="form-field__error" role="alert">{errors.seo_title}</p> : null}
          </div>
          <div className="seo-field">
            <div className="seo-field__head">
              <label htmlFor="seo-blog-meta" className="form-field__label">Meta description</label>
              <Counter length={(form.meta_description || form.excerpt).length} goal={155} />
            </div>
            <textarea id="seo-blog-meta" className="ui-input seo-field__textarea" rows={3} value={form.meta_description}
              placeholder={form.excerpt} onChange={(event) => set('meta_description', event.target.value)} />
            <p className="seo-field__hint">The text under the link in Google. Empty: the short summary.</p>
            {errors?.meta_description ? <p className="form-field__error" role="alert">{errors.meta_description}</p> : null}
          </div>
          {state === 'live' ? (
            <p className="seo-field__hint">
              Share picture, keywords, noindex and canonical: <Link to={seoPageEditPath(post?.path ?? path)}>set them in Pages</Link>.
              The cover picture is the share picture until you choose another there.
            </p>
          ) : (
            <p className="seo-field__hint">Once the post is live, its share picture, noindex and canonical can be set in Pages. The cover picture is used for sharing.</p>
          )}
        </section>
      </div>

      <aside className="seo-editor__side">
        <section className="seo-section" aria-labelledby="seo-blog-publish-heading">
          <h2 id="seo-blog-publish-heading" className="seo-section__title">Publish</h2>
          <p className={`seo-badge${state === 'live' ? ' seo-badge--edited' : state === 'scheduled' ? ' seo-badge--canonical' : ''}`}>{STATE_TEXT[state]}</p>
          {state === 'scheduled' && post?.publish_at ? <p className="seo-field__hint">Goes live {formatIst(post.publish_at)}.</p> : null}
          {state === 'live' && post?.publish_at ? (
            <p className="seo-field__hint">Live since {formatIst(post.publish_at)}. <a href={`${origin}${post.path}`} target="_blank" rel="noreferrer">Open the post</a></p>
          ) : null}
          {dirty && post ? <p className="seo-editor__dirty">Unsaved changes</p> : null}

          {state === 'live' ? (
            <div className="seo-blog__publish">
              <Button isLoading={save.isPending && save.variables === 'update'} disabled={!dirty} onClick={() => save.mutate('update')}>Update the live post</Button>
              <Button variant="secondary" isLoading={save.isPending && save.variables === 'draft'} onClick={() => save.mutate('draft')}>Unpublish (back to draft)</Button>
            </div>
          ) : (
            <div className="seo-blog__publish">
              <Button variant="secondary" isLoading={save.isPending && save.variables === 'draft'} onClick={() => save.mutate('draft')}>
                {state === 'scheduled' ? 'Back to draft' : 'Save draft'}
              </Button>
              <Button isLoading={save.isPending && save.variables === 'publish'} onClick={() => save.mutate('publish')}>Publish now</Button>
              <div className="seo-field">
                <label htmlFor="seo-blog-schedule" className="form-field__label">Or go live on (India time, IST)</label>
                <Input id="seo-blog-schedule" type="datetime-local" value={schedule} onChange={(event) => setSchedule(event.target.value)} />
                {errors?.publish_at ? <p className="form-field__error" role="alert">{errors.publish_at}</p> : null}
              </div>
              <Button variant="secondary" disabled={!scheduleIso} isLoading={save.isPending && save.variables === 'schedule'} onClick={onSchedule}>
                {state === 'scheduled' ? 'Change the time' : 'Schedule'}
              </Button>
            </div>
          )}
          {post ? (
            <p className="seo-field__hint">
              <a href={seoBlogPreviewPath(post.id)} target="_blank" rel="noreferrer">Preview the whole post</a> as readers will see it (the last saved version; only signed-in SEO and admin users can open it).
            </p>
          ) : <p className="seo-field__hint">Save a draft to preview the whole post.</p>}
        </section>

        <GooglePreview url={`${origin}${path}`} title={buildPageTitle(form.seo_title || form.title || 'Post title')}
          description={form.meta_description || form.excerpt} noindex={false} />

        {post ? (
          <section className="seo-section" aria-labelledby="seo-blog-history-heading">
            <h2 id="seo-blog-history-heading" className="seo-section__title">History</h2>
            <PostHistory postId={post.id} onRestored={(restored) => { setForm(restored.values); queryClient.setQueryData(['seo', 'blog', 'post', post.id], restored) }} />
          </section>
        ) : null}

        {post ? (
          <section className="seo-section" aria-labelledby="seo-blog-delete-heading">
            <h2 id="seo-blog-delete-heading" className="seo-section__title">Delete</h2>
            {!deleting ? (
              <Button variant="secondary" onClick={() => setDeleting(true)}>Delete this post</Button>
            ) : state === 'live' ? (
              <DeleteWithRedirect label="this post" busy={remove.isPending} onDelete={(target) => remove.mutate(target)} onCancel={() => setDeleting(false)} />
            ) : (
              <span className="seo-history__actions">
                <Button isLoading={remove.isPending} onClick={() => remove.mutate('')}>Delete</Button>
                <Button variant="secondary" onClick={() => setDeleting(false)}>Cancel</Button>
              </span>
            )}
          </section>
        ) : null}
      </aside>
    </div>
  )
}

/** Writing or changing one post: text, cover, author, categories, tags, Google details, publish
 * now or at a time, preview, history and delete. */
export function SeoBlogPostEditPage() {
  const [params] = useSearchParams()
  const id = params.get('id') ?? ''
  const postQuery = useQuery({ queryKey: ['seo', 'blog', 'post', id], queryFn: () => getSeoBlogPost(id), enabled: Boolean(id) })
  const post = postQuery.data
  return (
    <AdminPageShell
      titleId="seo-blog-edit-title"
      eyebrow="SEO console · Blog"
      title={id ? post?.title || 'Post' : 'New post'}
      subtitle={post ? `${post.path} · last saved ${formatIst(post.updated_at)}${post.updated_by_name ? ` by ${post.updated_by_name}` : ''}` : undefined}
    >
      <p className="seo-back"><Link to={SEO_BLOG}>← All posts</Link></p>
      {!id ? <PostEditor post={null} /> : postQuery.isLoading ? (
        <TableSkeleton label="Loading the post..." />
      ) : postQuery.isError || !post ? (
        <ErrorState title="Could not open this post" error={postQuery.error} onRetry={() => void postQuery.refetch()} />
      ) : (
        // A fresh editor for each saved version, so a restore or another post starts clean.
        <PostEditor key={`${post.id}:${post.updated_at}`} post={post} />
      )}
    </AdminPageShell>
  )
}
