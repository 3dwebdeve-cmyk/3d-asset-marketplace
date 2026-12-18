import {
  BLOG_API_PATH,
  blogPostApiPath,
  readBlogIndex,
  readBlogPost,
  type BlogIndex,
  type BlogPostDetail,
} from '../lib/blog'
import { apiClient } from './client'

/** React Query keys for the public blog. */
export const BLOG_INDEX_QUERY_KEY = ['public', 'blog'] as const

export function blogPostQueryKey(slug: string) {
  return ['public', 'blog', 'post', slug] as const
}

/** Every live post (summaries), the categories and the tags in use. */
export async function getBlogIndex(): Promise<BlogIndex> {
  const response = await apiClient.get<unknown>(BLOG_API_PATH)
  const index = readBlogIndex(response.data)
  if (!index) throw new Error('The blog could not be read.')
  return index
}

/** One live post; a 404 (not live, or no such post) is thrown as the API's error. */
export async function getBlogPost(slug: string): Promise<BlogPostDetail> {
  const response = await apiClient.get<unknown>(blogPostApiPath(slug))
  const post = readBlogPost(response.data)
  if (!post) throw new Error('The post could not be read.')
  return post
}
