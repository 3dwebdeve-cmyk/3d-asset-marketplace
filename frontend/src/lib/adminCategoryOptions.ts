import { listAdminCategories } from '../api/categoriesApi'
import type { AdminCategory, PaginatedAdminCategories } from '../types/category'

const PAGE_SIZE = 100
// A safety stop; 20 pages is 2,000 categories.
const MAX_PAGES = 20

/**
 * The categories an administrator can file a model under or look for one in: the live ones and
 * the ones an upload created that wait for approval. Every page is loaded, so a long list never
 * loses its end. Used by the category dropdowns and folders in the console.
 */
export async function loadSelectableAdminCategories(): Promise<PaginatedAdminCategories> {
  const results: AdminCategory[] = []
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = await listAdminCategories({ selectable: true, page_size: PAGE_SIZE, page })
    results.push(...batch.results)
    if (!batch.next || batch.results.length === 0) break
  }
  return { count: results.length, next: null, previous: null, results }
}

/** The name for a dropdown option, marked while an upload's new category waits for approval. */
export function adminCategoryLabel(category: Pick<AdminCategory, 'name' | 'pending_approval'>): string {
  return category.pending_approval ? `${category.name} (waiting for approval)` : category.name
}
