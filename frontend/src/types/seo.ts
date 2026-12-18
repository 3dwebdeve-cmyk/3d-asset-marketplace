/** SEO console page tags (backend seo app). */

export type SeoPageGroup = 'Site pages' | 'Guides' | 'Blog' | 'Categories' | '3D models' | 'Plugins'
export type SeoPageFilter = '' | 'edited' | 'noindex' | 'canonical'

export interface SeoPageListItem {
  path: string
  name: string
  group: SeoPageGroup
  edited: boolean
  noindex: boolean
  canonical_path: string
  updated_at: string | null
  updated_by_name: string
}

export interface SeoPageList {
  count: number
  results: SeoPageListItem[]
  groups: SeoPageGroup[]
  noindex_count: number
}

export interface SeoPageListParams {
  search?: string
  group?: string
  filter?: SeoPageFilter
  page?: number
  page_size?: number
}

/** The values the team edits. Empty text = the page's built-in text. */
export interface SeoTagValues {
  title: string
  description: string
  keywords: string[]
  og_title: string
  og_description: string
  og_image: string
  og_image_alt: string
  noindex: boolean
  canonical_path: string
}

export interface SeoSavedTags extends SeoTagValues {
  updated_at: string
  updated_by_name: string
}

export interface SeoPageDetail {
  page: { path: string; name: string; group: SeoPageGroup }
  key_page: boolean
  site_origin: string
  override: SeoSavedTags | null
  /** On a save or restore: false when nothing differed from what was stored. */
  changed?: boolean
}

export interface SeoPageSavePayload extends SeoTagValues {
  path: string
  /** Typed confirmation when a key page (home, 3D Models, Plugins) is switched to noindex. */
  confirm_noindex?: string
}

export interface SeoPageVersion {
  id: string
  action: 'save' | 'restore'
  values: SeoTagValues
  saved_by_name: string
  created_at: string
}

/** A refused save: a message per field. */
export interface SeoApiError {
  detail?: string
  code?: string
  errors?: Partial<Record<keyof SeoTagValues | 'path' | 'version_id', string>>
}
