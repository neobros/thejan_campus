import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Course } from '@/api/types'
import { cn } from '@/lib/cn'
import { useAdmin } from './AdminProvider'
import { usePublishCourse } from './useCatalogue'

/** Only approved publishers see the in-place controls. Keep the same heading structure in edit mode. */
export function EditableText({
  course,
  field,
  children,
  editClassName,
}: {
  course: Course
  field: 'title' | 'summary'
  children: ReactNode
  editClassName: string
}) {
  const { isEditing } = useAdmin()
  const publish = usePublishCourse()
  const ref = useRef<HTMLSpanElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const value = course[field]

  useEffect(() => {
    if (ref.current) ref.current.textContent = value
    setError('')
  }, [value, isEditing, course.slug])

  if (!isEditing) return <>{children}</>

  const multiline = field === 'summary'
  const Tag = multiline ? 'p' : 'h1'

  async function commit() {
    const next = (ref.current?.innerText ?? '').trim()
    if (busy || !ref.current) return
    if (!next) {
      ref.current.textContent = value
      setError(`Course ${field} is required.`)
      return
    }
    setError('')
    if (next === value) return
    setBusy(true)
    try {
      await publish(course, { [field]: next })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Edit again to retry.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative">
      <Tag className={editClassName}>
        <span
          ref={ref}
          role="textbox"
          aria-label={`Course ${field}`}
          aria-multiline={multiline}
          aria-busy={busy}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `course-${field}-error` : undefined}
          contentEditable={busy ? false : 'plaintext-only'}
          onBlur={commit}
          onInput={() => setError('')}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') {
              event.currentTarget.textContent = value
              event.currentTarget.blur()
            } else if (event.key === 'Enter' && !multiline) {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          className={cn(
            'block cursor-text rounded-md outline-dashed outline-primary/40 outline-offset-4 transition focus:outline-solid focus:outline-primary',
            busy && 'opacity-60',
          )}
        />
      </Tag>
      <span role="status" className="pointer-events-none absolute -top-3 right-0 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-xs font-semibold text-on-primary">
        <Pencil aria-hidden className="size-3" />
        {busy ? 'Saving…' : `Edit ${field}`}
      </span>
      {error && <p role="alert" id={`course-${field}-error`} className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  )
}
