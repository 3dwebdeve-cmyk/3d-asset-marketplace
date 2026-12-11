import type { PackageContents, ProductModelType } from '../types/product'

/** The model type in the specs box. */
export const MODEL_TYPE_LABELS: Record<ProductModelType, string> = {
  high_poly: 'High poly',
  mid_poly: 'Mid poly',
  scene: 'Scene',
  real_time: 'Real-time asset',
}

/** The shorter words on the model card's glass label. */
const MODEL_TYPE_CARD_LABELS: Record<ProductModelType, string> = {
  ...MODEL_TYPE_LABELS,
  real_time: 'Real-time',
}

/** The specs box label for a type, or null when the model has none (or one this page does not know). */
export function modelTypeLabel(type: string | null | undefined): string | null {
  return type && type in MODEL_TYPE_LABELS ? MODEL_TYPE_LABELS[type as ProductModelType] : null
}

export function modelTypeCardLabel(type: string | null | undefined): string | null {
  return type && type in MODEL_TYPE_CARD_LABELS ? MODEL_TYPE_CARD_LABELS[type as ProductModelType] : null
}

function counted(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
}

/**
 * What a package zip holds, as one line: "1 MAX file · 2 FBX files · 14 textures (PNG, JPG) · 6 renders".
 * Empty when the zip has not been read or holds none of these.
 */
export function packageContentsText(contents: PackageContents | null | undefined): string {
  if (!contents) return ''
  const parts: string[] = []
  for (const [format, count] of Object.entries(contents.models ?? {})) {
    if (count > 0) parts.push(counted(count, `${format} file`, `${format} files`))
  }
  const textures = contents.textures ?? 0
  if (textures > 0) {
    const formats = contents.texture_formats?.length ? ` (${contents.texture_formats.join(', ')})` : ''
    parts.push(counted(textures, 'texture', 'textures') + formats)
  }
  const renders = contents.renders ?? 0
  if (renders > 0) parts.push(counted(renders, 'render', 'renders'))
  return parts.join(' · ')
}
