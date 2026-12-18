import { useEffect, useSyncExternalStore } from 'react'

import { DEFAULT_OG_IMAGE_PATH, DEFAULT_SOCIAL_IMAGE_ALT, SITE_NAME, getSiteUrl } from '../lib/seo'
import { applySeoOverride, overrideAppliesTo, overridePath } from '../lib/seoOverrides'
import { loadSeoOverrides, seoOverrideFor, seoOverrideSnapshot, subscribeSeoOverrides } from '../lib/seoOverrideStore'

export interface UseDocumentSeoOptions {
  /** Page title. Omit to keep the title a parent route already set. */
  canonicalPath?: string
  type?: 'website' | 'product'
  jsonLd?: object | readonly object[] | null
  title?: string
  /** Meta description. Omit to leave the current description alone. */
  description?: string
  /** Optional robots directive (e.g. "noindex, nofollow" for checkout/account pages). */
  robots?: string
  /** Search keywords for the keywords meta tag. */
  keywords?: string[]
  /** Social preview image, root-relative or absolute. Defaults to the site banner. */
  image?: string
  imageAlt?: string
  ogTitle?: string
  ogDescription?: string
  /** Open Graph type. Use "product" for individual listings and "article" for blog posts. */
  ogType?: 'website' | 'product' | 'article'
  /** A blog post's dates (ISO) and category, as article:* tags. */
  article?: { published: string; modified: string; section: string }
  /** schema.org structured data. `@context` and the canonical `url` are added automatically. */
  structuredData?: Record<string, unknown>
}

type Cleanup = () => void

interface HeadTagTarget {
  tag: 'meta' | 'link'
  /** Selector that finds an existing tag, e.g. `meta[name="description"]`. */
  selector: string
  /** Attributes applied when the tag has to be created. */
  attributes: Record<string, string>
  valueAttribute: 'content' | 'href'
}

const STRUCTURED_DATA_ID = 'seo-structured-data'

/** Site origin used for canonical and social URLs. Set VITE_SITE_URL in production. */
function getSiteOrigin(): string {
  return getSiteUrl()
}

function absoluteUrl(pathOrUrl: string): string {
  const origin = getSiteOrigin()
  // No address at all only while the build renders the text pages, where no tag is written.
  return origin ? new URL(pathOrUrl, `${origin}/`).toString() : pathOrUrl
}

/**
 * Sets one head tag and records how to undo it. Existing tags are restored to their
 * previous value on cleanup; tags created for this page are removed.
 */
function upsertHeadTag(target: HeadTagTarget, value: string, cleanups: Cleanup[]): void {
  const existing = document.head.querySelector(target.selector)
  const element = existing ?? document.createElement(target.tag)
  if (!existing) {
    for (const [name, attributeValue] of Object.entries(target.attributes)) {
      element.setAttribute(name, attributeValue)
    }
    document.head.appendChild(element)
  }

  const previous = element.getAttribute(target.valueAttribute)
  element.setAttribute(target.valueAttribute, value)

  cleanups.push(() => {
    if (!existing) {
      element.remove()
    } else if (previous === null) {
      element.removeAttribute(target.valueAttribute)
    } else {
      element.setAttribute(target.valueAttribute, previous)
    }
  })
}

function metaTarget(attr: 'name' | 'property', key: string): HeadTagTarget {
  return {
    tag: 'meta',
    selector: `meta[${attr}="${key}"]`,
    attributes: { [attr]: key },
    valueAttribute: 'content',
  }
}

function removeMeta(selector: string, cleanups: Cleanup[]): void {
  const element = document.head.querySelector(selector)
  if (!element) return
  const next = element.nextSibling
  element.remove()
  cleanups.push(() => document.head.insertBefore(element, next?.parentNode === document.head ? next : null))
}

function setStructuredData(json: string | null, cleanups: Cleanup[]): void {
  if (!json) {
    return
  }

  // Drop the copy the server rendered into the HTML (see worker/seo.ts) so only one remains.
  document.getElementById(STRUCTURED_DATA_ID)?.remove()
  const script = document.createElement('script')
  script.id = STRUCTURED_DATA_ID
  script.setAttribute('data-seo-jsonld', '')
  script.type = 'application/ld+json'
  // Escape "<" so the JSON cannot close the script element early.
  script.textContent = json.replace(/</g, '\\u003c')
  document.head.appendChild(script)
  cleanups.push(() => script.remove())
}

/** The tags saved in the SEO console for the page being shown (src/lib/seoOverrides.ts). */
function useSavedPageTags() {
  const snapshot = useSyncExternalStore(subscribeSeoOverrides, seoOverrideSnapshot, seoOverrideSnapshot)
  const location = typeof window === 'undefined' ? undefined : window.location
  const applies = location ? overrideAppliesTo(new URLSearchParams(location.search)) : false
  const override = applies && location ? seoOverrideFor(snapshot, overridePath(location.pathname)) : null
  useEffect(() => {
    // Another page than the one served: its tags are in the public list.
    if (override === undefined) loadSeoOverrides()
  }, [override])
  return override ?? undefined
}

