import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import {
  createSeoBlogAuthor,
  createSeoBlogCategory,
  deleteSeoBlogAuthor,
  deleteSeoBlogCategory,
  deleteSeoBlogTag,
  listSeoBlogAuthors,
  listSeoBlogCategories,
  listSeoBlogPosts,
  listSeoBlogTags,
  listSeoDeletedBlogPosts,
  mergeSeoBlogTag,
  renameSeoBlogTag,
  restoreSeoBlogPost,
  saveSeoBlogAuthor,
  saveSeoBlogCategory,
} from '../../api/seoApi'
import { AdminPageShell } from '../../components/admin/AdminPageShell'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { ErrorState } from '../../components/ui/ErrorState'
import { Input } from '../../components/ui/Input'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { seoBlogEditPath, seoBlogPreviewPath, type SeoBlogTab } from '../../config/adminPaths'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { getApiErrorMessage } from '../../lib/apiError'
import { formatIst } from '../../lib/saleTime'
import { toast } from '../../lib/toast'
import type { SeoBlogAuthor, SeoBlogCategory, SeoBlogErrors, SeoBlogPostRow, SeoBlogState, SeoBlogTag } from '../../types/seo'
import { DeleteWithRedirect, Field } from './SeoBlogParts'
import { SeoLibraryPicker } from './SeoLibraryPicker'
import '../../styles/seo-console.css'

const TABS: { value: SeoBlogTab; label: string }[] = [
  { value: 'posts', label: 'Posts' },
  { value: 'categories', label: 'Categories' },
  { value: 'tags', label: 'Tags' },
  { value: 'authors', label: 'Authors' },
]

const STATES: { value: SeoBlogState | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'draft', label: 'Drafts' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'live', label: 'Live' },
]

const STATE_LABELS: Record<SeoBlogState, string> = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live' }

function errorBody(error: unknown): SeoBlogErrors | undefined {
  return isAxiosError<SeoBlogErrors>(error) ? error.response?.data : undefined
}

function firstError(error: unknown, fallback: string): string {
  const body = errorBody(error)
  const field = body?.errors ? Object.values(body.errors)[0] : undefined
  return field ?? getApiErrorMessage(error, fallback)
}

function when(post: SeoBlogPostRow): string {
  if (post.state === 'scheduled' && post.publish_at) return `Goes live ${formatIst(post.publish_at)}`
  if (post.state === 'live' && post.publish_at) return `Live since ${formatIst(post.publish_at)}`
  return 'Not published'
}

