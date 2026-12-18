import { useQuery } from '@tanstack/react-query'

import { BLOG_INDEX_QUERY_KEY, getBlogIndex } from '../api/blogApi'
import { initialBlogIndex, initialDataTime } from '../lib/initialData'

/** Every live post, the categories and the tags: the index the Worker served with the page
 * (worker/blogPages.ts), or a fresh one. */
export function useBlogIndex() {
  return useQuery({
    queryKey: BLOG_INDEX_QUERY_KEY,
    queryFn: getBlogIndex,
    initialData: initialBlogIndex,
    initialDataUpdatedAt: initialDataTime,
  })
}
