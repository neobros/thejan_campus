import { env } from '@/config/env'
import type { Overrides } from '@/api/content'

export type { Overrides }

const empty: Overrides = { courseOverrides: {}, extraCourses: [], categoryOverrides: {} }
let cache: Promise<Overrides> | undefined
let expiresAt = 0

/** Only the development mock needs an overlay. HTTP already resolves publication server-side. */
export function getOverrides(): Promise<Overrides> {
  if (!env.adminApi || !env.isDemo || import.meta.env.MODE === 'test') return Promise.resolve(empty)
  if (!cache || Date.now() > expiresAt) {
    expiresAt = Date.now() + 60_000
    cache = fetch(env.adminApi + '/api/content/overrides', { signal: AbortSignal.timeout(3000) })
      .then(async (response) => response.ok ? await response.json() as Overrides : empty)
      .catch(() => empty)
  }
  return cache
}

export function invalidateOverrides() {
  cache = undefined
}

export function resolveAsset(src?: string | null) {
  return src?.startsWith('/uploads/') ? env.adminApi + src : src
}
