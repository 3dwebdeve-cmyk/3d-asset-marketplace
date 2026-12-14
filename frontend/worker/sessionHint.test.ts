import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { SECURITY_HEADERS } from './index'
import { getStaticPageSeo, renderSeoHead } from './seo'
import {
  AUTH_STORAGE_KEY,
  SESSION_HINT_ATTRIBUTE,
  SESSION_HINT_SCRIPT,
  SESSION_HINT_SCRIPT_HASH,
} from '../src/lib/sessionHint'

const shell = readFileSync(join(process.cwd(), 'index.html'), 'utf8')

function runScript(saved: string | null): string | null {
  document.documentElement.removeAttribute(SESSION_HINT_ATTRIBUTE)
  localStorage.clear()
  if (saved !== null) localStorage.setItem(AUTH_STORAGE_KEY, saved)
  new Function(SESSION_HINT_SCRIPT)()
  return document.documentElement.getAttribute(SESSION_HINT_ATTRIBUTE)
}

function scriptSrc(policy: string): string {
  return policy.split(';').find((directive) => directive.trim().startsWith('script-src')) ?? ''
}

afterEach(() => {
  document.documentElement.removeAttribute(SESSION_HINT_ATTRIBUTE)
  localStorage.clear()
})

describe('session hint script', () => {
  it('is allowed by its hash in every copy of the security policy, and by nothing broader', () => {
    const hash = `'sha256-${createHash('sha256').update(SESSION_HINT_SCRIPT, 'utf8').digest('base64')}'`
    expect(SESSION_HINT_SCRIPT_HASH).toBe(hash)
    const policies = [
      SECURITY_HEADERS['Content-Security-Policy'],
      /Content-Security-Policy: (.*)/.exec(readFileSync(join(process.cwd(), 'public/_headers'), 'utf8'))![1],
      /add_header Content-Security-Policy "([^"]*)"/.exec(readFileSync(join(process.cwd(), 'nginx.conf'), 'utf8'))![1],
    ]
    for (const policy of policies) {
      expect(scriptSrc(policy)).toContain(hash)
      expect(scriptSrc(policy)).not.toContain("'unsafe-inline'")
    }
  })

  it('marks the page as a customer, an administrator, or nothing, from the saved hint', () => {
    const saved = (state: object) => JSON.stringify({ state, version: 1 })
    expect(runScript(saved({ sessionHint: true, accountHint: 'customer' }))).toBe('customer')
    expect(runScript(saved({ sessionHint: true, accountHint: 'admin' }))).toBe('admin')
    // Saved before the account hint existed: most visitors are customers.
    expect(runScript(saved({ sessionHint: true }))).toBe('customer')
    expect(runScript(saved({ sessionHint: false, accountHint: 'admin' }))).toBeNull()
    expect(runScript(null)).toBeNull()
    expect(runScript('not json')).toBeNull()
  })

  it('runs first in the head: before the header is drawn, and before any stylesheet', () => {
    const html = renderSeoHead(shell, getStaticPageSeo('/about')!, { origin: 'https://assethive3d.com', path: '/about' })
    const script = html.indexOf(`<script>${SESSION_HINT_SCRIPT}</script>`)
    expect(script).toBeGreaterThan(html.indexOf('<meta charset'))
    // A script after a stylesheet waits for every stylesheet, and the page waits for the script.
    expect(script).toBeLessThan(html.indexOf('<link rel="stylesheet"'))
    expect(script).toBeLessThan(html.indexOf('site-page-summary__navbar'))
    expect(html.split(SESSION_HINT_SCRIPT)).toHaveLength(2)
  })
})
