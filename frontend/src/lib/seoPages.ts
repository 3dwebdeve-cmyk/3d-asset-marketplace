import { DEFAULT_SOCIAL_IMAGE, HOME_TITLE, HOME_DESCRIPTION, SITE_NAME, buildPageTitle } from './seo'
import { ALL_MODELS_SEO } from './categorySeo'

/**
 * Copy for public pages that are indexed by search engines. Pages import these
 * constants and the Cloudflare worker renders the same values into the HTML it serves,
 * so the first response a crawler sees matches what the page sets after it loads.
 */
export interface StaticPageSeo {
  title: string
  description: string
  keywords?: string[]
  image?: string
  imageAlt?: string
  ogTitle?: string
  ogDescription?: string
}

export const HOME_SEO: StaticPageSeo = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  ogTitle: 'AssetHive3D - Marketplace for Production-Ready 3D Models',
  ogDescription: 'Download production-ready 3D models of furniture, interiors, architecture, and plugins for Blender and Unreal Engine.',
  image: DEFAULT_SOCIAL_IMAGE,
  imageAlt: 'Sofa, armchair and coffee table in a modern interior, with the AssetHive3D name',
  keywords: [
    '3d models', 'buy 3d models', 'furniture 3d model',
    'interior 3d assets', 'blender plugins', 'architectural 3d models',
    'low poly 3d models', 'pbr models',
  ],
}

const MODELS_SEO: StaticPageSeo = {
  title: buildPageTitle(ALL_MODELS_SEO.title),
  description: ALL_MODELS_SEO.description,
  keywords: ['3D models', 'download 3D models', 'game 3D models', 'Blender models', 'Maya models'],
}

export const PLUGINS_SEO: StaticPageSeo = {
  title: buildPageTitle('Blender & Unreal Plugins and Tools'),
  description: 'Browse plugins and tools for Blender and Unreal to speed up your 3D workflow. Secure checkout and instant download after purchase.',
  keywords: ['3D plugins', 'Blender plugins', 'Unreal Engine plugins', '3D software add-ons'],
}

export const CATEGORIES_SEO: StaticPageSeo = {
  title: buildPageTitle('3D Model Categories: Furniture & Interiors'),
  description: 'Browse 3D model categories: furniture, interior, household, lighting, plants, products and more. Secure checkout and instant download after purchase.',
}

export const ABOUT_SEO: StaticPageSeo = {
  title: `About the Studio | ${SITE_NAME}`,
  description:
    'About AssetHive3D: a marketplace for furniture and interior 3D models and Blender and Unreal plugins, plus custom 3D modeling, texturing and rendering.',
}

export const CONTACT_SEO: StaticPageSeo = {
  title: `Contact Us | ${SITE_NAME}`,
  description:
    'Contact AssetHive3D about an order, a download, a refund, a complaint or a question. We usually respond within 24 hours.',
}

export const CUSTOM_PROJECTS_SEO: StaticPageSeo = {
  title: `Custom 3D Modeling, Rendering & Animation | ${SITE_NAME}`,
  description:
    'Request custom 3D modeling, product renders, animation, packaging design and furniture visualization. Select your services and send a project enquiry.',
  keywords: [
    'custom 3D modeling', '3D rendering services', 'product visualization',
    '3D product animation', 'furniture visualization', '3D packaging design',
    'lifestyle renders', 'marketplace product images',
  ],
  image: '/images/CUSTOM%20PROJECTS.webp',
  imageAlt: 'Custom 3D project services from AssetHive3D',
}

const TERMS_SEO: StaticPageSeo = {
  title: `Terms of Service | ${SITE_NAME}`,
  description: `Terms of Service for buying 3D models, plugins, and custom project work on ${SITE_NAME}.`,
}

const PRIVACY_SEO: StaticPageSeo = {
  title: `Privacy Policy | ${SITE_NAME}`,
  description: `How ${SITE_NAME} collects, uses and protects your account and order information, how long it is kept, and how to download your data or delete your account.`,
}

const COOKIES_SEO: StaticPageSeo = {
  title: `Cookie Policy | ${SITE_NAME}`,
  description: `Which cookies and browser storage ${SITE_NAME} uses, why, and how to control them.`,
}

const REFUNDS_SEO: StaticPageSeo = {
  title: `Refund Policy | ${SITE_NAME}`,
  description: `When ${SITE_NAME} refunds 3D model, plugin, and custom project purchases, and how to ask for one.`,
}

export const LICENSE_SEO: StaticPageSeo = {
  title: `License | ${SITE_NAME}`,
  description: `What you may do with the 3D models and plugins you buy or download from ${SITE_NAME}: the Standard, Extended and Editorial licenses and the plugin licenses.`,
}

export const FAQ_SEO: StaticPageSeo = {
  title: `3D Model FAQs & Help Center | ${SITE_NAME}`,
  description: `Find answers about buying and downloading 3D models, file formats, software compatibility, licensing, refunds and custom 3D services at ${SITE_NAME}.`,
}

/** The FAQ page's short name, in its breadcrumbs; the footer link says the same. */
export const FAQ_BREADCRUMB = 'Help & FAQ'

/** /sales: indexable only while a sale runs, so it stays out of STATIC_PAGE_SEO and the sitemap.
 * The page (SalesPage.tsx) and the Worker (worker/salesPage.ts) both use it. */
export const SALES_SEO: StaticPageSeo = {
  title: buildPageTitle('Models on sale'),
  description: '3D models on sale now: sale prices on each model while the sale runs.',
}

/** Indexable public routes, keyed by pathname. Used for SSR head tags and the sitemap. */
export const STATIC_PAGE_SEO: Readonly<Record<string, StaticPageSeo>> = {
  '/': HOME_SEO,
  '/3d-models': MODELS_SEO,
  '/plugins': PLUGINS_SEO,
  '/categories': CATEGORIES_SEO,
  '/site-map': {
    title: `Site Map | ${SITE_NAME}`,
    description: 'Explore AssetHive3D pages, 3D model categories, guides, policies and the current 3D model catalogue.',
  },
  '/about': ABOUT_SEO,
  '/contact': CONTACT_SEO,
  '/custom-projects': CUSTOM_PROJECTS_SEO,
  '/terms': TERMS_SEO,
  '/privacy': PRIVACY_SEO,
  '/cookies': COOKIES_SEO,
  '/refunds': REFUNDS_SEO,
  '/license': LICENSE_SEO,
  '/faq': FAQ_SEO,
}
