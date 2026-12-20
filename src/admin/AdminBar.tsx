import { Eye, LayoutDashboard, LogOut, Pencil } from 'lucide-react'
import { AppLink } from '@/components/ui/AppLink'
import { cn } from '@/lib/cn'
import { useAdmin } from './AdminProvider'

/** Floating control bar shown to a signed-in admin on every page. */
export function AdminBar() {
  const { isAuthed, canEditCourses, isEditing, setEditing, signOut, username } = useAdmin()
  if (!isAuthed) return null

  return (
    <div className="no-print fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-surface/95 px-2 py-1.5 shadow-float backdrop-blur">
      <span className="hidden px-2 text-xs font-semibold text-ink-muted sm:inline">
        Admin · {username}
      </span>
      {canEditCourses && <button
        type="button"
        onClick={() => setEditing(!isEditing)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition',
          isEditing ? 'bg-accent text-on-accent' : 'bg-primary text-on-primary',
        )}
      >
        {isEditing ? <Eye className="size-4" /> : <Pencil className="size-4" />}
        {isEditing ? 'Preview' : 'Edit page'}
      </button>}
      <AppLink aria-label="Dashboard"
        href="/admin"
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink hover:bg-canvas-alt"
      >
        <LayoutDashboard className="size-4" />
        <span className="hidden sm:inline">Dashboard</span>
      </AppLink>
      <button
        type="button"
        aria-label="Sign out" onClick={signOut}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink-muted hover:bg-canvas-alt hover:text-danger"
      >
        <LogOut className="size-4" />
        <span className="hidden sm:inline">Sign out</span>
      </button>
    </div>
  )
}
