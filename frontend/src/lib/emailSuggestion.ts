/**
 * "Did you mean …?" for mistyped email domains, such as name@gmial.com or name@gmail.con.
 *
 * Only a suggestion: the visitor decides. The server separately refuses domains that cannot
 * receive mail (backend/accounts/email_checks.py).
 */

// Common mail providers, including the regional variants people really use, so a correct
// yahoo.fr or hotmail.co.uk is never "corrected" to the .com.
const COMMON_DOMAINS = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.in',
  'yahoo.co.uk',
  'yahoo.fr',
  'ymail.com',
  'rocketmail.com',
  'hotmail.com',
  'hotmail.co.uk',
  'hotmail.fr',
  'outlook.com',
  'outlook.in',
  'live.com',
  'live.in',
  'live.co.uk',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'zohomail.in',
  'rediffmail.com',
  'gmx.com',
  'gmx.de',
  'mail.com',
  'yandex.com',
]

// Endings that are typos of a real one; any domain can have them.
const ENDING_TYPOS: Record<string, string> = {
  con: 'com',
  cmo: 'com',
  ocm: 'com',
  comm: 'com',
  coom: 'com',
  vom: 'com',
  xom: 'com',
  cpm: 'com',
  'co.ni': 'co.in',
  nte: 'net',
  nett: 'net',
  ogr: 'org',
  orgg: 'org',
}

/** Edit distance where swapping two neighbouring letters counts as one mistake. */
function typoDistance(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  const d: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0))
  for (let i = 0; i < rows; i += 1) d[i][0] = i
  for (let j = 0; j < cols; j += 1) d[0][j] = j
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[a.length][b.length]
}

/** The corrected address to offer, or null when the address looks fine. */
export function suggestEmail(email: string): string | null {
  const trimmed = email.trim()
  const at = trimmed.lastIndexOf('@')
  if (at < 1 || at === trimmed.length - 1) return null
  const local = trimmed.slice(0, at)
  const domain = trimmed.slice(at + 1).toLowerCase()
  if (COMMON_DOMAINS.includes(domain)) return null

  // Short domains need a closer match, so a real small domain is not mistaken for a big one.
  const allowed = domain.length >= 10 ? 2 : 1
  let best: { domain: string; distance: number } | null = null
  for (const candidate of COMMON_DOMAINS) {
    const distance = typoDistance(domain, candidate)
    if (distance <= allowed && (!best || distance < best.distance)) {
      best = { domain: candidate, distance }
    }
  }
  if (best) return `${local}@${best.domain}`

  const dot = domain.indexOf('.')
  if (dot > 0) {
    const name = domain.slice(0, dot)
    const ending = domain.slice(dot + 1)
    const fixed = ENDING_TYPOS[ending]
    if (fixed) return `${local}@${name}.${fixed}`
  }
  return null
}
