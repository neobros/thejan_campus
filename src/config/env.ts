const mode = import.meta.env.VITE_API_MODE === 'http' ? 'http' : 'mock'

export const env = {
  /** "mock" serves the labelled demo dataset; "http" calls the backend API. */
  apiMode: mode as 'mock' | 'http',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL === '/' ? window.location.origin : (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
  siteUrl: (import.meta.env.VITE_SITE_URL ?? '').replace(/\/+$/, ''),
  mockLatency: Number(import.meta.env.VITE_MOCK_LATENCY ?? 250) || 0,
  /** Access key for the form-to-email service that delivers Apply submissions (e.g. Web3Forms, bound to info@aitcampus.com — any provider). */
  applyAccessKey: (import.meta.env.VITE_APPLY_ACCESS_KEY ?? '').trim(),
  /** Optional: override the submit endpoint. Defaults to Web3Forms when an access key is set; set a Formspree URL here instead if preferred. */
  applyEndpoint: (import.meta.env.VITE_APPLY_FORM_ENDPOINT ?? '').trim(),
  /** Send file attachments with the Apply form. Web3Forms' free plan rejects uploads, so this is off unless explicitly enabled. */
  applyEnableUploads: (import.meta.env.VITE_APPLY_ENABLE_UPLOADS ?? '').trim() === 'true',
  /** HTTP uses the same origin for content and staff actions unless explicitly configured. */
  adminApi: (import.meta.env.VITE_ADMIN_API || (mode === 'http' ? import.meta.env.VITE_API_BASE_URL : import.meta.env.DEV ? 'http://127.0.0.1:3001' : '')).replace(/\/+$/, ''),
  isDev: import.meta.env.DEV,
  /** The demo dataset is in use (the `build:prod` script refuses to ship it; see vite.config.ts). */
  isDemo: mode === 'mock',
} as const
