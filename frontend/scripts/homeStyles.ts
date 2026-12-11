import type { Plugin } from 'vite'

/** The page whose stylesheets the Worker links in its home page (worker/seo.ts). */
const HOME_PAGE_MODULE = /[\\/]src[\\/]pages[\\/]Products[\\/]ProductsBrowsePage\.tsx$/

type BundleChunk = {
  type: 'chunk'
  facadeModuleId: string | null
  imports: string[]
  viteMetadata?: { importedCss: Set<string> }
}

/**
 * Writes the stylesheets of the home page's code into index.html as
 * <meta name="home-styles" content="/assets/a.css /assets/b.css">.
 *
 * The app loads these only once the home page's code has arrived. The Worker's own home page
 * draws the same sections before that (worker/homeHero.ts, worker/homeSections.ts), so it links
 * these files to look the same from the first paint. Other pages ignore the tag. The app does
 * not fetch a stylesheet twice: Vite skips one already linked in the page.
 */
export function homeStyles(): Plugin {
  return {
    name: 'home-styles',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html
        const chunks = Object.entries(ctx.bundle)
          .filter((entry): entry is [string, BundleChunk & (typeof entry)[1]] => entry[1].type === 'chunk')
        const byName = new Map(chunks)
        const home = chunks.find(([, chunk]) => chunk.facadeModuleId && HOME_PAGE_MODULE.test(chunk.facadeModuleId))
        if (!home) throw new Error('home-styles: the home page chunk was not found')
        const inPage = new Set(Array.from(html.matchAll(/<link\b[^>]*\bhref="\/?([^"]+\.css)"/g), (match) => match[1]))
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
        visit(home[0])
        if (!styles.length) throw new Error('home-styles: the home page has no stylesheets')
        const tag = `<meta name="home-styles" content="${styles.map((css) => `/${css}`).join(' ')}" />`
        return html.replace('</head>', `  ${tag}\n</head>`)
      },
    },
  }
}
