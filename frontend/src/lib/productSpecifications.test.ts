import { describe, expect, it } from 'vitest'
import type { PublicProductDetail } from '../types/product'
import { productSpecifications } from './productSpecifications'

const product = {
  category: { name: 'Furniture' }, software_used: 'Blender 4.2', license_type: 'standard',
  polygon_count: 12000, vertex_count: null,
  pbr_ready: true, game_ready: true, preview_model: '',
  formats: ['blend', 'fbx', 'zip'],
  files: [{ file_format: 'zip', file_size: 2048, is_preview: false }],
} as unknown as PublicProductDetail

describe('verified model specifications', () => {
  it('uses package contents for model formats and keeps the verified geometry rows', () => {
    const rows = productSpecifications(product)
    expect(rows).toContainEqual({ label: 'Formats', value: 'BLEND, FBX' })
    expect(rows).toContainEqual({ label: 'Polygons', value: '12,000' })
    expect(rows).toContainEqual({ label: 'PBR materials', value: 'Yes' })
    expect(rows).not.toContainEqual(expect.objectContaining({ label: 'Vertices' }))
  })

  it('does not show download size or game ready rows', () => {
    const rows = productSpecifications(product)
    expect(rows).not.toContainEqual(expect.objectContaining({ label: 'Download size' }))
    expect(rows).not.toContainEqual(expect.objectContaining({ label: 'Game ready' }))
  })

  it('never shows a No row', () => {
    const rows = productSpecifications({ ...product, pbr_ready: false })
    expect(rows).not.toContainEqual(expect.objectContaining({ value: 'No' }))
    expect(rows).not.toContainEqual(expect.objectContaining({ label: 'PBR materials' }))
  })

  it('shows the type, texture type, maps and materials when the model has them', () => {
    const rows = productSpecifications({
      ...product,
      model_type: 'real_time',
      texture_type: 'VRay Shader',
      texture_map_types: ['Diffuse', 'Normal'],
      material_count: 4,
    })
    expect(rows).toContainEqual({ label: 'Type', value: 'Real-time asset' })
    expect(rows).toContainEqual({ label: 'Texture type', value: 'VRay Shader' })
    expect(rows).toContainEqual({ label: 'Texture maps', value: 'Diffuse, Normal' })
    expect(rows).toContainEqual({ label: 'Materials', value: '4' })
    // The texture type says what the PBR row would: it is not repeated.
    expect(rows).not.toContainEqual(expect.objectContaining({ label: 'PBR materials' }))
  })

  it('lists two or more texture types one per line, and never shows the Model ID', () => {
    const rows = productSpecifications({ ...product, sku: 'HOU-000054', texture_type: 'VRay Shader 2025, V-Ray 7Hotfix 1' })
    expect(rows).toContainEqual({
      label: 'Texture type', value: 'VRay Shader 2025, V-Ray 7Hotfix 1', list: ['VRay Shader 2025', 'V-Ray 7Hotfix 1'],
    })
    expect(rows).not.toContainEqual(expect.objectContaining({ label: 'Model ID' }))
  })

  it('leaves out a type it does not know and empty details', () => {
    const rows = productSpecifications({ ...product, model_type: '', texture_type: '  ', texture_map_types: [], material_count: null })
    for (const label of ['Type', 'Texture type', 'Texture maps', 'Materials']) {
      expect(rows).not.toContainEqual(expect.objectContaining({ label }))
    }
  })

  it('does not claim formats from archive extensions or preview-only files', () => {
    const rows = productSpecifications({ ...product, formats: undefined, files: [
      ...product.files, { id: 'preview', file_name: 'preview.glb', file_format: 'glb', file_size: 100, version: '1', is_preview: true },
    ] })
    expect(rows).not.toContainEqual(expect.objectContaining({ label: 'Formats' }))
    expect(rows).toContainEqual({ label: 'Viewer', value: 'Image preview' })
  })
})
