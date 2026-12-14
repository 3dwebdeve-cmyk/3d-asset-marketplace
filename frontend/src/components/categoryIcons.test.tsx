import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { categoryIconSvg } from '../../worker/categoryIcons'
import { CATEGORY_ICON_SLUGS, getCategoryIcon } from './categoryIcons'

describe('the Worker copy of the category icons', () => {
  // worker/categoryIcons.ts holds these icons as text for the home page the Worker draws. If this
  // fails, paste the "Received" SVG for that slug into that file.
  it.each([...CATEGORY_ICON_SLUGS, 'office-furniture', 'something-new'])('draws the %s icon as the app does', (slug) => {
    const Icon = getCategoryIcon(slug)
    expect(categoryIconSvg(slug)).toBe(renderToStaticMarkup(<Icon className="browse-category-card__icon" />))
  })
})
