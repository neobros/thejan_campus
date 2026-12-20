import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import * as adminApi from './adminApi'

interface StaffSession {
  username: string
  roles: string[]
}

interface AdminState {
  username: string | null
  roles: string[]
  isAuthed: boolean
  isRestoring: boolean
  canEditCourses: boolean
  isEditing: boolean
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => void
  setEditing: (on: boolean) => void
}

const AdminContext = createContext<AdminState | null>(null)

export function AdminProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [session, setSession] = useState<StaffSession | null>(null)
  const [isRestoring, setRestoring] = useState(() => Boolean(adminApi.getToken()))
  const [isEditing, setEditing] = useState(false)

  const signOut = useCallback(() => {
    adminApi.setToken(null)
    setSession(null)
    setEditing(false)
    setRestoring(false)
    // Discard protected responses before the next staff member uses this device.
    qc.removeQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith('admin') })
  }, [qc])

  useEffect(() => {
    window.addEventListener('ait:signout', signOut)
    return () => window.removeEventListener('ait:signout', signOut)
  }, [signOut])

  useEffect(() => {
    const token = adminApi.getToken()
    if (!token) return
    let active = true
    adminApi.verifyToken()
      .then((me) => {
        if (active && adminApi.getToken() === token) setSession(me)
      })
      .catch(() => {
        if (active && adminApi.getToken() === token) signOut()
      })
      .finally(() => {
        if (active) setRestoring(false)
      })
    return () => { active = false }
  }, [signOut])

  async function signIn(user: string, password: string) {
    const { token, username, roles } = await adminApi.login(user, password)
    adminApi.setToken(token)
    setSession({ username, roles })
  }

  const roles = session?.roles ?? []
  const canEditCourses = roles.includes('admin') || roles.includes('approver')
  const value: AdminState = {
    username: session?.username ?? null,
    roles,
    isAuthed: Boolean(session),
    isRestoring,
    canEditCourses,
    isEditing: canEditCourses && isEditing,
    signIn,
    signOut,
    setEditing,
  }

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
}

export function useAdmin(): AdminState {
  const ctx = useContext(AdminContext)
  if (!ctx) throw new Error('useAdmin must be used within AdminProvider')
  return ctx
}
