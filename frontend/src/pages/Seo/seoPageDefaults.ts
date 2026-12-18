import { listPublicCategories } from '../../api/categoriesApi'
import { getPublicPlugin } from '../../api/pluginsApi'
import { getPublicProduct } from '../../api/productsApi'
import { getBlogIndex, getBlogPost } from '../../api/blogApi'
import { BLOG_PATH, getBlogCategory, getBlogTag } from '../../lib/blog'
import { blogCategoryMeta, blogIndexMeta, blogPostMeta, blogTagMeta } from '../../lib/blogSeo'
import { NOINDEX_CATEGORY_SLUGS, buildCategoryTitle, getCategorySeo } from '../../lib/categorySeo'
import { guideMeta, guidesIndexMeta } from '../../lib/guideSeo'
import { GUIDES_PATH, getGuide } from '../../lib/guides'
import { productPriceSummary } from '../../lib/productPage'
import { productFormats } from '../../lib/productSpecifications'
import {
  DEFAULT_SOCIAL_IMAGE,
  DEFAULT_SOCIAL_IMAGE_ALT,
  buildPluginMetaDescription,
  buildPluginPageTitle,
  buildProductDescription,
  buildProductTitle,
} from '../../lib/seo'
import { SALES_SEO, STATIC_PAGE_SEO } from '../../lib/seoPages'

/**
 * A page's built-in tags: what it shows while a field is left empty. The console shows them as
 * placeholders and uses them in the previews. They come from the same code the Worker and the
 * pages use, so they match what the live page says without saved tags.
 */
export interface SeoPageDefaults {
  title: string
  description: string
  keywords: string[]
  ogTitle: string
  ogDescription: string
  image: string
  imageAlt: string
  /** The site keeps this page out of search by itself (an empty or demo category, for example). */
  hiddenByCode: boolean
}

function defaults(values: Partial<SeoPageDefaults> & Pick<SeoPageDefaults, 'title' | 'description'>): SeoPageDefaults {
  const image = values.image || DEFAULT_SOCIAL_IMAGE
  return {
    keywords: [],
    hiddenByCode: false,
    ...values,
    ogTitle: values.ogTitle || values.title,
    ogDescription: values.ogDescription || values.description,
    image,
    imageAlt: values.imageAlt || (image === DEFAULT_SOCIAL_IMAGE ? DEFAULT_SOCIAL_IMAGE_ALT : values.title),
  }
}

/** Built-in tags for the pages written in code (site pages, guides, the blog's front page), or
 * undefined. */
export function fixedPageDefaults(path: string): SeoPageDefaults | undefined {
  if (Object.hasOwn(STATIC_PAGE_SEO, path)) {
    const page = STATIC_PAGE_SEO[path]
    return defaults({ ...page, keywords: page.keywords ?? [] })
  }
  if (path === '/sales') return defaults(SALES_SEO)
  if (path === GUIDES_PATH) return defaults(guidesIndexMeta())
  if (path === BLOG_PATH) return defaults(blogIndexMeta())
  const guide = /^\/guides\/([^/]+)$/.exec(path)
  if (guide) {
    const found = getGuide(guide[1])
    return found ? defaults(guideMeta(found)) : undefined
  }
  return undefined
}

/** Built-in tags for a blog category, tag or post, read from the blog API (the SEO console's own
 * blog screens write them). */
async function blogPageDefaults(path: string): Promise<SeoPageDefaults | undefined> {
  const list = /^\/blog\/(category|tag)\/([^/]+)$/.exec(path)
  if (list) {
    const index = await getBlogIndex()
    const meta = list[1] === 'category'
      ? (() => { const found = getBlogCategory(index, list[2]); return found ? blogCategoryMeta(found, index) : undefined })()
      : (() => { const found = getBlogTag(index, list[2]); return found ? blogTagMeta(found, index) : undefined })()
    return meta ? defaults({ ...meta, hiddenByCode: 'robots' in meta }) : undefined
  }
  const post = /^\/blog\/([^/]+)$/.exec(path)
  if (!post) return undefined
  const meta = blogPostMeta(await getBlogPost(post[1]))
  return defaults({ ...meta, image: meta.image ?? '', imageAlt: meta.imageAlt ?? '' })
}

/** A friendlier name than the backend's for pages written in code (a guide's or post's heading). */
export function fixedPageName(path: string): string | undefined {
  const guide = /^\/guides\/([^/]+)$/.exec(path)
  if (guide) return getGuide(guide[1])?.h1
  return undefined
}

/** Built-in tags for any page; models, plugins and categories are read from the public catalog. */
export async function loadPageDefaults(path: string): Promise<SeoPageDefaults | undefined> {
  const fixed = fixedPageDefaults(path)
  if (fixed) return fixed
  if (path.startsWith(`${BLOG_PATH}/`)) return blogPageDefaults(path)
  const match = /^\/(products|plugins|3d-models)\/([^/]+)$/.exec(path)
  if (!match) return undefined
  const slug = decodeURIComponent(match[2])
  if (match[1] === 'products') {
    const product = await getPublicProduct(slug)
    const formats = productFormats(product)
    const prices = productPriceSummary(product)
    return defaults({
      title: buildProductTitle(product.name, product.category.name, formats),
      description: buildProductDescription({ ...product, formats, isFree: prices.isFree, price: prices.current, isFrom: prices.isFrom }),
      keywords: [product.name, product.category.name, '3D model', 'download 3D model'],
      image: product.thumbnail || product.images?.[0]?.image_url || '',
      imageAlt: product.name,
      hiddenByCode: NOINDEX_CATEGORY_SLUGS.has(product.category.slug),
    })
  }
  if (match[1] === 'plugins') {
    const plugin = await getPublicPlugin(slug)
    return defaults({
      title: buildPluginPageTitle(plugin.name),
      description: buildPluginMetaDescription(plugin.name, plugin.short_description),
      keywords: [plugin.name, plugin.category.name, '3D plugin', 'download plugin'],
      image: plugin.thumbnail,
      imageAlt: plugin.name,
    })
  }
  const listing = await listPublicCategories({ page_size: 100 })
  const category = listing.results.find((item) => item.slug === slug)
  const copy = getCategorySeo(slug, category?.name ?? slug, category?.description)
  return defaults({ title: buildCategoryTitle(copy), description: copy.description, hiddenByCode: !copy.indexable })
}
