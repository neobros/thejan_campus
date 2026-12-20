import type { Campus, Course, CourseCategory, Resource } from '@/api/types'
import type { Overrides } from './overrides'
import { env } from '@/config/env'

/** Thin client for the admin backend. The token is a JWT kept in sessionStorage. */
const BASE = env.adminApi
const TOKEN_KEY = 'ait_admin_token'

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
export function setToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

export async function authed<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  })
  if (res.status === 401 && token === getToken()) {
    setToken(null)
    window.dispatchEvent(new CustomEvent('ait:signout'))
    throw new Error('Your session has expired. Please sign in again.')
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || `Request failed (${res.status})`)
  if (init.headers && new Headers(init.headers).get('Accept') === 'application/octet-stream') return await res.blob() as T
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export async function login(username: string, password: string): Promise<{ token: string; username: string; roles: string[] }> {
  const res = await fetch(`${BASE}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || 'Sign in failed.')
  return res.json()
}

export const verifyToken = () => authed<{ username: string; roles: string[] }>('/api/admin/me')

export const saveCoursePatch = (slug: string, patch: Record<string, unknown>) =>
  authed(`/api/admin/courses/${encodeURIComponent(slug)}`, { method: 'PUT', body: JSON.stringify({ patch }) })

export const setCourseDeleted = (slug: string, deleted: boolean) =>
  authed(`/api/admin/courses/${encodeURIComponent(slug)}/deleted`, { method: 'POST', body: JSON.stringify({ deleted }) })

export const setCategoryEnabled = (slug: string, enabled: boolean) =>
  authed(`/api/admin/categories/${encodeURIComponent(slug)}`, { method: 'PUT', body: JSON.stringify({ enabled }) })

export async function uploadImage(file: File): Promise<{ url: string }> {
  const form = new FormData()
  form.append('file', file)
  return authed('/api/admin/uploads', { method: 'POST', body: form })
}

export const getAdminCatalogue = () =>
  authed<{ courses: Course[]; categories: CourseCategory[]; campuses: Campus[]; overrides: Overrides; resources: Resource[]; published: string[]; drafts: { courses: Record<string, Draft<Course>>; categories: Record<string, Draft<CourseCategory>> } }>('/api/admin/catalogue')

export const createCourse = (course: Course) =>
  authed('/api/admin/courses', { method: 'POST', body: JSON.stringify({ course }) })

export const deleteCourse = (slug: string) =>
  authed('/api/admin/courses/' + encodeURIComponent(slug), { method: 'DELETE' })

export type Draft<T> = { id: string; data: T; at: string }
export type AdminCatalogue = Awaited<ReturnType<typeof getAdminCatalogue>>
export type Kind = 'courses' | 'categories'
export const saveDraft = (kind: Kind, data: Course | CourseCategory, previous?: string) =>
  authed<{ id: string }>('/api/admin/drafts/' + kind + '/' + encodeURIComponent(data.slug), { method: 'PUT', body: JSON.stringify({ data, previous }) })
export const publishDraft = (kind: Kind, slug: string, id: string) =>
  authed('/api/admin/drafts/' + kind + '/' + encodeURIComponent(slug) + '/publish', { method: 'POST', body: JSON.stringify({ id }) })

export function uploadCoursePdf(file: File) {
  const body = new FormData()
  body.append('file', file)
  return authed<{ id: string; url: string; sizeBytes: number }>('/api/admin/course-pdfs', { method: 'POST', body })
}
