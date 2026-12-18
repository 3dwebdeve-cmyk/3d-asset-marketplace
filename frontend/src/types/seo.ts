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
  redirected: boolean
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

/** One 301 rule (SEO console phase 3). */
export interface SeoRedirect {
  id: string
  from_path: string
  to_path: string
  is_active: boolean
  created_at: string
  created_by_name: string
  updated_at: string
  updated_by_name: string
  last_used_at: string | null
  /** The old address is a page that works today (it stops showing while the rule is on). */
  live_page: boolean
  changed?: boolean
}

export type SeoRedirectFilter = '' | 'active' | 'inactive' | 'unused'

export interface SeoRedirectList {
  count: number
  results: SeoRedirect[]
  active_count: number
}

export interface SeoRedirectPayload {
  from_path: string
  to_path: string
  is_active: boolean
  /** Saving a rule for a page that works today needs this after the warning. */
  confirm_live_page?: boolean
}

export interface SeoRedirectVersion {
  id: string
  redirect_id: string
  action: 'create' | 'update' | 'delete' | 'restore' | 'follow'
  values: { from_path: string; to_path: string; is_active: boolean }
  saved_by_name: string
  created_at: string
}

export interface SeoRedirectErrors {
  detail?: string
  code?: string
  errors?: Partial<Record<'from_path' | 'to_path' | 'is_active' | 'id' | 'version_id', string>>
}

/** Phase 4: a picture in the SEO image library. */
export interface SeoLibraryImage {
  id: string
  file_url: string
  original_name: string
  width: number
  height: number
  size_bytes: number
  alt_text: string
  title: string
  caption: string
  description: string
  uploaded_by_name: string
  updated_by_name: string
  created_at: string
  updated_at: string
  /** Pages using it as their share image (detail only). */
  used_by?: string[]
  changed?: boolean
}

export type SeoImageTextField = 'alt_text' | 'title' | 'caption' | 'description'
export type SeoImageText = Record<SeoImageTextField, string>

export type SeoGalleryKind = 'model' | 'plugin'

export interface SeoGallerySummary {
  slug: string
  name: string
  path: string
  picture_count: number
  /** Pictures still using the built-in alt text. */
  missing_count: number
}

export interface SeoGalleryPicture {
  id: string
  image_url: string
  is_primary: boolean
  alt_text: string
  /** What the page shows while alt_text is blank. */
  default_alt: string
}

export interface SeoGallery {
  kind: SeoGalleryKind
  slug: string
  name: string
  path: string
  pictures: SeoGalleryPicture[]
  changed?: number
}

export interface SeoImageTextVersion {
  id: string
  kind: 'library' | 'model' | 'plugin'
  object_id: string
  label: string
  values: Partial<SeoImageText>
  action: 'save' | 'restore'
  saved_by_name: string
  created_at: string
}

export interface SeoImageErrors {
  detail?: string
  code?: string
  errors?: Record<string, string>
}

/** SEO console: the blog (phase 5). */

export type SeoBlogState = 'draft' | 'scheduled' | 'live'

export interface SeoBlogPostValues {
  title: string
  slug: string
  excerpt: string
  body: string
  cover_url: string
  cover_alt: string
  cover_caption: string
  cover_caption_path: string
  next_links: { label: string; path: string }[]
  author_id: string | null
  category_ids: string[]
  primary_category_id: string | null
  tag_names: string[]
  seo_title: string
  meta_description: string
  status: 'draft' | 'published'
  publish_at: string | null
}

export interface SeoBlogPostRow {
  id: string
  title: string
  slug: string
  path: string
  state: SeoBlogState
  publish_at: string | null
  updated_at: string
  updated_by_name: string
  author_name: string
  primary_category: string
}

export interface SeoBlogPost extends SeoBlogPostRow {
  values: SeoBlogPostValues
  created_at: string
  site_origin: string
  changed?: boolean
  redirected_from?: string
}

export type SeoBlogPostPayload = Partial<SeoBlogPostValues> & { redirect_old?: boolean }

export interface SeoBlogPostVersion {
  id: string
  post_id: string
  title: string
  values: SeoBlogPostValues
  action: 'save' | 'restore' | 'delete'
  saved_by_name: string
  created_at: string
}

export interface SeoBlogCategory {
  id: string
  slug: string
  path: string
  name: string
  description: string
  seo_title: string
  meta_description: string
  post_count: number
  live_count: number
  changed?: boolean
  redirected_from?: string
}

export interface SeoBlogTag {
  id: string
  name: string
  slug: string
  path: string
  post_count: number
  live_count: number
  redirected_from?: string
}

export interface SeoBlogAuthor {
  id: string
  name: string
  photo_url: string
  bio: string
  is_team: boolean
  post_count: number
}

export interface SeoBlogErrors {
  detail?: string
  code?: string
  errors?: Partial<Record<keyof SeoBlogPostValues | 'id' | 'name' | 'description' | 'photo_url' | 'bio' | 'redirect_to' | 'target_id' | 'is_team', string>>
}
