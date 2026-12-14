import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listAdminCategories } from '../api/categoriesApi'
import type { AdminCategory } from '../types/category'
import { adminCategoryLabel, loadSelectableAdminCategories } from './adminCategoryOptions'

vi.mock('../api/categoriesApi', () => ({ listAdminCategories: vi.fn() }))

function category(id: string, pending = false): AdminCategory {
  return {
    id, name: `Category ${id}`, slug: `category-${id}`, description: '', image: '', parent: null,
    is_active: !pending, code: null, pending_approval: pending, created_by_import: pending,
    created_from_batch: '', rejected_at: null, product_count: 0, created_at: '', updated_at: '',
  }
}

describe('loadSelectableAdminCategories', () => {
  beforeEach(() => vi.mocked(listAdminCategories).mockReset())

  it('asks for the selectable categories and follows every page', async () => {
    vi.mocked(listAdminCategories)
      .mockResolvedValueOnce({ count: 3, next: 'page-2', previous: null, results: [category('1'), category('2')] })
      .mockResolvedValueOnce({ count: 3, next: null, previous: 'page-1', results: [category('3', true)] })

    const all = await loadSelectableAdminCategories()

    expect(all.results.map((item) => item.id)).toEqual(['1', '2', '3'])
    expect(all.count).toBe(3)
    expect(listAdminCategories).toHaveBeenNthCalledWith(1, { selectable: true, page_size: 100, page: 1 })
    expect(listAdminCategories).toHaveBeenNthCalledWith(2, { selectable: true, page_size: 100, page: 2 })
  })

  it('stops when a page comes back empty, even if it names a next page', async () => {
    vi.mocked(listAdminCategories).mockResolvedValue({ count: 0, next: 'more', previous: null, results: [] })

    const all = await loadSelectableAdminCategories()

    expect(all.results).toEqual([])
    expect(listAdminCategories).toHaveBeenCalledTimes(1)
  })
})

describe('adminCategoryLabel', () => {
  it('marks a category that waits for approval', () => {
    expect(adminCategoryLabel(category('1', true))).toBe('Category 1 (waiting for approval)')
    expect(adminCategoryLabel(category('2'))).toBe('Category 2')
  })
})
