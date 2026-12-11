/** Shared by the visible homepage and its first HTML response. */
export const HOME_HEADING = 'Furniture & interior 3D models for visualization and design'

/** The three links under the home hero. */
export interface BrowseService {
  title: string
  description: string
  path: string
  buttonText: string
  iconSrc: string
  iconWidth: number
  iconHeight: number
}

export const BROWSE_SERVICES: readonly BrowseService[] = [
  {
    title: '3D Models',
    description: 'Browse production-ready 3D models of furniture, interiors, lighting, plants and more.',
    path: '/3d-models',
    buttonText: 'Shop 3D Models',
    iconSrc: '/images/home/icon-3d-models.webp',
    iconWidth: 489,
    iconHeight: 450,
  },
  {
    title: 'Plugins & Tools',
    description: 'Speed up your 3D workflow with Blender and Unreal plugins and tools.',
    path: '/plugins',
    buttonText: 'Explore Plugins',
    iconSrc: '/images/home/icon-plugins.webp',
    iconWidth: 476,
    iconHeight: 535,
  },
  {
    title: 'Inquiry Portal',
    description: 'Need a custom 3D model, texture or render? Send your brief and our team will reply.',
    path: '/custom-projects',
    buttonText: 'Submit an Inquiry',
    iconSrc: '/images/home/icon-inquiry.webp',
    iconWidth: 483,
    iconHeight: 464,
  },
]

const CATEGORY_DISPLAY_ORDER = [
  'furniture', 'products', 'toys', 'electronics', 'food-drink', 'character',
  'industrial', '3d-printing', 'assets-props', 'interactive-webar',
  'architectural-3d-models', 'interior-3d-models',
]

/** The home page's "Trending Categories": the display order above first, at most 12. */
export function homeTrendingCategories<T extends { slug: string }>(categories: readonly T[]): T[] {
  const rank = (slug: string) => {
    const index = CATEGORY_DISPLAY_ORDER.indexOf(slug.trim().toLowerCase())
    return index === -1 ? CATEGORY_DISPLAY_ORDER.length : index
  }
  return [...categories].sort((a, b) => rank(a.slug) - rank(b.slug)).slice(0, 12)
}
