const mode = import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock'

export const env = {
  /** "mock" serves the labelled demo dataset; "http" calls the backend API. */
  apiMode: mode as 'mock' | 'http',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL === '/' ? window.location.origin : (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
  siteUrl: (import.meta.env.VITE_SITE_URL ?? '').replace(/\/+$/, ''),
  mockLatency: Number(import.meta.env.VITE_MOCK_LATENCY ?? 250) || 0,
  /** HTTP uses the same origin for content and staff actions unless explicitly configured. */
  adminApi: (import.meta.env.VITE_ADMIN_API || (mode === 'http' ? import.meta.env.VITE_API_BASE_URL : import.meta.env.DEV ? 'http://127.0.0.1:3001' : '')).replace(/\/+$/, ''),
  isDev: import.meta.env.DEV,
  /** The demo dataset is in use (the `build:prod` script refuses to ship it; see vite.config.ts). */
  isDemo: mode === 'mock',
} as const
