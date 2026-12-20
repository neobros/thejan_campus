import { ArrowLeft, Send, Save } from 'lucide-react'
import { useState } from 'react'
import { useBlocker, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { publishDraft, saveDraft, type Kind } from '@/admin/adminApi'
import type { Course, CourseCategory } from '@/api/types'
import { useRefreshCatalogue } from '@/admin/useCatalogue'
import { AppLink } from '@/components/ui/AppLink'
import { Button } from '@/components/ui/Button'

export function useDraft(kind: Kind, initial?: string) {
  const [id, setId] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = useRefreshCatalogue()
  const navigate = useNavigate()
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return {
    id, busy, error, setError,
    save: (record: Course | CourseCategory, reset: () => void, creating = false) => run(async () => {
      const saved = await saveDraft(kind, record, id)
      setId(saved.id)
      reset()
      await refresh()
      toast.success('Draft saved')
      if (creating) await navigate('/admin/' + kind + '/' + record.slug, { replace: true })
    }),
    publish: (slug: string) => run(async () => {
      if (!id) return
      await publishDraft(kind, slug, id)
      setId(undefined)
      await refresh()
      toast.success('Saved changes published')
    }),
  }
}

export function EditorHeader({ title, kind, slug, dirty, draft, uploading }: {
  title: string; kind: Kind; slug?: string; dirty: boolean; draft: ReturnType<typeof useDraft>; uploading: boolean
}) {
  useBlocker(({currentLocation,nextLocation}) => currentLocation.pathname !== nextLocation.pathname && dirty && !draft.busy && !window.confirm('Leave without saving your changes?'))
  return <div className="sticky top-0 z-30 -mx-2 space-y-2 bg-canvas-alt px-2 py-4">
    <AppLink href={'/admin/' + kind} className="inline-flex items-center gap-2 text-sm font-semibold text-primary-ink"><ArrowLeft size={16}/>Back to {kind}</AppLink>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-sm text-ink-muted" aria-live="polite">{uploading ? 'Uploading image…' : dirty ? 'Unsaved changes · Save before publishing' : draft.id ? 'Saved draft · Ready to publish' : 'Save creates a private draft.'}</p>
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" disabled={draft.busy || uploading} icon={<Save size={16}/>}>Save</Button>
        <Button disabled={dirty || !draft.id || !slug || draft.busy || uploading} onClick={() => slug && draft.publish(slug)} icon={<Send size={16}/>}>Publish</Button>
      </div>
    </div>
    {draft.error && <p className="text-danger" role="alert">{draft.error}</p>}
  </div>
}
