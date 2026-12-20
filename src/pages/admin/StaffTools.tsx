import { VisualEditor } from './VisualEditor'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { authed } from '@/admin/adminApi'
import { useAdmin } from '@/admin/AdminProvider'
import { invalidateOverrides } from '@/admin/overrides'
import type { UploadedDocument } from '@/api/types'

const sections = ['pages','navigation','settings','categories','campuses','articles','events','galleryAlbums','staff','testimonials','accreditations','agents','scholarships','supportServices','orientationSessions','resources','policies','faqs','departments']
const path = '/api/admin/'
const pretty = (data: unknown) => JSON.stringify(data, null, 2)
function useStaff<T>(url: string) {
  return useQuery({ queryKey: ['admin', url], queryFn: () => authed<T>(path + url), retry: false, refetchOnWindowFocus: false })
}

function useSave() {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  async function save(url: string, method: string, body: unknown) {
    setBusy(true)
    try {
      await authed(path + url, { method, body: JSON.stringify(body) })
      invalidateOverrides()
      qc.removeQueries({ type: 'inactive' })
      await qc.invalidateQueries()
      toast.success('Saved')
      return true
    } catch (e) { toast.error((e as Error).message) }
    finally { setBusy(false) }
  }
  return { save, busy }
}

export function StaffTools({ catalogue }: { catalogue: React.ReactNode }) {
  const { roles } = useAdmin()
  const [tab, setTab] = useState('')
  const [dirty, setDirty] = useState(false)
  const admin = roles.includes('admin')
  const tabs = [
    ...(admin || roles.some((r) => ['editor','approver'].includes(r)) ? ['Live editor'] : []),
    ...(admin || roles.includes('approver') ? ['Courses'] : []),
    ...(admin || roles.some((r) => ['officer','manager'].includes(r)) ? ['Applications','Enquiries'] : []),
    ...(admin ? ['Users','Audit'] : []),
  ]
  const active = tabs.includes(tab) ? tab : tabs[0]
  if (!active) return (
    <p role="alert" className="rounded-xl border border-line bg-surface p-5 text-danger">
      No staff permissions were returned. Sign out and sign in again. If this continues, check the admin API address and account roles.
    </p>
  )
  return <section className="space-y-5 rounded-3xl border border-line bg-surface p-3 shadow-card sm:p-6 [&_button:disabled]:opacity-50 [&_select]:rounded-xl [&_select]:bg-canvas-alt [&_select]:p-3 [&_pre]:max-h-96 [&_pre]:overflow-auto [&_pre]:whitespace-pre-wrap [&_pre]:break-words [&_pre]:text-sm [&>button]:min-h-10 [&>button]:rounded-full [&>button]:border [&>button]:border-line [&>button]:px-4 [&_form_input]:rounded-xl [&_form_input]:border [&_form_input]:border-line [&_form_input]:p-2">
    <div className="flex flex-wrap gap-2 border-b border-line pb-4 [&_button]:rounded-full [&_button]:px-5 [&_button]:py-3 [&_button]:font-semibold">{tabs.map((name) => <button key={name} aria-pressed={active === name} className={active === name ? 'bg-primary text-on-primary' : 'hover:bg-canvas-alt'} onClick={() => {
      if (active !== name && (!dirty || confirm('Discard unsaved content changes?'))) { setDirty(false); setTab(name) }
    }}>{name}</button>)}</div>
    {active === 'Live editor' ? <Content dirty={dirty} mark={setDirty} /> : active === 'Courses' ? <div className="space-y-8">{catalogue}</div> : active === 'Users' ? <Users /> : active === 'Audit' ? <Audit /> :
      active && <Inbox key={active} kind={active.toLowerCase()} manager={admin || roles.includes('manager')} />}
  </section>
}

type Entry = { reference: string; name: string; status: string; subject: string; assignedTo: string | null; tags: string[] }
type Detail = Entry & { data: unknown; snapshot: unknown; history: unknown[]; notifications: unknown[]; nextStatuses: string[]; documents: UploadedDocument[] }

