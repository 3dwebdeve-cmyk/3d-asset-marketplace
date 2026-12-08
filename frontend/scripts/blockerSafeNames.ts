/**
 * Output file names that ad and privacy blockers leave alone.
 *
 * Vite names each page file after its source module, so src/api/analyticsApi.ts became
 * assets/analyticsApi-<hash>.js. Blocker lists (EasyPrivacy, uBlock, AdBlock Plus) block
 * addresses with words such as "analytics", "banner" or "ads". The product page imports that
 * file, so for a visitor with a blocker it failed to load and the whole site showed
 * "Something went wrong". Here those words are replaced in the names of the files we build.
 * The source files keep their names; only the published file names change.
 */

// Whole words only: "Admin", "Upload" and "Downloads" are left alone, "ads" and "ad" are not.
const BLOCKED_WORDS =
  /(?<![a-z])(?:analytics?|advert(?:s|ising|isement)?|ads?|banners?|track(?:ing|er)?|sponsor(?:ed|s)?|promo(?:tion)?s?|popups?|pixels?|beacons?|telemetry)(?![a-z])/gi

/** Splits camelCase and PascalCase so each word can be checked: "analyticsApi" → "analytics-Api". */
function separateWords(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2')
}

export function blockerSafeName(name: string): string {
  const safe = separateWords(name).replace(BLOCKED_WORDS, 'part').replace(/-/g, '')
  return safe === separateWords(name).replace(/-/g, '') ? name : safe
}

/** For build.rolldownOptions.output.chunkFileNames. */
export function chunkFileName(chunk: { name: string }): string {
  return `assets/${blockerSafeName(chunk.name)}-[hash].js`
}

/** For build.rolldownOptions.output.assetFileNames (stylesheets, fonts and images we bundle). */
export function assetFileName(asset: { names?: readonly string[]; name?: string }): string {
  const original = asset.names?.[0] ?? asset.name ?? 'asset'
  const dot = original.lastIndexOf('.')
  const base = dot > 0 ? original.slice(0, dot) : original
  return `assets/${blockerSafeName(base)}-[hash][extname]`
}
