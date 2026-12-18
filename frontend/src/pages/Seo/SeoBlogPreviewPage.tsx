import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'

import { getSeoBlogPreview } from '../../api/seoApi'
import { ErrorState } from '../../components/ui/ErrorState'
import { Spinner } from '../../components/ui/Spinner'
import { seoBlogEditPath } from '../../config/adminPaths'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { readBlogPost } from '../../lib/blog'
import { formatIst } from '../../lib/saleTime'
import { BlogPostView } from '../Blog/BlogPostPage'
import '../../styles/blog.css'
import '../../styles/seo-console.css'

const STATE_TEXT: Record<string, string> = {
  draft: 'This is a draft. Readers cannot see it yet.',
  scheduled: 'This post is scheduled. Readers cannot see it yet.',
  live: 'This post is live. This preview shows the last saved version.',
}

/** A post exactly as readers will see it, live or not, behind the SEO sign-in and never indexed. */
export function SeoBlogPreviewPage() {
  const [params] = useSearchParams()
  const id = params.get('id') ?? ''
  const query = useQuery({ queryKey: ['seo', 'blog', 'preview', id], queryFn: () => getSeoBlogPreview(id), enabled: Boolean(id) })
  const raw = query.data as { state?: string; publish_at?: string | null; published_at?: string } | undefined
  const post = query.data ? readBlogPost(query.data) : null

  useDocumentSeo({ title: post ? `Preview: ${post.title}` : 'Post preview', robots: 'noindex, nofollow' })

  if (!id || query.isError || (query.data && !post)) {
    return (
      <main className="blog-page blog-page--post">
        <div className="blog-page__inner">
          <ErrorState title="This preview could not be opened" error={query.error ?? undefined} onRetry={id ? () => void query.refetch() : undefined} />
        </div>
      </main>
    )
  }
  if (!post) {
    return (
      <main className="blog-page blog-page--post">
        <div className="blog-page__inner"><div className="blog-page__loading"><Spinner /></div></div>
      </main>
    )
  }
  const state = raw?.state ?? 'draft'
  const banner = (
    <div className="seo-blog__preview-banner" role="status">
      <strong>Preview, not public.</strong>{' '}
      {STATE_TEXT[state] ?? STATE_TEXT.draft}
      {state === 'scheduled' && raw?.published_at ? ` It goes live ${formatIst(raw.published_at)}.` : ''}{' '}
      <Link to={seoBlogEditPath(id)}>Back to the editor</Link>
    </div>
  )
  return <BlogPostView post={post} banner={banner} />
}
