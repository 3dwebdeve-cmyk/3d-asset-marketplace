/**
 * Outage watcher, run every 5 minutes by the Worker's cron trigger (wrangler.jsonc).
 *
 * The backend cannot report its own death, so this runs on Cloudflare, off the backend. It asks
 * the backend's health check; if that fails twice 30 seconds apart it emails "Site is DOWN" once
 * (through Brevo, which already sends the site's email) and "Site is back up" when it recovers.
 * The "already alerted" mark lives in the UPTIME KV store, so a long outage sends one email.
 * Without the KV store or the alert settings it does nothing.
 */

export interface UptimeStore {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

export interface UptimeEnv {
  BACKEND_ORIGIN?: string
  UPTIME?: UptimeStore
  BREVO_API_KEY?: string
  ALERT_EMAIL?: string
  ALERT_FROM_EMAIL?: string
}

export type WatchResult = 'up' | 'down' | 'skipped'

const DOWN_SINCE_KEY = 'backend-down-since'
const HEALTH_PATH = '/api/v1/healthz/'
const CHECK_TIMEOUT_MS = 10_000
const RECHECK_AFTER_MS = 30_000

interface WatchOptions {
  fetcher?: typeof fetch
  wait?: (ms: number) => Promise<void>
  now?: () => Date
}

async function backendIsUp(origin: string, fetcher: typeof fetch): Promise<boolean> {
  try {
    const response = await fetcher(new URL(HEALTH_PATH, origin), { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) })
    return response.ok
  } catch {
    return false
  }
}

async function sendAlert(env: Required<UptimeEnv>, subject: string, text: string, fetcher: typeof fetch): Promise<void> {
  const response = await fetcher('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: env.ALERT_FROM_EMAIL },
      to: [{ email: env.ALERT_EMAIL }],
      subject: `AssetHive3D: ${subject}`,
      textContent: text,
    }),
  })
  if (!response.ok) throw new Error(`Brevo answered ${response.status}`)
}

export async function watchBackend(env: UptimeEnv, options: WatchOptions = {}): Promise<WatchResult> {
  const { fetcher = fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => new Date() } = options
  const { BACKEND_ORIGIN, UPTIME, BREVO_API_KEY, ALERT_EMAIL, ALERT_FROM_EMAIL } = env
  if (!BACKEND_ORIGIN || !UPTIME || !BREVO_API_KEY || !ALERT_EMAIL || !ALERT_FROM_EMAIL) return 'skipped'
  const config = { BACKEND_ORIGIN, UPTIME, BREVO_API_KEY, ALERT_EMAIL, ALERT_FROM_EMAIL }

  let up = await backendIsUp(BACKEND_ORIGIN, fetcher)
  if (!up) {
    await wait(RECHECK_AFTER_MS) // one slow answer is not an outage
    up = await backendIsUp(BACKEND_ORIGIN, fetcher)
  }
  const downSince = await UPTIME.get(DOWN_SINCE_KEY)
  // Email first, then save the mark: if the email fails, the next run tries again.
  if (!up && !downSince) {
    const since = now().toISOString()
    await sendAlert(config, 'Site is DOWN', `The backend health check failed twice at ${since} (UTC). The site is not working for visitors.`, fetcher)
    await UPTIME.put(DOWN_SINCE_KEY, since)
  } else if (up && downSince) {
    await sendAlert(config, 'Site is back up', `The backend answers again. It was down since ${downSince} (UTC).`, fetcher)
    await UPTIME.delete(DOWN_SINCE_KEY)
  }
  return up ? 'up' : 'down'
}
