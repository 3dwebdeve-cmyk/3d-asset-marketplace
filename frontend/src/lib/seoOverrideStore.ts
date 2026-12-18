import {
  PAGE_SEO_API_PATH,
  SEO_OVERRIDE_SCRIPT_ID,
  parseOverrideMap,
  sanitizeOverride,
  type SeoOverrideMap,
  type SeoOverrideValues,
} from './seoOverrides'

/**
 * The SEO console's saved page tags, in the browser. The page the visitor opened has its own in
 * the HTML (<script id="seo-override">, worker/seo.ts), so it never waits for a request. The full
 * list is fetched once, the first time the visitor moves to another page.
 */
interface StoreState {
  /** The served page's own tags: its path, and its values (null: none saved). */
  served: { path: string; values: SeoOverrideValues | null } | null
  /** Every page's tags, once the public list has been read. */
  all: SeoOverrideMap | null
}

let state: StoreState | undefined
let requested = false
const listeners = new Set<() => void>()

function readServed(): StoreState['served'] {
  const element = typeof document === 'undefined' ? null : document.getElementById(SEO_OVERRIDE_SCRIPT_ID)
  if (!element?.textContent) return null
  try {
    const parsed = JSON.parse(element.textContent) as { path?: unknown; values?: unknown }
    return typeof parsed.path === 'string' ? { path: parsed.path, values: sanitizeOverride(parsed.values) ?? null } : null
  } catch {
    return null
  }
}

function current(): StoreState {
  state ??= { served: readServed(), all: null }
  return state
}

function emit(next: StoreState): void {
  state = next
  for (const listener of listeners) listener()
}

export function subscribeSeoOverrides(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** A stable snapshot for useSyncExternalStore: it changes only when the list arrives. */
export function seoOverrideSnapshot(): StoreState {
  return current()
}

/** The saved tags for ``path``: values, null when none are saved, undefined when not known yet. */
export function seoOverrideFor(snapshot: StoreState, path: string): SeoOverrideValues | null | undefined {
  if (snapshot.all) return snapshot.all[path] ?? null
  if (snapshot.served?.path === path) return snapshot.served.values
  return undefined
}

/** Reads the public list once per visit. A failure leaves the pages on their built-in tags. */
export function loadSeoOverrides(): void {
  if (requested || typeof fetch === 'undefined') return
  requested = true
  const base = import.meta.env.VITE_API_BASE_URL ?? ''
  void fetch(`${base}${PAGE_SEO_API_PATH}`, { credentials: 'omit', headers: { Accept: 'application/json' } })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
    .then((body: unknown) => emit({ ...current(), all: parseOverrideMap(body) }))
    .catch(() => undefined)
}

/** Tests only: forget everything, so the next read starts again. */
export function resetSeoOverrideStoreForTests(): void {
  state = undefined
  requested = false
  listeners.clear()
}
