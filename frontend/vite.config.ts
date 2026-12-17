/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { automaticWebp } from './scripts/automaticWebp.ts'
import { assetFileName, chunkFileName } from './scripts/blockerSafeNames.ts'
import { dracoDecoder } from './scripts/dracoDecoder.ts'
import { pageStyles } from './scripts/pageStyles.ts'
import { appPreload } from './scripts/appPreload.ts'
import { textPages } from './scripts/textPagesPlugin.ts'

// Address used in the default link-preview tags of index.html (Facebook, LinkedIn and X read only
// the static HTML, and they need a full address). Load the same VITE_SITE_URL as the client
// so build-time previews and browser metadata agree on the production domain.
const DEFAULT_SITE_URL = 'https://assethive3d.com'

function siteUrlInHtml(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const siteUrl = (env.VITE_SITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, '')
  return {
    name: 'site-url-in-html',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', siteUrl),
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // dracoDecoder runs in every mode, tests included: it defines the decoder path the 3D viewer uses.
  // appPreload before pageStyles: pageStyles leaves out the stylesheets appPreload has linked.
  plugins: [react(), siteUrlInHtml(mode), dracoDecoder(), appPreload(), pageStyles(), textPages(), ...(mode === 'test' ? [] : [automaticWebp()])],
  build: {
    rolldownOptions: {
      // Ad blockers block files named like "analyticsApi-….js"; a blocked page file took the
      // whole site down for those visitors (scripts/blockerSafeNames.ts).
      output: { chunkFileNames: chunkFileName, assetFileNames: assetFileName },
    },
  },
  server: {
    // Same-origin `/api` (incl. `/api/v1`) in local dev so httpOnly refresh cookies work.
    // DEV_API_TARGET lets a local end-to-end stack run its own backend on another port
    // (docs/E2E_LOCAL.md); it is never part of a build.
    proxy: {
      '/api': {
        target: process.env.DEV_API_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    css: true,
    restoreMocks: true,
    // The form-wizard tests render large pages and type into many fields. Alone they take
    // about 3 s each, and a loaded full run or a slow CI machine pushes them past the 5 s
    // default, which fails them without any bug. A real hang still fails, only later.
    testTimeout: 30_000,
  },
}))
