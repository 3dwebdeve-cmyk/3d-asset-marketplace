/**
 * The blog: every post lives in this file. The app's blog pages, the Worker's first HTML, the blog
 * sitemap (/blog-sitemap.xml) and the RSS feed (/blog/feed.xml) all read this one list, so a new
 * post is one change here and a frontend deploy.
 *
 * Writing a post:
 * - Text may hold **bold** words and [links](/path) to the site's own pages. Nothing else is
 *   markup, and blog.test.ts checks every link against the app's pages.
 * - Say only what is true of the site today; the FAQ and the policy pages are the source.
 * - The cover is one of our own model renders, credited with a link to the model.
 * - The build's config loads this file too (src/lib/textPages.ts), so it imports nothing.
 */

export interface BlogSection {
  heading: string
  paragraphs?: string[]
  /** Short points, shown as a bulleted list after the paragraphs. */
  list?: string[]
  /** Numbered steps, shown after the paragraphs. */
  steps?: string[]
  /** Paragraphs after the list or the steps. */
  after?: string[]
}

export interface BlogLink {
  label: string
  path: string
}

export interface BlogCover {
  /** The model the render belongs to; the cover links to its page. */
  modelSlug: string
  modelName: string
  /** The render on media.assethive3d.com. Screens get a resized copy (src/lib/pictureCopies.ts). */
  src: string
  alt: string
}

export type BlogCategorySlug = 'news' | 'tutorials' | 'industry-and-trends' | 'behind-the-models'

export interface BlogCategory {
  slug: BlogCategorySlug
  name: string
  /** Meta description of the category page, about 150 characters. */
  description: string
}

export interface BlogPost {
  slug: string
  category: BlogCategorySlug
  /** Page title without the brand suffix; at most 52 characters so it is never cut. */
  title: string
  /** The page's single h1. */
  h1: string
  /** Meta description and the summary on the blog's lists, about 150 characters. */
  description: string
  /** Visible opening paragraphs; the first answers the post's question. */
  intro: string[]
  sections: BlogSection[]
  /** The links at the end of the post: what to do next. */
  actions: BlogLink[]
  cover: BlogCover
  /** ISO dates. */
  published: string
  updated: string
}

export const BLOG_PATH = '/blog'
export const BLOG_FEED_PATH = '/blog/feed.xml'
export const BLOG_SITEMAP_PATH = '/blog-sitemap.xml'
export const BLOG_AUTHOR = 'AssetHive3D Team'

export const BLOG_SEO = {
  title: 'AssetHive3D Blog: 3D Model Tips, Guides & News',
  h1: 'AssetHive3D Blog',
  description:
    'News, tutorials and tips from AssetHive3D: how our 3D model marketplace works, what to check before you buy a model, and how custom 3D work is made.',
  intro:
    'News from AssetHive3D, step-by-step tutorials and practical tips for buying and using 3D models, plugins and custom 3D work.',
} as const

export const BLOG_CATEGORIES: readonly BlogCategory[] = [
  {
    slug: 'news',
    name: 'AssetHive3D News',
    description: 'News from AssetHive3D: what the marketplace offers, new features and changes to how buying, downloading and licensing 3D models work.',
  },
  {
    slug: 'tutorials',
    name: 'Tutorials',
    description: 'Step-by-step tutorials for buying, downloading and using 3D models: choosing files, checking a model before you buy and keeping your licence.',
  },
  {
    slug: 'industry-and-trends',
    name: 'Industry and Trends',
    description: 'Articles on the 3D industry and its trends: how 3D models are used in visualization, games, AR and product design, and what is changing.',
  },
  {
    slug: 'behind-the-models',
    name: 'Behind the Models',
    description: 'How AssetHive3D makes 3D models, textures, renders and plugins, including custom work made to a brief for your own project.',
  },
]

const MEDIA = 'https://media.assethive3d.com/models'

