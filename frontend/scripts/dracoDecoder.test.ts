// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build, createServer } from 'vite'
import { DECODER_FILES, decoderFileFor, decoderFolder, dracoDecoder } from './dracoDecoder'

const threeDirectory = path.resolve('node_modules/three')
const decoderDirectory = path.join(threeDirectory, 'examples/jsm/libs/draco/gltf')

async function installedFolder() {
  const { version } = JSON.parse(await readFile(path.join(threeDirectory, 'package.json'), 'utf-8')) as { version: string }
  return decoderFolder(version)
}

describe('Draco decoder served from the site', () => {
  it('names the folder after the three.js version', () => {
    expect(decoderFolder('0.187.0')).toBe('/draco/0.187.0/')
    expect(() => decoderFolder('../evil')).toThrow()
    expect(() => decoderFolder('')).toThrow()
  })

  it('recognises only the decoder files inside that folder', () => {
    const folder = '/draco/0.187.0/'
    expect(decoderFileFor('/draco/0.187.0/draco_decoder.wasm', folder)).toBe('draco_decoder.wasm')
    expect(decoderFileFor('/draco/0.187.0/draco_wasm_wrapper.js?v=1', folder)).toBe('draco_wasm_wrapper.js')
    expect(decoderFileFor('/draco/0.186.0/draco_decoder.wasm', folder)).toBeNull()
    expect(decoderFileFor('/draco/0.187.0/../index.html', folder)).toBeNull()
    expect(decoderFileFor('/draco/0.187.0/', folder)).toBeNull()
    expect(decoderFileFor(undefined, folder)).toBeNull()
  })

  it('adds the decoder files to the build and gives the page their folder', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'draco-build-'))
    try {
      await writeFile(path.join(root, 'index.html'), '<html><body><script type="module" src="/main.js"></script></body></html>')
      await writeFile(path.join(root, 'main.js'), 'window.decoderPath = __DRACO_DECODER_PATH__\n')
      const result = await build({ root, configFile: false, plugins: [dracoDecoder(threeDirectory)], build: { write: false }, logLevel: 'silent' })
      if (Array.isArray(result) || !('output' in result)) throw new Error('Expected one build output')
      const folder = await installedFolder()
      for (const name of DECODER_FILES) {
        const file = result.output.find((item) => item.fileName === `${folder.slice(1)}${name}`)
        if (!file || file.type !== 'asset') throw new Error(`Missing ${name}`)
        expect(Buffer.from(file.source).equals(await readFile(path.join(decoderDirectory, name)))).toBe(true)
      }
      const code = result.output.map((item) => (item.type === 'chunk' ? item.code : '')).join('\n')
      expect(code).toMatch(new RegExp(`window\\.decoderPath\\s*=\\s*["'\`]${folder.replaceAll('.', '\\.')}["'\`]`))
      expect(code).not.toContain('__DRACO_DECODER_PATH__')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('serves the decoder files in the dev server', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'draco-serve-'))
    const server = await createServer({ root, configFile: false, plugins: [dracoDecoder(threeDirectory)], server: { port: 0, host: '127.0.0.1' }, logLevel: 'silent' })
    try {
      await server.listen()
      const base = server.resolvedUrls!.local[0].replace(/\/$/, '')
      const folder = await installedFolder()
      const wasm = await fetch(`${base}${folder}draco_decoder.wasm`)
      expect(wasm.status).toBe(200)
      expect(wasm.headers.get('content-type')).toBe('application/wasm')
      expect(Buffer.from(await wasm.arrayBuffer()).equals(await readFile(path.join(decoderDirectory, 'draco_decoder.wasm')))).toBe(true)
      const wrapper = await fetch(`${base}${folder}draco_wasm_wrapper.js`)
      expect(wrapper.headers.get('content-type')).toBe('text/javascript')
      // three.js keeps a README next to the decoder; only the decoder files are served.
      expect((await fetch(`${base}${folder}README.md`)).status).toBe(404)
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })
})
