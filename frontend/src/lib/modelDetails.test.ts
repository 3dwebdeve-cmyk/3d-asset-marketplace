import { describe, expect, it } from 'vitest'

import { modelTypeCardLabel, modelTypeLabel, packageContentsText } from './modelDetails'

describe('model type labels', () => {
  it('names each type, and nothing for none or a type this page does not know', () => {
    expect(modelTypeLabel('real_time')).toBe('Real-time asset')
    expect(modelTypeCardLabel('real_time')).toBe('Real-time')
    expect(modelTypeLabel('high_poly')).toBe('High poly')
    expect(modelTypeLabel('')).toBeNull()
    expect(modelTypeLabel(undefined)).toBeNull()
    expect(modelTypeCardLabel('low_poly')).toBeNull()
  })
})

describe('packageContentsText', () => {
  it('lists model files by format, then textures with their formats, then renders', () => {
    expect(packageContentsText({ models: { MAX: 1, FBX: 2 }, textures: 14, texture_formats: ['PNG'], renders: 6 }))
      .toBe('1 MAX file · 2 FBX files · 14 textures (PNG) · 6 renders')
  })

  it('leaves out what the zip does not have', () => {
    expect(packageContentsText({ models: { GLB: 1 }, textures: 1, texture_formats: [], renders: 0 }))
      .toBe('1 GLB file · 1 texture')
  })

  it('is empty before the zip has been read, or for a zip with none of these', () => {
    expect(packageContentsText(undefined)).toBe('')
    expect(packageContentsText({})).toBe('')
    expect(packageContentsText({ models: {}, textures: 0, texture_formats: [], renders: 0 })).toBe('')
  })
})