export const BLOG_POSTS: readonly BlogPost[] = [
  {
    slug: 'what-is-assethive3d',
    category: 'news',
    title: 'What Is AssetHive3D? 3D Model Marketplace Explained',
    h1: 'What is AssetHive3D? 3D models, plugins and custom 3D work in one place',
    description:
      'AssetHive3D sells ready-made 3D models and plugins and makes custom 3D work. See what we offer, how packages work and how licensing works.',
    intro: [
      'AssetHive3D is an online marketplace for 3D artists, designers, game developers and studios. It does three things: it sells ready-made 3D models, it offers plugins and tools that speed up 3D work, and it makes custom 3D models, textures, renders and plugins when nothing ready-made fits.',
    ],
    sections: [
      {
        heading: 'Ready-made 3D models',
        paragraphs: [
          'Our [3D models](/3d-models) catalog covers furniture, interiors, lighting, plants and more, sorted into [categories](/categories) so you can find what your scene needs. Every model page shows rendered images, and many models also have an interactive 3D or 360° preview, so you can check a model from every side before you buy.',
        ],
      },
      {
        heading: 'Pay only for the files you need',
        paragraphs: [
          'Many models come in packages instead of one large download: With Light Rig, Without Light Rig, GLB Only, 3ds Max and With Environment. Each model page shows only the packages that model has. For each one it lists exactly what the zip contains: the model files and their formats, how many textures there are and their image formats, and any renders.',
          'If you want everything, **All variations** gives you every package of the model, including the Whole File, at a discount.',
        ],
      },
      {
        heading: 'Plugins and tools',
        paragraphs: [
          'Our [plugins](/plugins) section has Blender and Unreal plugins and tools that save time in everyday 3D work. Each plugin page lists the software it supports.',
        ],
      },
      {
        heading: 'Custom 3D work',
        paragraphs: [
          'Can’t find the right model? On [Custom Projects](/custom-projects) you can ask for a custom 3D model, custom texturing, custom rendering or a custom plugin. Send a short brief with your reference files, and we reply by email with a quotation.',
        ],
      },
      {
        heading: 'Clear licences',
        paragraphs: [
          'Every model page shows its licence. With the Standard or Extended License you can use models in commercial work: renders, animations, films, advertising, websites, presentations and product, architectural or interior visualization. You can also use them in games, apps, AR and VR, as long as the files cannot be extracted from the finished product.',
          'Models with the Editorial License are only for news, education and reviews. Full details are on our [License page](/license).',
        ],
      },
      {
        heading: 'Safe checkout and fast downloads',
        paragraphs: [
          'Payments go through Stripe, so your card details never reach our servers. Your download starts on the payment confirmation page, and your purchases stay in your dashboard. You can download them as often as you need for 10 hours after payment. Free models download without an account.',
        ],
      },
    ],
    actions: [
      { label: 'Browse 3D models', path: '/3d-models' },
      { label: 'See plugins', path: '/plugins' },
      { label: 'Request custom work', path: '/custom-projects' },
    ],
    cover: {
      modelSlug: 'modern-chandelier-light',
      modelName: 'Modern Chandelier Light',
      src: `${MEDIA}/LIG-000035/render_LIG-000035_01.png?v=f9cc249de7c6`,
      alt: 'Render of the Modern Chandelier Light 3D model',
    },
    published: '2026-12-17',
    updated: '2026-12-17',
  },
  {
    slug: 'how-to-buy-and-download-3d-models',
    category: 'tutorials',
    title: 'How to Buy and Download a 3D Model on AssetHive3D',
    h1: 'How to buy and download a 3D model on AssetHive3D (step by step)',
    description:
      'A step-by-step guide to buying a 3D model on AssetHive3D: choose a package, pay with Stripe, download your files and get your licence certificate.',
    intro: [
      'Buying a 3D model on AssetHive3D takes a few minutes. Here is the whole process, from finding a model to keeping your licence safe.',
    ],
    sections: [
      {
        heading: '1. Create your account',
        paragraphs: [
          'Sign up with your email address or Google account, then confirm your email address. You need an account to buy premium models. Free models download without one.',
        ],
      },
      {
        heading: '2. Find your model',
        paragraphs: [
          'Browse [3D models](/3d-models) or a [category](/categories). On the model page, look at the renders and, if there is one, turn the 3D or 360° preview. Check the software the model was made in and its licence type.',
        ],
      },
      {
        heading: '3. Choose a package',
        paragraphs: [
          'Each package lists what its zip contains: file formats, textures and renders. Pick only what you need, for example GLB Only for a web viewer or 3ds Max for a 3ds Max scene. Pick **All variations** to get everything at a discount.',
        ],
      },
      {
        heading: '4. Pay securely',
        paragraphs: [
          'Add the package to your cart and check out. Stripe handles the payment, and all prices are in US dollars. We email you a receipt.',
        ],
      },
      {
        heading: '5. Download straight away',
        paragraphs: [
          'Your download starts on the payment confirmation page, and every purchase stays in Dashboard → Downloads. You can download as often as you need for **10 hours after payment**, so save your files right away.',
          'Each download link works only for a short time. If one stops working, start the download again from your dashboard.',
        ],
      },
      {
        heading: '6. Keep your licence and invoice',
        paragraphs: [
          'Open your order in Dashboard → Orders to download a PDF invoice and your licence certificate. The certificate shows your licence ID and a link anyone can open to check that it is active. Your licence never expires.',
        ],
      },
      {
        heading: 'Something wrong with the files?',
        paragraphs: [
          'We refund within 14 days if the files are faulty, clearly differ from the listing, were bought twice by mistake, or could not be downloaded because of a fault on our side. [Contact us](/contact) with your order number, and see our [Refund Policy](/refunds).',
        ],
      },
    ],
    actions: [
      { label: 'Browse 3D models', path: '/3d-models' },
      { label: 'Read the FAQ', path: '/faq' },
    ],
    cover: {
      modelSlug: 'bookshelf',
      modelName: 'Bookshelf',
      src: `${MEDIA}/FUR-000044/render_FUR-000044_01.png?v=15a584edcab9`,
      alt: 'Render of the Bookshelf 3D model',
    },
    published: '2026-12-17',
    updated: '2026-12-17',
  },
  {
    slug: 'what-to-check-before-buying-a-3d-model',
    category: 'tutorials',
    title: '6 Things to Check Before You Buy a 3D Model',
    h1: '6 things to check before you buy a 3D model',
    description:
      'Before you buy a 3D model, check the file format, software, textures, polygon count, licence and preview. A short checklist that saves time and money.',
    intro: [
      'A 3D model that doesn’t fit your project costs you time as well as money. Check these six things before you buy, on AssetHive3D or anywhere else.',
    ],
    sections: [
      {
        heading: '1. The file format',
        paragraphs: [
          'GLB is best for the web, AR and quick previews. FBX moves models between programs and game engines. A native scene, such as a 3ds Max file, keeps the full setup but needs that program. Read our guide [GLB vs FBX vs OBJ](/guides/glb-vs-fbx-vs-obj).',
        ],
      },
      {
        heading: '2. The software it was made in',
        paragraphs: [
          'A model made in 3ds Max opens best in 3ds Max. If you use Blender, choose a format Blender reads well, such as GLB or FBX. See [how to import a 3D model into Blender](/guides/import-3d-model-into-blender).',
        ],
      },
      {
        heading: '3. Textures and materials',
        paragraphs: [
          'Check how many textures there are, their size and their format, and whether they are PBR. Missing or low-resolution textures are the most common surprise. Read [PBR textures explained](/guides/pbr-textures-explained).',
        ],
      },
      {
        heading: '4. Polygon count',
        paragraphs: [
          'High-poly models look great in still renders but can slow down games and AR. Low-poly models are made for real-time use. Read [low poly vs high poly](/guides/low-poly-vs-high-poly-3d-models).',
        ],
      },
      {
        heading: '5. The licence',
        paragraphs: [
          'Make sure the licence allows your use. Advertising, client work and games usually need a commercial licence, and editorial licences forbid advertising. Never assume a model is free to resell or share.',
        ],
      },
      {
        heading: '6. The preview',
        paragraphs: [
          'Look at the renders, and turn the 3D preview if there is one. Check the parts that matter in your scene, such as the back, the underside and close-up detail.',
        ],
      },
      {
        heading: 'Checking a model on AssetHive3D',
        paragraphs: [
          'Each model page lists the software, the licence and, for every package, the exact files, formats, texture count and renders, so you can check all six before you pay.',
        ],
      },
    ],
    actions: [
      { label: 'Browse 3D models', path: '/3d-models' },
      { label: 'All 3D model guides', path: '/guides' },
    ],
    cover: {
      modelSlug: 'black-tool-set',
      modelName: 'Black Tool Set',
      src: `${MEDIA}/TOO-000039/render_TOO-000039_01.png?v=45a29bdbc36f`,
      alt: 'Render of the Black Tool Set 3D model',
    },
    published: '2026-12-17',
    updated: '2026-12-17',
  },
  {
    slug: 'custom-3d-modeling-service',
    category: 'behind-the-models',
    title: 'Custom 3D Models, Textures, Renders and Plugins',
    h1: 'Can’t find the right 3D model? How our custom 3D service works',
    description:
      'Need a 3D model that doesn’t exist yet? AssetHive3D makes custom 3D models, textures, renders and plugins. Here’s how to send a brief and get a quote.',
    intro: [
      'Sometimes the model you need doesn’t exist yet: a client’s own product, a particular piece of furniture, or a tool your workflow is missing. That’s what our custom service is for.',
    ],
    sections: [
      {
        heading: 'What we make',
        list: [
          '**Custom 3D models:** products, furniture, interiors and other objects, made for your project.',
          '**Custom texturing:** new materials and textures for your own models.',
          '**Custom rendering:** product renders and architectural visualization.',
          '**Custom plugins:** tools for your 3D workflow.',
        ],
      },
      {
        heading: 'How to ask',
        steps: [
          'Go to [Custom Projects](/custom-projects) and choose a service.',
          'Fill in the brief: what you need, what it’s for and when you need it.',
          'Attach up to 10 reference files (10 MB in total). Images, PDF, 3D, CAD and ZIP files are all accepted.',
          'We reply by email with a quotation. Its terms cover payment, delivery and refunds.',
        ],
      },
      {
        heading: 'Tips for a good brief',
        paragraphs: [
          'Send photos or drawings from several angles, real measurements, and the file format and software you’ll use. Say whether the model is for renders or for real-time use, such as games or AR. The clearer the brief, the more accurate the quote.',
        ],
      },
      {
        heading: 'Want a change to one of our models?',
        paragraphs: [
          'Many model pages have a “Customise” option, so you can ask for a changed version of a model you like.',
        ],
      },
    ],
    actions: [
      { label: 'Send a custom project brief', path: '/custom-projects' },
      { label: 'Browse ready-made models', path: '/3d-models' },
    ],
    cover: {
      modelSlug: 'black-running-shoe-with-pink-accents',
      modelName: 'Black Running Shoe with Pink Accents',
      src: `${MEDIA}/PRO-000026/render_PRO-000026_01.jpg?v=bf4a32d01330`,
      alt: 'Render of the Black Running Shoe with Pink Accents 3D model',
    },
    published: '2026-12-17',
    updated: '2026-12-17',
  },
]

