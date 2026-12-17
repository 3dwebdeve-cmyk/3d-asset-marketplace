import type { Plugin } from 'vite'

/** The app's code, which src/main.tsx loads only once the server's page is on view. */
const APP_MODULE = /[\\/]src[\\/]AppStart\.tsx$/

type BundleChunk = {
  type: 'chunk'
  fileName: string
  facadeModuleId: string | null
  imports: string[]
  viteMetadata?: { importedCss: Set<string> }
}

/**
 * Lists the app's files in index.html: its stylesheets as ordinary render-blocking links, and its
 * scripts as <link rel="modulepreload">. src/main.tsx imports the app later on purpose (see
 * src/lib/firstScreen.ts), but its files must still arrive from the start:
 * - the stylesheets style the server's copy of the page, which is drawn before the app starts;
 *   without them here the build would load them only with the app, after the first paint;
 * - the scripts are then ready the moment main.tsx asks for them. A modulepreload downloads and
 *   prepares a script without running it.
 * Vite does not fetch a stylesheet or script twice: it skips one already linked in the page.
 *
 * Runs before pageStyles (vite.config.ts), which leaves out the stylesheets already linked here.
 */
export function appPreload(): Plugin {
  return {
    name: 'app-preload',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html
        const chunks = Object.values(ctx.bundle).filter((item): item is BundleChunk & (typeof item) => item.type === 'chunk') as BundleChunk[]
        const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
        const app = chunks.find((chunk) => chunk.facadeModuleId && APP_MODULE.test(chunk.facadeModuleId))
        if (!app) throw new Error('app-preload: the app chunk (src/AppStart.tsx) was not found')

        const linked = new Set(Array.from(html.matchAll(/<(?:link|script)\b[^>]*\b(?:href|src)="\/?([^"]+\.(?:css|js))"/g), (match) => match[1]))
        const scripts: string[] = []
        const styles: string[] = []
        const seen = new Set<string>()
        // Imports first, as the build orders the stylesheets of the code that uses them.
        const visit = (fileName: string) => {
          if (seen.has(fileName)) return
          seen.add(fileName)
          const chunk = byName.get(fileName)
          if (!chunk) return
          chunk.imports.forEach(visit)
          if (!linked.has(fileName)) scripts.push(fileName)
          for (const css of chunk.viteMetadata?.importedCss ?? []) {
            if (!linked.has(css) && !styles.includes(css)) styles.push(css)
          }
        }
        visit(app.fileName)

        const tags = [
          ...scripts.map((file) => `<link rel="modulepreload" crossorigin href="/${file}">`),
          ...styles.map((file) => `<link rel="stylesheet" crossorigin href="/${file}">`),
        ].map((tag) => `  ${tag}\n`).join('')
        // After the site's own stylesheets and before the pages' lists (pageStyles), so a page's
        // own styles still come last, as before.
        const pageLists = html.search(/<meta name="[a-z-]+-styles"/)
        return pageLists >= 0 ? `${html.slice(0, pageLists)}${tags.trimStart()}${html.slice(pageLists)}` : html.replace('</head>', `${tags}</head>`)
      },
    },
  }
}
