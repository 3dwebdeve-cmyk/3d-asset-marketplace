/**
 * A blog post's text, as the SEO console stores it (backend seo/blog.py checks it on save):
 *
 *   ## Heading            ### Smaller heading
 *   - a point             1. a step
 *   ![alt text](https://...)          a picture, on a line of its own
 *   **bold**   [a link](/page-on-this-site)   [a link](https://another.site)
 *
 * Blank lines separate paragraphs. Nothing else is markup, so a post can never put HTML on a
 * page. The app (pages/Blog), the Worker (worker/blogPages.ts) and the console's live preview
 * all read the text with these functions, so they show the same thing.
 */

export type BlogInline =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'link'; text: string; href: string; external: boolean }

export type BlogBlock =
  | { kind: 'heading'; level: 2 | 3; text: string; id: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'image'; alt: string; src: string }

export interface BlogSection {
  heading: string
  id: string
  blocks: BlogBlock[]
}

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
const IMAGE_LINE = /^!\[([^\]]*)\]\((\S+)\)$/
const HEADING = /^(#{2,3}) (.+)$/
const BULLET = /^- (.*)$/
const STEP = /^\d+\. (.*)$/

/** A link the site may show: a page of this site, or a full https:// address. */
export function safeHref(target: string): { href: string; external: boolean } | undefined {
  if (target.startsWith('/') && !target.startsWith('//') && !target.includes('\\')) return { href: target, external: false }
  if (/^https:\/\/[^/\s@]+/i.test(target)) return { href: target, external: true }
  return undefined
}

function safePicture(src: string): boolean {
  return /^https:\/\/[^/\s@]+\//i.test(src)
}

export function parseInline(source: string): BlogInline[] {
  const parts: BlogInline[] = []
  let last = 0
  for (const match of source.matchAll(INLINE)) {
    const start = match.index ?? 0
    if (start > last) parts.push({ kind: 'text', text: source.slice(last, start) })
    if (match[1] !== undefined) {
      parts.push({ kind: 'bold', text: match[1] })
    } else {
      const target = safeHref(match[3])
      parts.push(target ? { kind: 'link', text: match[2], ...target } : { kind: 'text', text: match[2] })
    }
    last = start + match[0].length
  }
  if (last < source.length) parts.push({ kind: 'text', text: source.slice(last) })
  return parts
}

/** The words a reader sees, without the markup. */
export function plainInline(source: string): string {
  return parseInline(source).map((part) => part.text).join('')
}

/** The id a heading gets, for the "In this post" links. */
export function sectionId(heading: string): string {
  return plainInline(heading).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'
}

export function parseBlogBody(body: string): BlogBlock[] {
  const blocks: BlogBlock[] = []
  const ids = new Map<string, number>()
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | undefined

  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
    if (list) blocks.push({ kind: 'list', ...list })
    paragraph = []
    list = undefined
  }

  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line) {
      flush()
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      flush()
      const text = heading[2].trim()
      const base = sectionId(text)
      const seen = ids.get(base) ?? 0
      ids.set(base, seen + 1)
      blocks.push({ kind: 'heading', level: heading[1].length as 2 | 3, text, id: seen ? `${base}-${seen + 1}` : base })
      continue
    }
    const image = IMAGE_LINE.exec(line)
    if (image) {
      flush()
      if (safePicture(image[2]) && image[1].trim()) blocks.push({ kind: 'image', alt: image[1].trim(), src: image[2] })
      continue
    }
    const bullet = BULLET.exec(line)
    const step = bullet ? null : STEP.exec(line)
    if (bullet || step) {
      const ordered = Boolean(step)
      if (paragraph.length || (list && list.ordered !== ordered)) flush()
      list ??= { ordered, items: [] }
      list.items.push(((bullet ?? step) as RegExpExecArray)[1].trim())
      continue
    }
    if (list) flush()
    paragraph.push(line)
  }
  flush()
  return blocks
}

/** The paragraphs before the first main heading, and each main heading with what follows it. */
export function blogSections(blocks: readonly BlogBlock[]): { intro: BlogBlock[]; sections: BlogSection[] } {
  const intro: BlogBlock[] = []
  const sections: BlogSection[] = []
  for (const block of blocks) {
    if (block.kind === 'heading' && block.level === 2) {
      sections.push({ heading: block.text, id: block.id, blocks: [] })
    } else if (sections.length) {
      sections[sections.length - 1].blocks.push(block)
    } else {
      intro.push(block)
    }
  }
  return { intro, sections }
}

/** Every piece of text a reader sees, in reading order (pictures left out). */
export function blogBodyTexts(blocks: readonly BlogBlock[]): string[] {
  return blocks.flatMap((block) => {
    if (block.kind === 'heading' || block.kind === 'paragraph') return [block.text]
    if (block.kind === 'list') return block.items
    return []
  })
}

/** Words, as the backend counts them (seo.blog.word_count). */
export function blogWordCount(body: string): number {
  return blogBodyTexts(parseBlogBody(body)).map(plainInline).join(' ').split(/\s+/).filter(Boolean).length
}

/** Minutes at about 200 words a minute, at least 1. */
export function blogReadingMinutes(words: number): number {
  return Math.max(1, Math.round(words / 200))
}