/** Newest first; posts from the same day keep their order in BLOG_POSTS. */
export function sortedBlogPosts(posts: readonly BlogPost[] = BLOG_POSTS): BlogPost[] {
  return [...posts].sort((a, b) => b.published.localeCompare(a.published))
}

export function getBlogPost(slug: string): BlogPost | undefined {
  const lower = slug.toLowerCase()
  return BLOG_POSTS.find((post) => post.slug === lower)
}

export function getBlogCategory(slug: string): BlogCategory | undefined {
  const lower = slug.toLowerCase()
  return BLOG_CATEGORIES.find((category) => category.slug === lower)
}

export function blogPostPath(slug: string): string {
  return `${BLOG_PATH}/${slug}`
}

export function blogCategoryPath(slug: string): string {
  return `${BLOG_PATH}/category/${slug}`
}

export function postsInCategory(slug: BlogCategorySlug): BlogPost[] {
  return sortedBlogPosts().filter((post) => post.category === slug)
}

/** Categories that have at least one post: the others are not linked. */
export function categoriesWithPosts(): BlogCategory[] {
  return BLOG_CATEGORIES.filter((category) => BLOG_POSTS.some((post) => post.category === category.slug))
}

/**
 * A category page with only a post or two is a thin list of links: it stays out of search (noindex,
 * and off the blog sitemap) until it has this many posts. Visitors can still open it.
 */
