import type { SeoImageTextField } from '../../types/seo'

/** The longest text the backend accepts for a picture (backend/seo/images.py TEXT_LIMITS). */
export const IMAGE_TEXT_LIMITS: Record<SeoImageTextField, number> = { alt_text: 150, title: 200, caption: 500, description: 1000 }

/** Starts with "image of" or "picture of": the reader already knows it is a picture. */
export function altTextWarning(text: string): string | null {
  return /^\s*(an?\s+)?(image|picture|photo)\s+of\b/i.test(text) ? 'No need to start with "image of": say what the picture shows.' : null
}
