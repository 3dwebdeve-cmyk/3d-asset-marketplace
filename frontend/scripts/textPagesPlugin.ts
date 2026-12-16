import { runnerImport, type Plugin } from 'vite'

import { textPageFile, type RenderedTextPage, type TextPagePath } from '../src/lib/textPages.ts'

/** Only the pages' text is wanted: their stylesheets become empty modules. Vite's own
 * stylesheet step also cannot run inside runnerImport. */
function noStyles(): Plugin {
  return {
    name: 'text-pages-no-styles',
    enforce: 'pre',
    resolveId: (id) => (id.endsWith('.css') ? '\0no-styles' : undefined),
    load: (id) => (id === '\0no-styles' ? '' : undefined),
  }
}

/**
 * Writes dist/server-pages/<name>.json, the rendered text pages the Worker serves in the first
 * HTML (scripts/textPages.tsx). The pages name their pictures as the app's own code does: with
 * the WebP copies' addresses (scripts/automaticWebp.ts), so the browser fetches each one once.
 */
export function textPages(): Plugin {
  let rename = (html: string) => html
  return {
    name: 'text-pages',
    apply: 'build',
    configResolved(config) {
      const webp = config.plugins.find((plugin) => plugin.name === 'automatic-public-webp')
      rename = (webp?.api as { rename?: typeof rename } | undefined)?.rename ?? rename
    },
    async generateBundle() {
      const { module } = await runnerImport<{ renderTextPages: () => Array<[TextPagePath, RenderedTextPage]> }>('/scripts/textPages.tsx', {
        configFile: false,
        plugins: [noStyles()],
      })
      for (const [path, page] of module.renderTextPages()) {
        this.emitFile({ type: 'asset', fileName: textPageFile(path), source: JSON.stringify({ ...page, html: rename(page.html) }) })
      }
    },
  }
}
