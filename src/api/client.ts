import { env } from '@/config/env'
import type { CampusApi } from './contract'

import { getOverrides } from '@/admin/overrides'
import type { Overrides } from './content'

let previous: Overrides | undefined
let instance: Promise<CampusApi> | null = null

/**
 * The implementation is loaded on first use. In an http build the demo dataset is never
 * requested (and is eliminated from the bundle because VITE_API_MODE is replaced at build time).
 */
async function load(): Promise<CampusApi> {
  if (import.meta.env.VITE_API_MODE === 'http') {
    instance ??= import('./http').then((m) => m.createHttpApi(env.apiBaseUrl))
  } else {
    const overrides = await getOverrides()
    if (previous !== overrides || !instance) {
      previous = overrides
      instance = import('./mock').then((m) => m.createMockApi({ latency: env.mockLatency, overrides, assetBase: env.adminApi }))
    }
  }
  return instance
}

type AnyMethod = (...args: unknown[]) => Promise<unknown>

export const api = new Proxy({} as CampusApi, {
  get(_target, method: string) {
    return (...args: unknown[]) => load().then((impl) => (impl[method as keyof CampusApi] as AnyMethod)(...args))
  },
})
