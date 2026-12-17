/**
 * The pages the build renders from their React components into dist/server-pages/<file>.json
 * (scripts/textPages.tsx), and the Worker puts into the first HTML (worker/textPages.ts), so the
 * whole page is there without JavaScript and is written once.
 */
// With its extension: the build's config loads this file too (scripts/textPagesPlugin.ts).
import { BLOG_CATEGORIES, BLOG_PATH, BLOG_POSTS, blogCategoryPath, blogPostPath } from './blog.ts'
import { GUIDES, GUIDES_PATH, guidePath } from './guides.ts'

/** Which page's stylesheets the Worker links with the page (scripts/pageStyles.ts). */
export type TextPageStyles =
  | 'about' | 'terms' | 'privacy' | 'cookies' | 'refunds' | 'license' | 'faq' | 'contact' | 'custom-projects'
  | 'guides' | 'guide' | 'blog' | 'blog-post' | 'plugins' | 'sales'

export interface TextPage {
  /** dist/server-pages/<file>.json */
  file: string
  styles: TextPageStyles
  /**
   * The page as it looks with nothing to list (the plugin hub before its first plugin, /sales
   * while no sale runs). The Worker uses it only when the live catalog is empty; otherwise it
   * draws the list itself.
   */
  whenEmpty?: boolean
}

const TEXT: ReadonlyArray<readonly [path: string, styles: TextPageStyles]> = [
  ['/about', 'about'],
  ['/terms', 'terms'],
  ['/privacy', 'privacy'],
  ['/cookies', 'cookies'],
  ['/refunds', 'refunds'],
  ['/license', 'license'],
  ['/faq', 'faq'],
  ['/contact', 'contact'],
  ['/custom-projects', 'custom-projects'],
]

export const TEXT_PAGES: ReadonlyMap<string, TextPage> = new Map<string, TextPage>([
  ...TEXT.map(([path, styles]): [string, TextPage] => [path, { file: styles, styles }]),
  [GUIDES_PATH, { file: 'guides', styles: 'guides' }],
  ...GUIDES.map((guide: { slug: string }): [string, TextPage] => [guidePath(guide.slug), { file: `guide-${guide.slug}`, styles: 'guide' }]),
  [BLOG_PATH, { file: 'blog', styles: 'blog' }],
  ...BLOG_CATEGORIES.map((category): [string, TextPage] => [blogCategoryPath(category.slug), { file: `blog-category-${category.slug}`, styles: 'blog' }]),
  ...BLOG_POSTS.map((post): [string, TextPage] => [blogPostPath(post.slug), { file: `blog-post-${post.slug}`, styles: 'blog-post' }]),
  ['/plugins', { file: 'plugins-empty', styles: 'plugins', whenEmpty: true }],
  ['/sales', { file: 'sales-empty', styles: 'sales', whenEmpty: true }],
])

export interface RenderedTextPage {
  html: string
  /** The id of the page's h1, which names the server copy's <main>. */
  titleId: string
  /** The questions and answers, on the page that has them (FAQPage structured data). */
  questions?: { question: string; answer: string }[]
}

export function textPageFile(path: string): string {
  const page = TEXT_PAGES.get(path)
  if (!page) throw new Error(`${path} is not a text page`)
  return `server-pages/${page.file}.json`
}
