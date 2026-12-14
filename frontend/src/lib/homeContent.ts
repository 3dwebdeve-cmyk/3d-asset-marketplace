/** Shared by the visible homepage and its first HTML response. */
export const HOME_HEADING = 'Furniture & interior 3D models for visualization and design'

/** How many of the newest models and plugins each home rail shows (the Worker asks for the same). */
export const HOME_RAIL_SIZE = 6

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

/**
 * The cards an auto-scrolling home rail shows: the items repeated (at least twice, at least 8
 * cards) so the loop looks endless; cycle 0 is the real list, the rest are copies.
 */
export function railDisplayItems<T extends { id: string }>(items: readonly T[]) {
  if (items.length <= 1) {
    return items.map((item) => ({ item, cycle: 0, key: item.id }))
  }
  const minTarget = 8
  const repetitions = Math.max(2, Math.ceil(minTarget / items.length))
  const list: { item: T; cycle: number; key: string }[] = []
  for (let cycle = 0; cycle < repetitions; cycle++) {
    for (const item of items) {
      list.push({
        item,
        cycle,
        key: cycle === 0 ? item.id : `${item.id}-cycle-${cycle}`,
      })
    }
  }
  return list
}

/** "What we offer" at the end of the home page. */
export const OFFER_SERVICES = [
  {
    title: 'Custom 3D Model',
    cta: 'Get Custom Model',
    icon: 'cube',
    image: '/images/custom-3Dmodel.webp',
    imageWidth: 1536,
    imageHeight: 1024,
    summary: 'Custom 3D models for furniture, products and interiors, built precisely for your project.',
    points: [
      'Furniture, product & game-ready models',
      'Interiors, props & environments',
      'Clean & optimized topology',
      'Fully customized designs',
    ],
  },
  {
    title: 'Custom Plugin',
    cta: 'Get Custom Plugin',
    icon: 'plugin',
    image: '/images/custom-plugin.webp',
    imageWidth: 1536,
    imageHeight: 1024,
    summary: 'Powerful Blender add-ons and tools to supercharge your workflow.',
    points: [
      'Custom Blender add-ons',
      'Workflow automation',
      'Time-saving tools',
      'Seamless integration',
    ],
  },
  {
    title: 'Custom Texturing',
    cta: 'Get Custom Texture',
    icon: 'pencil',
    image: '/images/custom-texture.webp',
    imageWidth: 1254,
    imageHeight: 1254,
    summary: 'Realistic and stylized textures that bring your 3D models to life.',
    points: [
      'PBR & stylized texturing',
      'Custom material creation',
      'UV mapping & optimization',
      'Game-ready textures',
    ],
  },
  {
    title: 'Custom Rendering',
    cta: 'Get Custom Render',
    icon: 'camera',
    image: '/images/custom-render.webp',
    imageWidth: 1717,
    imageHeight: 916,
    summary: 'High-quality renders with perfect lighting, composition and detail.',
    points: [
      'Photorealistic renders',
      'Custom lighting & setup',
      'Camera composition',
      'High-resolution output',
    ],
  },
] as const

export type OfferIconName = (typeof OFFER_SERVICES)[number]['icon']
