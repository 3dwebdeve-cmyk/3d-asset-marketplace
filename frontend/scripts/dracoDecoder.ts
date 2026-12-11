import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

// Serves the Draco decoder from the site itself, so the 3D viewer can open Draco-compressed GLB
// previews. Without a path, useGLTF loads the decoder from www.gstatic.com, which the site's
// Content Security Policy blocks, so a Draco preview would not display.
//
// The files come from the installed three.js, so the decoder always matches its DRACOLoader. They
// are served under /draco/<three.js version>/: the folder name changes when three.js is updated,
// so public/_headers can let browsers keep them for a year.

/** The glTF build of the decoder: the WebAssembly decoder, its wrapper, and the plain JavaScript
 *  fallback that DRACOLoader uses only in a browser without WebAssembly. */
export const DECODER_FILES = ['draco_decoder.wasm', 'draco_wasm_wrapper.js', 'draco_decoder.js'] as const

const CONTENT_TYPES: Record<string, string> = { '.wasm': 'application/wasm', '.js': 'text/javascript' }

const INSTALLED_THREE = fileURLToPath(new URL('../node_modules/three/', import.meta.url))

/** The address of the decoder folder for a three.js version, e.g. /draco/0.187.0/. */
export function decoderFolder(threeVersion: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(threeVersion)) {
    throw new Error(`Unexpected three.js version "${threeVersion}"`)
  }
  return `/draco/${threeVersion}/`
}

/** The decoder file a request asks for, or null when the address is not one of them. */
export function decoderFileFor(url: string | undefined, folder: string): string | null {
  const pathname = (url ?? '').split(/[?#]/)[0]
  if (!pathname.startsWith(folder)) return null
  const name = pathname.slice(folder.length)
  return (DECODER_FILES as readonly string[]).includes(name) ? name : null
}

/** Defines __DRACO_DECODER_PATH__, serves the decoder in `npm run dev`, and adds it to the build.
 *  `threeDirectory` is only for tests; the build uses the installed three.js. */
export function dracoDecoder(threeDirectory: string = INSTALLED_THREE): Plugin {
  const { version } = JSON.parse(readFileSync(path.join(threeDirectory, 'package.json'), 'utf-8')) as { version: string }
  const folder = decoderFolder(version)
  const sourceDirectory = path.join(threeDirectory, 'examples', 'jsm', 'libs', 'draco', 'gltf')
  const read = (name: string) => readFileSync(path.join(sourceDirectory, name))

  return {
    name: 'draco-decoder',
    config: () => ({ define: { __DRACO_DECODER_PATH__: JSON.stringify(folder) } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = decoderFileFor(req.url, folder)
        if (!name) return next()
        res.setHeader('Content-Type', CONTENT_TYPES[path.extname(name)])
        res.end(read(name))
      })
    },
    generateBundle() {
      for (const name of DECODER_FILES) {
        this.emitFile({ type: 'asset', fileName: `${folder.slice(1)}${name}`, source: read(name) })
      }
    },
  }
}
