import type { Plugin } from 'vite'

/** The pages the Worker draws in the app's own markup, and the tag that lists each one's stylesheets. */
const PAGES: ReadonlyArray<readonly [name: string, module: RegExp, mayBeEmpty?: boolean]> = [
  ['home-styles', /[\\/]src[\\/]pages[\\/]Products[\\/]ProductsBrowsePage\.tsx$/],
  ['product-styles', /[\\/]src[\\/]pages[\\/]Products[\\/]ProductDetailsPage\.tsx$/],
  ['models-styles', /[\\/]src[\\/]pages[\\/]Models[\\/]ModelsBrowsePage\.tsx$/],
  // The text pages (src/lib/textPages.ts). Some have no stylesheet beyond the ones every page loads.
  ['about-styles', /[\\/]src[\\/]pages[\\/]About[\\/]AboutPage\.tsx$/, true],
  ['terms-styles', /[\\/]src[\\/]pages[\\/]Legal[\\/]LegalDocumentPage\.tsx$/, true],
  ['privacy-styles', /[\\/]src[\\/]pages[\\/]Legal[\\/]LegalDocumentPage\.tsx$/, true],
  ['cookies-styles', /[\\/]src[\\/]pages[\\/]Legal[\\/]LegalDocumentPage\.tsx$/, true],
  ['refunds-styles', /[\\/]src[\\/]pages[\\/]Legal[\\/]RefundPolicyPage\.tsx$/, true],
  ['license-styles', /[\\/]src[\\/]pages[\\/]Legal[\\/]LicensePage\.tsx$/, true],
  ['faq-styles', /[\\/]src[\\/]pages[\\/]Faq[\\/]FaqPage\.tsx$/, true],
  ['contact-styles', /[\\/]src[\\/]pages[\\/]Contact[\\/]ContactPage\.tsx$/, true],
  ['custom-projects-styles', /[\\/]src[\\/]pages[\\/]CustomProjects[\\/]CustomProjectsLandingPage\.tsx$/, true],
  ['guides-styles', /[\\/]src[\\/]pages[\\/]Guides[\\/]GuidesIndexPage\.tsx$/],
  ['guide-styles', /[\\/]src[\\/]pages[\\/]Guides[\\/]GuidePage\.tsx$/],
  // The blog's pages: the Worker draws them from the blog API (worker/blogPages.ts).
  ['blog-styles', /[\\/]src[\\/]pages[\\/]Blog[\\/]BlogIndexPage\.tsx$/],
  ['blog-post-styles', /[\\/]src[\\/]pages[\\/]Blog[\\/]BlogPostPage\.tsx$/],
  ['plugins-styles', /[\\/]src[\\/]pages[\\/]Plugins[\\/]PluginsBrowsePage\.tsx$/],
  ['sales-styles', /[\\/]src[\\/]pages[\\/]Sales[\\/]SalesPage\.tsx$/],
]

type BundleChunk = {
  type: 'chunk'
  facadeModuleId: string | null
  imports: string[]
  viteMetadata?: { importedCss: Set<string> }
}

/**
 * Writes the stylesheets of the home page's and the model page's code into index.html as
 * <meta name="home-styles" content="/assets/a.css /assets/b.css"> (and product-styles,
 * models-styles).
 *
 * The app loads these only once that page's code has arrived. The Worker draws the same page
 * before that (worker/homeHero.ts, worker/productDetail.ts, worker/modelsBrowse.ts and the rest), so it links that
 * page's files to look the same from the first paint and drops the other tags (worker/seo.ts).
 * The app does not fetch a stylesheet twice: Vite skips one already linked in the page.
 */
export function pageStyles(): Plugin {
  return {
    name: 'page-styles',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html
        const chunks = Object.entries(ctx.bundle)
          .filter((entry): entry is [string, BundleChunk & (typeof entry)[1]] => entry[1].type === 'chunk')
        const byName = new Map(chunks)
        const inPage = new Set(Array.from(html.matchAll(/<link\b[^>]*\bhref="\/?([^"]+\.css)"/g), (match) => match[1]))
        const tags = PAGES.map(([name, module, mayBeEmpty]) => {
          const page = chunks.find(([, chunk]) => chunk.facadeModuleId && module.test(chunk.facadeModuleId))
          if (!page) throw new Error(`${name}: the page's chunk was not found`)
          const styles: string[] = []
          const seen = new Set<string>()
          const visit = (fileName: string) => {
            if (seen.has(fileName)) return
            seen.add(fileName)
            const chunk = byName.get(fileName) as BundleChunk | undefined
            if (!chunk) return
            chunk.imports.forEach(visit)
            for (const css of chunk.viteMetadata?.importedCss ?? []) {
              if (!inPage.has(css) && !styles.includes(css)) styles.push(css)
            }
          }
          visit(page[0])
          if (!styles.length && !mayBeEmpty) throw new Error(`${name}: the page has no stylesheets`)
          return `  <meta name="${name}" content="${styles.map((css) => `/${css}`).join(' ')}" />\n`
        })
        return html.replace('</head>', `${tags.join('')}</head>`)
      },
    },
  }
}
