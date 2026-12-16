import type { PublicProductDetail } from '../types/product'
import { modelTypeLabel } from './modelDetails'

const ARCHIVE_FORMATS = ['ZIP', 'RAR', '7Z']
/** The upload sheet's "Texture Type" often names the renderer the materials are made for. */
const RENDERER_NAMES = /v-?ray|corona|arnold|redshift|octane|cycles|eevee/i

/** The model formats a buyer gets, upper case (FBX, MAX); archives say nothing and are left out. */
export function productFormats(product: Pick<PublicProductDetail, 'formats' | 'files'>): string[] {
  const downloadable = (product.files ?? []).filter((file) => !file.is_preview)
  return [...new Set((product.formats ?? downloadable.map((file) => file.file_format))
    .map((format) => format?.trim().replace(/^\./, '').toUpperCase())
    .filter((format) => Boolean(format) && !ARCHIVE_FORMATS.includes(format)))]
}

function isCount(count: unknown): count is number {
  return typeof count === 'number' && Number.isFinite(count) && count >= 0
}

/**
 * Use the same verified facts in the browser and the first HTML response. A row is shown only
 * when the model has that detail: never a "No" or an empty value.
 */
export interface SpecificationRow {
  label: string
  value: string
  /** Set when the value is several items; the page shows them as a list. */
  list?: string[]
}

export function productSpecifications(product: PublicProductDetail): SpecificationRow[] {
  const formats = productFormats(product)
  const rows: SpecificationRow[] = [{ label: 'Category', value: product.category.name }]
  const type = modelTypeLabel(product.model_type)
  if (type) rows.push({ label: 'Type', value: type })
  if (product.software_used?.trim()) rows.push({ label: 'Software', value: product.software_used })
  if (formats.length) rows.push({ label: 'Formats', value: formats.join(', ') })
  for (const [label, count] of [
    ['Polygons', product.polygon_count],
    ['Vertices', product.vertex_count],
    ['Materials', product.material_count],
  ] as const) {
    if (isCount(count)) rows.push({ label, value: count.toLocaleString('en-US') })
  }
  const textureType = product.texture_type?.trim()
  if (textureType) {
    // "VRay Shader 2025, V-Ray 7Hotfix 1": two or more are shown as a list, one per line.
    const items = textureType.split(',').map((item) => item.trim()).filter(Boolean)
    const label = RENDERER_NAMES.test(textureType) ? 'Renderer' : 'Texture type'
    rows.push(items.length > 1 ? { label, value: textureType, list: items } : { label, value: textureType })
  }
  // The texture type already says PBR when it is: the row would repeat it.
  else if (product.pbr_ready) rows.push({ label: 'PBR materials', value: 'Yes' })
  if (product.texture_map_types?.length) rows.push({ label: 'Texture maps', value: product.texture_map_types.join(', ') })
  const textureFormats = [...new Set((product.packages ?? []).flatMap((item) => item.contents?.texture_formats ?? []))]
  if (textureFormats.length) rows.push({ label: 'Texture formats', value: textureFormats.join(', ') })
  if (product.license_type) {
    rows.push({ label: 'License', value: product.license_type.charAt(0).toUpperCase() + product.license_type.slice(1) })
  }
  // The Model ID is for the team, not the buyer: it is not shown.
  rows.push({ label: 'Viewer', value: product.preview_model ? 'Browser 3D' : 'Image preview' })
  return rows
}