function Inbox({ kind, manager }: { kind: string; manager: boolean }) {
  const [q, search] = useState('')
  const [page, go] = useState(1)
  const [ref, select] = useState('')
  const url = 'admissions/' + kind
  const { data, error } = useStaff<{ items: Entry[]; total: number; pageCount: number; deliveryFailures: number }>(url + '?page=' + page + '&q=' + encodeURIComponent(q))
  if (ref) return <><button onClick={() => select('')}>Back to {kind}</button><Review url={url + '/' + ref} manager={manager} /></>
  return <>
    <label>Search {kind} <input type="search" maxLength={100} value={q} onChange={(e) => { search(e.target.value); go(1) }} /></label>
    {!data ? <p>{error?.message || 'Loading…'}</p> : <>
      <p aria-live="polite">{data.total} records · {data.deliveryFailures} delivery failures</p>
      {data.items.map((row) => <div key={row.reference} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div>{row.name} · {row.subject}<p className="text-sm text-ink-muted">{row.status} · {row.assignedTo || 'Unassigned'}</p></div>
        <button onClick={() => select(row.reference)}>{row.reference}</button>
      </div>)}
      {page > 1 && <button onClick={() => go(page - 1)}>Previous</button>}
      {page < data.pageCount && <button onClick={() => go(page + 1)}>Next</button>}
    </>}
  </>
}

async function download(url: string, doc: UploadedDocument) {
  try {
    const blob = await authed<Blob>(path + url + '/documents/' + doc.id, { headers: { Accept: 'application/octet-stream' } })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = doc.fileName
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  } catch (error) { toast.error((error as Error).message) }
}

function Review({ url, manager }: { url: string; manager: boolean }) {
  const { data, error, dataUpdatedAt } = useStaff<Detail>(url)
  const { save, busy } = useSave()
  if (!data) return <p>{error?.message || 'Loading…'}</p>
  return <>
    <h2 className="font-display text-xl">{data.name} · {data.reference}</h2>
    <pre>{pretty(data.data)}</pre>
    {data.documents.map((doc) => <button key={doc.id} disabled={doc.scanStatus !== 'clean'} onClick={() => download(url, doc)}>{doc.fileName} · {doc.scanStatus}</button>)}
    <form key={dataUpdatedAt} className="grid gap-3" onSubmit={(event) => {
      event.preventDefault()
      const values = Object.fromEntries(new FormData(event.currentTarget))
      void save(url, 'PATCH', { ...values, assignedTo: manager ? values.assignedTo || null : undefined,
        tags: values.tags ? String(values.tags).split(',').map((tag) => tag.trim()).filter(Boolean) : [] })
    }}>
      <label>Status <select name="status">{[data.status,...data.nextStatuses].map((s) => <option key={s}>{s}</option>)}</select></label>
      {manager && <label>Assigned username <input name="assignedTo" defaultValue={data.assignedTo ?? ''} /></label>}
      <label>Tags separated by commas <input name="tags" defaultValue={data.tags.join(', ')} /></label>
      <label>Reason for status change <input name="reason" /></label>
      <label>Private note <input name="note" /></label>
      <button disabled={busy}>Save review</button>
    </form>
    <details><summary>History, snapshot and notifications</summary><pre>{pretty({ history: data.history, snapshot: data.snapshot, notifications: data.notifications })}</pre></details>
    {manager && <button disabled={busy} onClick={() => save(url + '/retry','POST',{})}>Retry failed notifications</button>}
  </>
}

type Revision = { id: string; state: string; actor: string; at: string; data: unknown }
function Content({ dirty, mark }: { dirty: boolean; mark: (dirty: boolean) => void }) {
  const [selected, select] = useState(0)
  const [section, change] = useState('pages')
  const url = 'content/' + section
  const { data, error } = useStaff<{ data: unknown; history: Revision[] }>(url)
  return <>
    <label className="block">Content section <select value={section} onChange={(e) => {
      if (!dirty || confirm('Discard unsaved content changes?')) { mark(false); select(0); change(e.target.value) }
    }}>{sections.map((s) => <option key={s}>{s}</option>)}</select></label>
    {data ? <RevisionEditor selected={selected} select={select} mark={mark} key={section + data.history[0]?.id} url={url} current={data.data} history={data.history} /> : <p>{error?.message || 'Loading…'}</p>}
  </>
}