export const BLOG_CATEGORY_INDEX_MIN = 3

export function isBlogCategoryIndexable(slug: BlogCategorySlug): boolean {
  return BLOG_POSTS.filter((post) => post.category === slug).length >= BLOG_CATEGORY_INDEX_MIN
}

/** Up to ``limit`` other posts: the same category first, then the newest. */
export function relatedBlogPosts(post: BlogPost, limit = 3): BlogPost[] {
  const others = sortedBlogPosts().filter((item) => item.slug !== post.slug)
  return [
    ...others.filter((item) => item.category === post.category),
    ...others.filter((item) => item.category !== post.category),
  ].slice(0, limit)
}

/** A piece of a post's text: plain, **bold**, or a [link](/path). */
export type InlinePart =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'link'; text: string; path: string }

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g

export function parseInline(source: string): InlinePart[] {
  const parts: InlinePart[] = []
  let last = 0
  for (const match of source.matchAll(INLINE)) {
    const start = match.index ?? 0
    if (start > last) parts.push({ kind: 'text', text: source.slice(last, start) })
    if (match[1] !== undefined) parts.push({ kind: 'bold', text: match[1] })
    else parts.push({ kind: 'link', text: match[2], path: match[3] })
    last = start + match[0].length
  }
  if (last < source.length) parts.push({ kind: 'text', text: source.slice(last) })
  return parts
}

/** The id a section's heading gets, for the "In this post" links. */
export function sectionId(heading: string): string {
  return plainInline(heading).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

/** The words a reader sees, without the markup. */
export function plainInline(source: string): string {
  return parseInline(source).map((part) => part.text).join('')
}

/** Every piece of text in a post, in reading order. */
export function blogPostTexts(post: BlogPost): string[] {
  return [
    ...post.intro,
    ...post.sections.flatMap((section) => [
      section.heading,
      ...(section.paragraphs ?? []),
      ...(section.list ?? []),
      ...(section.steps ?? []),
      ...(section.after ?? []),
    ]),
  ]
}

export function blogWordCount(post: BlogPost): number {
  return blogPostTexts(post).map(plainInline).join(' ').split(/\s+/).filter(Boolean).length
}

/** Minutes, at about 200 words a minute. */
export function blogReadingMinutes(post: BlogPost): number {
  return Math.max(1, Math.round(blogWordCount(post) / 200))
}

/** "17 December 2026", the same everywhere and in every time zone. */
export function formatBlogDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${day} ${months[month - 1]} ${year}`
}
