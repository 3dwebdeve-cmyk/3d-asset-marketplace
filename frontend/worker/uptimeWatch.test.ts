import { describe, expect, it, vi } from 'vitest'

import { watchBackend, type UptimeEnv, type UptimeStore } from './uptimeWatch'

function memoryStore(initial: Record<string, string> = {}): UptimeStore & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    get: async (key) => data[key] ?? null,
    put: async (key, value) => { data[key] = value },
    delete: async (key) => { delete data[key] },
  }
}

function setup(healthAnswers: Array<number | 'error'>, store = memoryStore(), brevoStatus = 201) {
  const env: UptimeEnv = {
    BACKEND_ORIGIN: 'https://api.example.com',
    UPTIME: store,
    BREVO_API_KEY: 'brevo-key',
    ALERT_EMAIL: 'team@example.com',
    ALERT_FROM_EMAIL: 'noreply@example.com',
  }
  const emails: Array<{ subject: string; to: string }> = []
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith('https://api.brevo.com')) {
      const body = JSON.parse(String(init?.body))
      emails.push({ subject: body.subject, to: body.to[0].email })
      return new Response('{}', { status: brevoStatus })
    }
    const answer = healthAnswers.shift() ?? 200
    if (answer === 'error') throw new TypeError('network down')
    return new Response('{}', { status: answer })
  }) as unknown as typeof fetch
  const options = { fetcher, wait: async () => undefined, now: () => new Date('2026-11-30T10:00:00Z') }
  return { env, store, emails, run: () => watchBackend(env, options) }
}

describe('watchBackend', () => {
  it('does nothing while the backend is healthy', async () => {
    const { run, emails } = setup([200])
    expect(await run()).toBe('up')
    expect(emails).toEqual([])
  })

  it('does not alert on one slow or failed answer that passes on the second try', async () => {
    const { run, emails } = setup(['error', 200])
    expect(await run()).toBe('up')
    expect(emails).toEqual([])
  })

  it('emails once when the backend is down, not again while it stays down', async () => {
    const { run, emails, store } = setup([503, 'error', 503, 503])
    expect(await run()).toBe('down')
    expect(await run()).toBe('down')
    expect(emails).toEqual([{ subject: 'AssetHive3D: Site is DOWN', to: 'team@example.com' }])
    expect(store.data['backend-down-since']).toBe('2026-11-30T10:00:00.000Z')
  })

  it('emails when the backend is back and clears the mark', async () => {
    const { run, emails, store } = setup([200], memoryStore({ 'backend-down-since': '2026-11-30T09:00:00.000Z' }))
    expect(await run()).toBe('up')
    expect(emails.map((email) => email.subject)).toEqual(['AssetHive3D: Site is back up'])
    expect(store.data).toEqual({})
  })

  it('tries again next time when the alert email fails', async () => {
    const { run, store } = setup([503, 503], memoryStore(), 500)
    await expect(run()).rejects.toThrow('Brevo answered 500')
    expect(store.data).toEqual({})
  })

  it('is off until the KV store and alert settings exist', async () => {
    const { env } = setup([503, 503])
    expect(await watchBackend({ ...env, UPTIME: undefined })).toBe('skipped')
    expect(await watchBackend({ ...env, BREVO_API_KEY: undefined })).toBe('skipped')
  })
})