function RevisionEditor({ selected, select, mark, url, current, history }: { selected: number; select: (index: number) => void; mark: (dirty: boolean) => void; url: string; current: unknown; history: Revision[] }) {
  const { canEditCourses } = useAdmin()
  const { save, busy } = useSave()
  const last = history[0]
  const [schedule, setSchedule] = useState('')
  const [source, setSource] = useState(pretty(last?.data ?? current))
  function submit(state: string) {
    try { void save(url, 'POST', { state, publishAt: state === 'published' && schedule ? new Date(schedule).toISOString() : undefined, previous: last?.id, data: JSON.parse(source) }).then((saved) => { if (saved) mark(false) }) }
    catch { toast.error('Check the JSON syntax before saving.') }
  }
  return <>
    {canEditCourses && last?.state === 'review' && <label>Optional publication time ({Intl.DateTimeFormat().resolvedOptions().timeZone}) <input type="datetime-local" value={schedule} onChange={(e) => setSchedule(e.target.value)} /></label>}
    <div className="flex flex-wrap gap-2 [&_button]:rounded-full [&_button]:border [&_button]:border-line [&_button]:px-4 [&_button]:py-2 [&_button]:font-semibold"><button className="bg-primary text-on-primary" disabled={busy} onClick={() => submit('draft')}>Save draft</button>
      <button disabled={busy} onClick={() => submit('review')}>Submit for review</button>
      {canEditCourses && last?.state === 'review' && <button disabled={busy} onClick={() => submit('published')}>Publish reviewed version</button>}
      <button onClick={() => setSource(pretty(current))}>Load live version</button>
    </div>
    <VisualEditor selected={selected} select={select} section={url.slice(8)} value={JSON.parse(source)} update={(value) => { mark(true); setSource(pretty(value)) }} />
    <details><summary>Version history ({history.length})</summary>{history.map((r) => <button key={r.id} onClick={() => { mark(true); setSource(pretty(r.data)) }}>Load {r.state} · {r.actor} · {new Date(r.at).toLocaleString()}</button>)}</details>
  </>
}

type User = { username: string; roles: string[]; disabled: boolean }
function Users() {
  const { data, error } = useStaff<User[]>('users')
  const { save, busy } = useSave()
  const [selected, choose] = useState<User>()
  return <>
    <p>{error?.message || 'Select a staff account to edit or create a new one.'}</p>
    <button onClick={() => choose(undefined)}>New user</button>
    {data?.map((u) => <button key={u.username} onClick={() => choose(u)}>{u.username} {u.disabled && '(disabled)'}</button>)}
    <form key={selected?.username || 'new'} className="grid gap-3" onSubmit={(event) => {
      event.preventDefault()
      const fields = new FormData(event.currentTarget)
      void save('users/' + encodeURIComponent(String(fields.get('username'))), 'PUT', { roles: fields.getAll('role'), disabled: fields.has('disabled'), password: fields.get('password') })
      choose(undefined)
      event.currentTarget.reset()
    }}>
      <label>Username <input name="username" required readOnly={!!selected} defaultValue={selected?.username} /></label>
      <label>New password <input type="password" autoComplete="new-password" required={!selected} minLength={12} name="password" /></label>
      <div className="flex flex-wrap gap-4">{['admin','editor','approver','manager','officer'].map((r) => <label key={r}><input type="checkbox" name="role" value={r} defaultChecked={selected?.roles.includes(r)} /> {r}</label>)}</div>
      <label><input name="disabled" type="checkbox" defaultChecked={selected?.disabled} /> Disable account</label>
      <button disabled={busy}>Save account</button>
    </form>
  </>
}

function Audit() {
  const { data, error } = useStaff<unknown[]>('audit')
  return <pre>{error?.message || pretty(data)}</pre>
}