export function useDocumentSeo(options: UseDocumentSeoOptions): void {
  const override = useSavedPageTags()
  const {
    title,
    description,
    robots,
    keywords,
    image,
    imageAlt,
    ogTitle,
    ogDescription,
    canonicalPath,
    type,
    jsonLd,
    ogType = type ?? 'website',
    article,
    structuredData,
  } = applySeoOverride(options, override, getSiteOrigin())
  const articlePublished = article?.published
  const articleModified = article?.modified
  const articleSection = article?.section
  const keywordsContent = keywords?.length ? keywords.join(', ') : undefined
  const canonicalUrl = absoluteUrl(canonicalPath ?? (typeof window === 'undefined' ? '/' : window.location.pathname.replace(/\/+$/, '') || '/'))
  const imageUrl = absoluteUrl(image ?? DEFAULT_OG_IMAGE_PATH)
  const defaultImage = imageUrl === absoluteUrl(DEFAULT_OG_IMAGE_PATH)
  const structuredDataJson = structuredData
    // Same shape as the Worker (worker/seo.ts): no url beside a @graph, which wraps several entities.
    ? JSON.stringify({ '@context': 'https://schema.org', ...('@graph' in structuredData ? {} : { url: canonicalUrl }), ...structuredData })
    : jsonLd ? JSON.stringify(jsonLd) : null

  useEffect(() => {
    const cleanups: Cleanup[] = []

    const previousTitle = document.title
    if (title !== undefined) {
      document.title = title
      cleanups.push(() => {
        document.title = previousTitle
      })
    }
    const pageTitle = title ?? previousTitle
    upsertHeadTag(metaTarget('name', 'title'), pageTitle, cleanups)

    if (description !== undefined) {
      upsertHeadTag(metaTarget('name', 'description'), description, cleanups)
    }
    if (robots) {
      upsertHeadTag(metaTarget('name', 'robots'), robots, cleanups)
    }
    if (keywordsContent) {
      upsertHeadTag(metaTarget('name', 'keywords'), keywordsContent, cleanups)
    }

    upsertHeadTag(metaTarget('property', 'og:site_name'), SITE_NAME, cleanups)
    upsertHeadTag(metaTarget('property', 'og:type'), ogType, cleanups)
    upsertHeadTag(metaTarget('property', 'og:title'), ogTitle ?? pageTitle, cleanups)
    upsertHeadTag(metaTarget('property', 'og:url'), canonicalUrl, cleanups)
    upsertHeadTag(metaTarget('property', 'og:image'), imageUrl, cleanups)
    const alt = defaultImage ? DEFAULT_SOCIAL_IMAGE_ALT : imageAlt ?? pageTitle
    upsertHeadTag(metaTarget('property', 'og:image:alt'), alt, cleanups)
    upsertHeadTag(metaTarget('name', 'twitter:image:alt'), alt, cleanups)
    for (const [key, value] of [['og:image:width', '1200'], ['og:image:height', '630']]) {
      if (defaultImage) upsertHeadTag(metaTarget('property', key), value, cleanups)
      else removeMeta(`meta[property="${key}"]`, cleanups)
    }
    if (ogDescription !== undefined || description !== undefined) {
      upsertHeadTag(metaTarget('property', 'og:description'), ogDescription ?? description!, cleanups)
    }

    const articleTags: ReadonlyArray<readonly [string, string | undefined]> = [
      ['article:published_time', articlePublished],
      ['article:modified_time', articleModified],
      ['article:section', articleSection],
    ]
    for (const [key, value] of articleTags) {
      if (value) upsertHeadTag(metaTarget('property', key), value, cleanups)
      else removeMeta(`meta[property="${key}"]`, cleanups)
    }

    upsertHeadTag(metaTarget('name', 'twitter:card'), 'summary_large_image', cleanups)
    upsertHeadTag(metaTarget('name', 'twitter:title'), pageTitle, cleanups)
    upsertHeadTag(metaTarget('name', 'twitter:image'), imageUrl, cleanups)
    if (description !== undefined) {
      upsertHeadTag(metaTarget('name', 'twitter:description'), description, cleanups)
    }

    upsertHeadTag(
      {
        tag: 'link',
        selector: 'link[rel="canonical"]',
        attributes: { rel: 'canonical' },
        valueAttribute: 'href',
      },
      canonicalUrl,
      cleanups,
    )

    setStructuredData(structuredDataJson, cleanups)

    return () => {
      for (const cleanup of cleanups.reverse()) {
        cleanup()
      }
    }
  }, [
    title,
    description,
    robots,
    keywordsContent,
    imageUrl,
    imageAlt,
    ogTitle,
    ogDescription,
    defaultImage,
    ogType,
    articlePublished,
    articleModified,
    articleSection,
    canonicalUrl,
    structuredDataJson,
  ])
}

export { buildProductDescription as buildProductMetaDescription, buildProductTitle as buildProductPageTitle } from '../lib/seo'