function PostsTab() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const state = (params.get('state') ?? '') as SeoBlogState | ''
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search)
  const postsQuery = useQuery({
    queryKey: ['seo', 'blog', 'posts', { state, q: debounced }],
    queryFn: () => listSeoBlogPosts({ state: state || undefined, q: debounced || undefined }),
  })
  const deletedQuery = useQuery({ queryKey: ['seo', 'blog', 'deleted'], queryFn: listSeoDeletedBlogPosts })
  const bringBack = useMutation({
    mutationFn: (versionId: string) => restoreSeoBlogPost(versionId),
    onSuccess: async (post) => {
      toast.success(`“${post.title}” is back as a draft.`)
      await queryClient.invalidateQueries({ queryKey: ['seo', 'blog'] })
    },
    onError: (error) => toast.error(firstError(error, 'Could not bring the post back.')),
  })
  const setState = (value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set('state', value)
    else next.delete('state')
    setParams(next, { replace: true })
  }
  const data = postsQuery.data
  return (
    <>
      <div className="admin-filters seo-pages__filters">
        <div className="seo-pages__search">
          <Input type="search" aria-label="Search posts" placeholder="Search by title or address..." value={search}
            onChange={(event) => setSearch(event.target.value)} />
        </div>
        <div className="seo-blog__states" role="group" aria-label="Show posts">
          {STATES.map((item) => (
            <button key={item.value} type="button" aria-pressed={state === item.value}
              className={`seo-tabs__tab${state === item.value ? ' seo-tabs__tab--active' : ''}`} onClick={() => setState(item.value)}>
              {item.label}{item.value && data ? ` (${data.counts[item.value]})` : ''}
            </button>
          ))}
        </div>
        <Link className="ui-button ui-button--primary" to={seoBlogEditPath()}>New post</Link>
      </div>

      {postsQuery.isLoading ? (
        <TableSkeleton label="Loading posts..." />
      ) : postsQuery.isError ? (
        <ErrorState title="Could not load the posts" error={postsQuery.error} onRetry={() => void postsQuery.refetch()} />
      ) : !data?.results.length ? (
        <p className="seo-field__hint">{debounced || state ? 'No posts match.' : 'No posts yet. Write the first one with New post.'}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table seo-pages__table">
            <thead>
              <tr>
                <th scope="col">Post</th>
                <th scope="col">Status</th>
                <th scope="col">Author and category</th>
                <th scope="col">Last saved</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((post) => (
                <tr key={post.id}>
                  <td>
                    <Link to={seoBlogEditPath(post.id)}><strong>{post.title}</strong></Link>
                    <span className="seo-pages__path">{post.path}</span>
                  </td>
                  <td>
                    <span className={`seo-badge${post.state === 'live' ? ' seo-badge--edited' : post.state === 'scheduled' ? ' seo-badge--canonical' : ''}`}>
                      {STATE_LABELS[post.state]}
                    </span>
                    <span className="seo-pages__path">{when(post)}</span>
                  </td>
                  <td>
                    {post.author_name || '—'}
                    <span className="seo-pages__path">{post.primary_category || 'No category'}</span>
                  </td>
                  <td>
                    {formatIst(post.updated_at)}
                    {post.updated_by_name ? <span className="seo-pages__path">by {post.updated_by_name}</span> : null}
                  </td>
                  <td>
                    <span className="seo-history__actions">
                      <Link className="ui-button ui-button--secondary" to={seoBlogEditPath(post.id)}>Edit</Link>
                      <a className="ui-button ui-button--secondary" href={seoBlogPreviewPath(post.id)} target="_blank" rel="noreferrer">Preview</a>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {deletedQuery.data?.length ? (
        <section className="seo-section" aria-labelledby="seo-blog-deleted">
          <h2 id="seo-blog-deleted" className="seo-section__title">Deleted posts</h2>
          <ol className="seo-history">
            {deletedQuery.data.map((version) => (
              <li key={version.id} className="seo-history__item">
                <div>
                  <strong>{version.title}</strong>
                  <span className="seo-history__who">Deleted {formatIst(version.created_at)}{version.saved_by_name ? ` by ${version.saved_by_name}` : ''}</span>
                </div>
                <Button variant="secondary" isLoading={bringBack.isPending && bringBack.variables === version.id}
                  onClick={() => bringBack.mutate(version.id)}>Bring back as a draft</Button>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  )
}

interface CategoryForm {
  id: string | null
  name: string
  slug: string
  description: string
  seo_title: string
  meta_description: string
  redirect_old: boolean
}

const EMPTY_CATEGORY: CategoryForm = { id: null, name: '', slug: '', description: '', seo_title: '', meta_description: '', redirect_old: true }

function CategoriesTab() {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<CategoryForm>(EMPTY_CATEGORY)
  const [original, setOriginal] = useState<SeoBlogCategory | null>(null)
  const [errors, setErrors] = useState<SeoBlogErrors['errors']>({})
  const [deleting, setDeleting] = useState<string | null>(null)
  const categoriesQuery = useQuery({ queryKey: ['seo', 'blog', 'categories'], queryFn: listSeoBlogCategories })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['seo', 'blog'] })
  const save = useMutation({
    mutationFn: () => {
      const { id, ...payload } = form
      return id ? saveSeoBlogCategory(id, payload) : createSeoBlogCategory(payload)
    },
    onSuccess: async (category) => {
      toast.success(category.redirected_from ? `Saved. ${category.redirected_from} now redirects to ${category.path}.` : 'Saved.')
      setForm(EMPTY_CATEGORY)
      setOriginal(null)
      setErrors({})
      await refresh()
    },
    onError: (error) => {
      setErrors(errorBody(error)?.errors ?? {})
      if (!errorBody(error)?.errors) toast.error(getApiErrorMessage(error, 'Could not save the category.'))
    },
  })
  const remove = useMutation({
    mutationFn: ({ id, target }: { id: string; target: string }) => deleteSeoBlogCategory(id, target || undefined),
    onSuccess: async () => {
      setDeleting(null)
      toast.success('Category deleted.')
      await refresh()
    },
    onError: (error) => toast.error(firstError(error, 'Could not delete the category.')),
  })
  const edit = (category: SeoBlogCategory) => {
    setOriginal(category)
    setErrors({})
    setForm({ id: category.id, name: category.name, slug: category.slug, description: category.description,
      seo_title: category.seo_title, meta_description: category.meta_description, redirect_old: true })
  }
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate()
  }
  const slugChanged = Boolean(original && form.slug && form.slug !== original.slug)

  return (
    <>
      <form className="seo-section" onSubmit={onSubmit} noValidate aria-labelledby="seo-category-form">
        <h2 id="seo-category-form" className="seo-section__title">{form.id ? `Change “${original?.name}”` : 'Add a category'}</h2>
        <div className="seo-blog__grid">
          <Field id="seo-category-name" label="Name" value={form.name} error={errors?.name} onChange={(name) => setForm({ ...form, name })} />
          <Field id="seo-category-slug" label="Web address" value={form.slug} error={errors?.slug} placeholder="Filled from the name"
            prefix="/blog/category/" onChange={(slug) => setForm({ ...form, slug })} />
        </div>
        <Field id="seo-category-description" label="Description" multiline value={form.description} error={errors?.description}
          hint="Shown under the category's heading, and used as its meta description unless you write one below."
          onChange={(description) => setForm({ ...form, description })} />
        <div className="seo-blog__grid">
          <Field id="seo-category-seo-title" label="SEO title" value={form.seo_title} error={errors?.seo_title}
            placeholder={form.name ? `Blog: ${form.name}` : ''} onChange={(seo_title) => setForm({ ...form, seo_title })} />
          <Field id="seo-category-meta" label="Meta description" value={form.meta_description} error={errors?.meta_description}
            placeholder={form.description} onChange={(meta_description) => setForm({ ...form, meta_description })} />
        </div>
        {slugChanged ? (
          <label className="seo-switch">
            <input type="checkbox" checked={form.redirect_old} onChange={(event) => setForm({ ...form, redirect_old: event.target.checked })} />
            <span>Send the old address {original ? `/blog/category/${original.slug}` : ''} to the new one (301)</span>
          </label>
        ) : null}
        <div className="seo-editor__actions">
          <Button type="submit" isLoading={save.isPending}>{form.id ? 'Save changes' : 'Add category'}</Button>
          {form.id ? <Button variant="secondary" onClick={() => { setForm(EMPTY_CATEGORY); setOriginal(null); setErrors({}) }}>Cancel</Button> : null}
        </div>
      </form>

      {categoriesQuery.isLoading ? <TableSkeleton label="Loading categories..." /> : categoriesQuery.isError ? (
        <ErrorState title="Could not load the categories" error={categoriesQuery.error} onRetry={() => void categoriesQuery.refetch()} />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table seo-pages__table">
            <thead><tr><th scope="col">Category</th><th scope="col">Posts</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {categoriesQuery.data?.map((category) => (
                <tr key={category.id}>
                  <td><strong>{category.name}</strong><span className="seo-pages__path">{category.path}</span></td>
                  <td>{category.live_count} live{category.post_count > category.live_count ? `, ${category.post_count - category.live_count} not live` : ''}</td>
                  <td>
                    {deleting === category.id ? (
                      <DeleteWithRedirect label={`“${category.name}”`} busy={remove.isPending}
                        onDelete={(target) => remove.mutate({ id: category.id, target })} onCancel={() => setDeleting(null)} />
                    ) : (
                      <span className="seo-history__actions">
                        <Button variant="secondary" onClick={() => edit(category)}>Edit</Button>
                        <Button variant="secondary" onClick={() => setDeleting(category.id)}>Delete</Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function TagRow({ tag, tags, onDone }: { tag: SeoBlogTag; tags: SeoBlogTag[]; onDone: () => Promise<unknown> }) {
  const [mode, setMode] = useState<'view' | 'rename' | 'merge' | 'delete'>('view')
  const [name, setName] = useState(tag.name)
  const [target, setTarget] = useState('')
  const [redirect, setRedirect] = useState(true)
  const finish = async (message: string) => {
    toast.success(message)
    setMode('view')
    await onDone()
  }
  const rename = useMutation({
    mutationFn: () => renameSeoBlogTag(tag.id, name, redirect),
    onSuccess: (renamed) => finish(renamed.redirected_from ? `Renamed. ${renamed.redirected_from} now redirects to ${renamed.path}.` : 'Renamed.'),
    onError: (error) => toast.error(firstError(error, 'Could not rename the tag.')),
  })
  const merge = useMutation({
    mutationFn: () => mergeSeoBlogTag(tag.id, target, redirect),
    onSuccess: (merged) => finish(`Merged into “${merged.name}”.`),
    onError: (error) => toast.error(firstError(error, 'Could not merge the tags.')),
  })
  const remove = useMutation({
    mutationFn: (redirectTo: string) => deleteSeoBlogTag(tag.id, redirectTo || undefined),
    onSuccess: () => finish('Tag deleted.'),
    onError: (error) => toast.error(firstError(error, 'Could not delete the tag.')),
  })
  const listed = tag.live_count > 0
  return (
    <tr>
      <td><strong>{tag.name}</strong><span className="seo-pages__path">{listed ? tag.path : 'No live post has it yet'}</span></td>
      <td>{tag.post_count}</td>
      <td>
        {mode === 'rename' ? (
          <div className="seo-confirm">
            <Input aria-label={`New name for ${tag.name}`} value={name} onChange={(event) => setName(event.target.value)} />
            {listed ? (
              <label className="seo-switch">
                <input type="checkbox" checked={redirect} onChange={(event) => setRedirect(event.target.checked)} />
                <span>Send the old address to the new one (301)</span>
              </label>
            ) : null}
            <span className="seo-history__actions">
              <Button isLoading={rename.isPending} onClick={() => rename.mutate()}>Rename</Button>
              <Button variant="secondary" onClick={() => setMode('view')}>Cancel</Button>
            </span>
          </div>
        ) : mode === 'merge' ? (
          <div className="seo-confirm">
            <select className="ui-input" aria-label={`Merge ${tag.name} into`} value={target} onChange={(event) => setTarget(event.target.value)}>
              <option value="">Merge into…</option>
              {tags.filter((item) => item.id !== tag.id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {listed ? (
              <label className="seo-switch">
                <input type="checkbox" checked={redirect} onChange={(event) => setRedirect(event.target.checked)} />
                <span>Send this tag's address to the other tag (301)</span>
              </label>
            ) : null}
            <span className="seo-history__actions">
              <Button isLoading={merge.isPending} disabled={!target} onClick={() => merge.mutate()}>Merge</Button>
              <Button variant="secondary" onClick={() => setMode('view')}>Cancel</Button>
            </span>
          </div>
        ) : mode === 'delete' ? (
          listed ? (
            <DeleteWithRedirect label={`“${tag.name}”`} busy={remove.isPending} onDelete={(redirectTo) => remove.mutate(redirectTo)} onCancel={() => setMode('view')} />
          ) : (
            <span className="seo-history__actions">
              <Button isLoading={remove.isPending} onClick={() => remove.mutate('')}>Delete “{tag.name}”</Button>
              <Button variant="secondary" onClick={() => setMode('view')}>Cancel</Button>
            </span>
          )
        ) : (
          <span className="seo-history__actions">
            <Button variant="secondary" onClick={() => { setName(tag.name); setMode('rename') }}>Rename</Button>
            <Button variant="secondary" onClick={() => setMode('merge')} disabled={tags.length < 2}>Merge</Button>
            <Button variant="secondary" onClick={() => setMode('delete')}>Delete</Button>
          </span>
        )}
      </td>
    </tr>
  )
}

function TagsTab() {
  const queryClient = useQueryClient()
  const tagsQuery = useQuery({ queryKey: ['seo', 'blog', 'tags'], queryFn: listSeoBlogTags })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['seo', 'blog'] })
  if (tagsQuery.isLoading) return <TableSkeleton label="Loading tags..." />
  if (tagsQuery.isError) return <ErrorState title="Could not load the tags" error={tagsQuery.error} onRetry={() => void tagsQuery.refetch()} />
  const tags = tagsQuery.data ?? []
  if (!tags.length) return <p className="seo-field__hint">No tags yet. Add them to a post in the post editor.</p>
  return (
    <>
      <p className="seo-field__hint">Tags are added in the post editor. Here you can rename, merge or delete them. The most used come first.</p>
      <div className="admin-table-wrap">
        <table className="admin-table seo-pages__table">
          <thead><tr><th scope="col">Tag</th><th scope="col">Posts</th><th scope="col">Actions</th></tr></thead>
          <tbody>{tags.map((tag) => <TagRow key={tag.id} tag={tag} tags={tags} onDone={refresh} />)}</tbody>
        </table>
      </div>
    </>
  )
}

interface AuthorForm {
  id: string | null
  name: string
  photo_url: string
  bio: string
  is_team: boolean
}

const EMPTY_AUTHOR: AuthorForm = { id: null, name: '', photo_url: '', bio: '', is_team: false }

function AuthorsTab() {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<AuthorForm>(EMPTY_AUTHOR)
  const [errors, setErrors] = useState<SeoBlogErrors['errors']>({})
  const [message, setMessage] = useState<string | null>(null)
  const authorsQuery = useQuery({ queryKey: ['seo', 'blog', 'authors'], queryFn: listSeoBlogAuthors })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['seo', 'blog'] })
  const save = useMutation({
    mutationFn: () => {
      const { id, ...payload } = form
      return id ? saveSeoBlogAuthor(id, payload) : createSeoBlogAuthor(payload)
    },
    onSuccess: async () => {
      toast.success('Saved.')
      setForm(EMPTY_AUTHOR)
      setErrors({})
      setMessage(null)
      await refresh()
    },
    onError: (error) => {
      setErrors(errorBody(error)?.errors ?? {})
      setMessage(errorBody(error)?.errors ? null : getApiErrorMessage(error, 'Could not save the author.'))
    },
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteSeoBlogAuthor(id),
    onSuccess: async () => {
      toast.success('Author deleted.')
      await refresh()
    },
    onError: (error) => toast.error(firstError(error, 'Could not delete the author.')),
  })
  const edit = (author: SeoBlogAuthor) => {
    setErrors({})
    setForm({ id: author.id, name: author.name, photo_url: author.photo_url, bio: author.bio, is_team: author.is_team })
  }
  return (
    <>
      <form className="seo-section" noValidate aria-labelledby="seo-author-form" onSubmit={(event) => { event.preventDefault(); save.mutate() }}>
        <h2 id="seo-author-form" className="seo-section__title">{form.id ? 'Change author' : 'Add an author'}</h2>
        {message ? <Alert variant="error" message={message} /> : null}
        <Field id="seo-author-name" label="Name" value={form.name} error={errors?.name} onChange={(name) => setForm({ ...form, name })} />
        <Field id="seo-author-photo" label="Photo address" value={form.photo_url} error={errors?.photo_url}
          hint="A square photo from the image library works best." onChange={(photo_url) => setForm({ ...form, photo_url })} />
        <SeoLibraryPicker onPick={(image) => setForm((current) => ({ ...current, photo_url: image.file_url }))} />
        <Field id="seo-author-bio" label="Short bio" multiline value={form.bio} error={errors?.bio}
          hint="One or two sentences, shown at the end of the author's posts." onChange={(bio) => setForm({ ...form, bio })} />
        <label className="seo-switch">
          <input type="checkbox" checked={form.is_team} onChange={(event) => setForm({ ...form, is_team: event.target.checked })} />
          <span><strong>The whole team</strong>, not one person (such as “AssetHive3D Team”).</span>
        </label>
        <div className="seo-editor__actions">
          <Button type="submit" isLoading={save.isPending}>{form.id ? 'Save changes' : 'Add author'}</Button>
          {form.id ? <Button variant="secondary" onClick={() => { setForm(EMPTY_AUTHOR); setErrors({}) }}>Cancel</Button> : null}
        </div>
      </form>
      {authorsQuery.isLoading ? <TableSkeleton label="Loading authors..." /> : authorsQuery.isError ? (
        <ErrorState title="Could not load the authors" error={authorsQuery.error} onRetry={() => void authorsQuery.refetch()} />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table seo-pages__table">
            <thead><tr><th scope="col">Author</th><th scope="col">Posts</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {authorsQuery.data?.map((author) => (
                <tr key={author.id}>
                  <td>
                    <span className="seo-blog__author">
                      {author.photo_url ? <img src={author.photo_url} alt="" width={32} height={32} loading="lazy" /> : null}
                      <strong>{author.name}</strong>
                    </span>
                    {author.is_team ? <span className="seo-pages__path">The whole team</span> : null}
                  </td>
                  <td>{author.post_count}</td>
                  <td>
                    <span className="seo-history__actions">
                      <Button variant="secondary" onClick={() => edit(author)}>Edit</Button>
                      <Button variant="secondary" isLoading={remove.isPending && remove.variables === author.id}
                        onClick={() => remove.mutate(author.id)}>Delete</Button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

/** The blog: posts (with drafts, scheduled and live), categories, tags and authors. */
export function SeoBlogPage() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some((item) => item.value === params.get('tab')) ? params.get('tab') : 'posts') as SeoBlogTab
  return (
    <AdminPageShell
      titleId="seo-blog-title"
      eyebrow="SEO console"
      title="Blog"
      subtitle="Write, schedule and publish blog posts, and look after their categories, tags and authors."
    >
      <nav className="seo-tabs" aria-label="Blog sections">
        {TABS.map((item) => (
          <button key={item.value} type="button" className={`seo-tabs__tab${tab === item.value ? ' seo-tabs__tab--active' : ''}`}
            aria-current={tab === item.value ? 'page' : undefined}
            onClick={() => setParams(item.value === 'posts' ? {} : { tab: item.value }, { replace: true })}>
            {item.label}
          </button>
        ))}
      </nav>
      {tab === 'posts' ? <PostsTab /> : tab === 'categories' ? <CategoriesTab /> : tab === 'tags' ? <TagsTab /> : <AuthorsTab />}
    </AdminPageShell>
  )
}
