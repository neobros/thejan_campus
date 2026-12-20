import { ImagePlus } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { Course } from '@/api/types'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/form'
import { useAdmin } from './AdminProvider'
import { uploadImage } from './adminApi'
import { usePublishCourse } from './useCatalogue'

export const acceptedImages = 'image/png,image/jpeg,image/webp,image/avif,image/gif'

/** An uploaded image has its own source and description. Never reuse an old srcSet or credit. */
export function EditableImage({ course, children }: { course: Course; children: ReactNode }) {
  const { isEditing } = useAdmin()
  const publish = usePublishCourse()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!isEditing) return <>{children}</>

  async function replace(alt: string) {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const { url } = await uploadImage(file)
      await publish(course, { image: { src: url, alt: alt.trim() } })
      setFile(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not replace the image.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative">
      {children}
      <Button
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="absolute right-4 top-4"
        icon={<ImagePlus aria-hidden className="size-4" />}
      >
        Replace image
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={acceptedImages}
        hidden
        onChange={(e) => {
          setError('')
          setFile(e.target.files?.[0] ?? null)
          e.target.value = ''
        }}
      />
      {file && (
        <form
          className="relative mt-4 space-y-4 rounded-3xl border border-line bg-surface p-5"
          onSubmit={(event) => {
            event.preventDefault()
            void replace(String(new FormData(event.currentTarget).get('alt') ?? ''))
          }}
        >
          <p className="break-all text-sm text-ink-muted">{file.name}</p>
          <Field label="Image description" hint="Leave blank only for a decorative image. Use approved photos only.">
            {(control) => <Input {...control} name="alt" disabled={busy} maxLength={300} />}
          </Field>
          {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>Publish image</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setFile(null)}>Cancel</Button>
          </div>
        </form>
      )}
    </div>
  )
}
