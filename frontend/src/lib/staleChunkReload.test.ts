import { describe, expect, it, vi } from 'vitest'

import { createStaleChunkHandler, isStaleChunkError } from './staleChunkReload'

function setup(startAt = 1_000_000) {
  const store = new Map<string, string>()
  let time = startAt
  const reload = vi.fn()
  const deps = {
    storage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
    reload,
    now: () => time,
  }
  const advance = (ms: number) => {
    time += ms
  }
  return { deps, reload, advance, store }
}

const chromeError = new TypeError(
  'Failed to fetch dynamically imported module: https://assethive3d.com/assets/AdminLoginPage-a8f3c2.js',
)

describe('isStaleChunkError', () => {
  it('knows the message of each browser', () => {
    expect(isStaleChunkError(chromeError)).toBe(true)
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module: x.js'))).toBe(true)
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleChunkError(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true)
  })

  it('leaves other errors alone', () => {
    expect(isStaleChunkError(new TypeError('Cannot read properties of undefined'))).toBe(false)
    expect(isStaleChunkError(undefined)).toBe(false)
  })
})

describe('createStaleChunkHandler', () => {
  it('reloads once for an old page file and says it was handled', () => {
    const { deps, reload } = setup()
    const handle = createStaleChunkHandler(() => deps)
    expect(handle(chromeError)).toBe(true)
    // A second failure while the reload is under way is not reloaded again or reported.
    expect(handle(chromeError)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('does nothing for other errors', () => {
    const { deps, reload } = setup()
    const handle = createStaleChunkHandler(() => deps)
    expect(handle(new Error('boom'))).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('stops after a reload that did not help, so a missing file cannot loop', () => {
    const { deps, reload, advance } = setup()
    createStaleChunkHandler(() => deps)(chromeError)
    advance(5_000)
    // The page after the reload starts fresh, with only session storage remembering the reload.
    const afterReload = createStaleChunkHandler(() => deps)
    expect(afterReload(chromeError)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads again for a later deploy', () => {
    const { deps, reload, advance } = setup()
    createStaleChunkHandler(() => deps)(chromeError)
    advance(10 * 60_000)
    expect(createStaleChunkHandler(() => deps)(chromeError)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('does not reload while offline, so the visitor keeps the page and its offline message', () => {
    const { deps, reload } = setup()
    expect(createStaleChunkHandler(() => ({ ...deps, online: () => false }))(chromeError)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    // Back online, the same failure reloads as before.
    expect(createStaleChunkHandler(() => ({ ...deps, online: () => true }))(chromeError)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload when session storage is unavailable', () => {
    const { deps, reload } = setup()
    deps.storage.getItem = () => {
      throw new Error('SecurityError')
    }
    expect(createStaleChunkHandler(() => deps)(chromeError)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
})
