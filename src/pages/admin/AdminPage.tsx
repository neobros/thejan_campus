import { InlineCourse } from './InlineCourse'
import { BookOpen, ChevronLeft, ChevronRight, Layers, LoaderCircle, Lock, LogOut, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router'
import { CategoryEditor } from './CategoryEditor'
import type { AdminCatalogue } from '@/admin/adminApi'
import { useState } from 'react'
import { toast } from 'sonner'
import { setCategoryEnabled, setCourseDeleted, deleteCourse } from '@/admin/adminApi'
import { useAdmin } from '@/admin/AdminProvider'
import { useAdminCatalogue, useRefreshCatalogue } from '@/admin/useCatalogue'
import { AppLink } from '@/components/ui/AppLink'
import { ButtonLink } from '@/components/ui/Button'
import { Seo } from '@/lib/seo'

export default function AdminPage() {
  const { isAuthed, isRestoring } = useAdmin()
  return (
    <>
      <Seo title="Admin" noindex />
      <div className="min-h-dvh bg-canvas-alt">{isRestoring ? 'Checking session…' : isAuthed ? <Dashboard /> : <LoginForm />}</div>
    </>
  )
}

function LoginForm() {
  const { signIn } = useAdmin()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await signIn(username.trim(), password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm pt-[15vh]">
      <div className="mb-6 flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-xl bg-primary-soft text-on-primary-soft">
          <Lock className="size-5" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Admin sign in</h1>
          <p className="text-sm text-ink-muted">Manage courses and categories.</p>
        </div>
      </div>
      <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-line bg-surface p-6 shadow-card">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink">Username</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            className="h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink">Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            className="h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/30"
          />
        </label>
        {error && <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm font-medium text-danger">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-on-primary transition hover:opacity-90 disabled:opacity-60"
        >
          {busy && <LoaderCircle className="size-4 animate-spin" />}
          Sign in
        </button>
      </form>
    </div>
  )
}


function Dashboard() {
  const { username, signOut, canEditCourses } = useAdmin()
  const { pathname } = useLocation()
  const categories = pathname.startsWith('/admin/categories')
  const slug = pathname.split('/')[3]
  return <>
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 px-5 lg:px-10">
        <div className="flex items-center gap-3 py-4">
          <img className="size-11" src="/brand/mark-512.png" alt="AIT"/>
          <div className="leading-tight"><strong className="text-lg">AIT Campus</strong><p className="text-xs text-ink-muted">Administration</p></div>
        </div>
        <nav className="order-last flex w-full gap-6 self-stretch md:order-none md:w-auto" aria-label="Administration">
          {[{name:'Courses',key:'courses',icon:BookOpen},{name:'Categories',key:'categories',icon:Layers}].map(({name,key,icon:Icon}) => {
            const active = categories === (key === 'categories')
            return <AppLink key={key} aria-current={active ? 'page' : undefined} href={'/admin/' + key}
              className={'flex items-center gap-2 border-b-[3px] py-4 text-sm font-semibold ' + (active ? 'border-primary text-primary-ink' : 'border-transparent text-ink-muted hover:text-ink')}>
              <Icon size={18}/>{name}
            </AppLink>
          })}
        </nav>
        <div className="ml-auto flex items-center gap-4 text-sm">
          <span className="hidden items-center gap-2 font-semibold sm:flex"><span className="grid size-9 place-items-center rounded-full bg-primary-soft uppercase text-primary-ink">{username?.[0]}</span>{username}</span>
          <button className="flex min-h-10 items-center gap-2 text-ink-muted hover:text-danger" onClick={signOut}><LogOut size={17}/> Sign out</button>
        </div>
      </div>
    </header>
    <div className="mx-auto max-w-7xl px-5 py-9 lg:px-10">
      {canEditCourses ? <Management key={pathname} categories={categories} slug={slug}/> : <p role="alert">Course management requires administrator or approver access.</p>}
    </div>
  </>
}

function Management({categories,slug}: {categories:boolean;slug?:string}) {
  const {data,error} = useAdminCatalogue()
  if (error) return <p role="alert">{error.message}</p>
  if (!data) return <p role="status">Loading catalogue…</p>
  if (!slug) return <Listing data={data} categories={categories}/>
  if (categories) {
    const item = data.drafts.categories[slug]?.data ?? data.categories.find((c) => c.slug === slug)
    if (item) return <CategoryEditor category={item} catalogue={data}/>
  } else {
    const item = data.drafts.courses[slug]?.data ?? data.courses.find((c) => c.slug === slug)
    if (item) return <InlineCourse course={item} catalogue={data}/>
    if (slug === 'new') return <InlineCourse catalogue={data}/>
  }
  return <p>Record not found. <AppLink href="/admin">Return to courses</AppLink></p>
}

function Listing({ data, categories }: {data: AdminCatalogue; categories:boolean}) {
  const [params,setParams] = useSearchParams()
  const [busy,setBusy] = useState(false)
  const refresh = useRefreshCatalogue()
  const search = params.get('q') || ''
  const filter = params.get('category') || ''
  const change = (key:string, value:string) => {
    const next = new URLSearchParams(params)
    if (key !== 'page') next.delete('page')
    if (value) next.set(key,value)
    else next.delete(key)
    setParams(next,{replace:true,preventScrollReset:true})
  }
  const rows = categories ? data.categories.map((c) => {
    const draft = data.drafts.categories[c.slug]
    const count = data.courses.filter((item) => item.category.slug === c.slug && data.published.includes(item.slug)).length
    return {slug:c.slug,title:draft?.data.name ?? c.name,sub:c.slug,detail:String(count),category:'',draft,live:true,active:data.overrides.categoryOverrides[c.slug]?.enabled !== false}
  }) : data.courses.map((c) => {
    const draft = data.drafts.courses[c.slug]
    const item = draft?.data ?? c
    return {slug:c.slug,title:item.title,sub:[item.code,item.level].filter(Boolean).join(' · '),detail:data.categories.find((cat) => cat.slug === item.category.slug)?.name ?? item.category.name,
      category:item.category.slug,draft,live:data.published.includes(c.slug),active:!data.overrides.courseOverrides[c.slug]?.deleted}
  })
  const found = rows.filter((row) => (!filter || row.category === filter) && [row.title,row.detail,row.sub,row.slug].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const pages = Math.max(1,Math.ceil(found.length/10))
  const page = Math.min(pages, Math.max(1,parseInt(params.get('page') || '1') || 1))
  const start = (page-1)*10
  async function mutate(action:()=>Promise<unknown>) {
    setBusy(true)
    try { await action(); await refresh(); toast.success('Catalogue updated') }
    catch(e){toast.error((e as Error).message)}
    finally {setBusy(false)}
  }
  const kind = categories ? 'categories' : 'courses'
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-3xl font-bold tracking-tight">{categories ? 'Course categories' : 'Courses'}</h1>
      <p className="mt-1 text-sm text-ink-muted">{categories ? 'Manage study areas and their visibility.' : 'Manage course details, drafts and visibility.'}</p></div>
      {!categories && <ButtonLink href="/admin/courses/new" icon={<Plus size={18}/>}>Create course</ButtonLink>}
    </div>
    <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="flex flex-wrap items-center gap-3 p-5">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-line px-4 focus-within:border-primary sm:max-w-md">
          <Search size={18} className="text-ink-muted"/><input type="search" aria-label={'Search '+kind} className="min-w-0 flex-1 text-sm outline-none" placeholder={categories?'Search categories':'Search by course name or code'} value={search} onChange={(e)=>change('q',e.target.value)}/>
        </label>
        {!categories && <select aria-label="Filter by category" className="h-11 max-w-full rounded-xl border border-line bg-surface px-4 text-sm" value={filter} onChange={(e)=>change('category',e.target.value)}>
          <option value="">All categories</option>{data.categories.map((c)=><option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>}
        <span className="ml-auto text-sm text-ink-muted" aria-live="polite">{found.length} {kind}</span>
      </div>
      <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-y border-line bg-canvas-alt text-xs font-semibold uppercase tracking-wider text-ink-muted"><tr className="[&_th]:px-5 [&_th]:py-4">
          <th>{categories?'Category':'Course'}</th><th>{categories?'Courses':'Category'}</th><th>Status</th><th className="text-right">Actions</th>
        </tr></thead>
        <tbody className="divide-y divide-line">{found.slice(start,start+10).map((row)=>{
          const href='/admin/'+kind+'/'+row.slug
          return <tr key={row.slug} className="hover:bg-canvas-alt [&_td]:px-5 [&_td]:py-3">
            <td className="w-[42%]"><AppLink href={href} className="font-semibold hover:text-primary-ink">{row.title}</AppLink>
              {row.draft && <span className="ml-2 rounded-md bg-warning-soft px-2 py-1 text-xs font-medium text-warning">Draft</span>}
              <p className="mt-1 text-xs text-ink-muted">{row.sub}</p></td>
            <td className="text-ink-muted">{row.detail}</td>
            <td>{row.live ? <button role="switch" aria-checked={row.active} aria-label={'Visibility of '+row.title} disabled={busy} className="flex min-h-10 items-center gap-2 font-medium" onClick={()=>mutate(()=>categories?setCategoryEnabled(row.slug,!row.active):setCourseDeleted(row.slug,row.active))}>
              <span className={'flex h-5 w-9 items-center rounded-full p-0.5 '+(row.active?'justify-end bg-success':'bg-line-strong')}><span className="size-4 rounded-full bg-white shadow"/></span>
              {categories ? row.active?'Enabled':'Disabled' : row.active?'Active':'Inactive'}
            </button> : 'Unpublished'}
            {row.live && row.active && data.overrides.categoryOverrides[row.category]?.enabled === false && <p className="text-xs text-warning">Category disabled</p>}</td>
            <td><div className="flex justify-end gap-2">
              <AppLink href={href} className="flex min-h-10 items-center gap-2 rounded-xl border border-line px-3 font-medium hover:bg-primary-soft"><Pencil size={15}/>Edit</AppLink>
              {!categories && <button disabled={busy} className="grid size-10 place-items-center rounded-xl text-danger hover:bg-danger-soft" aria-label={'Delete '+row.title} title="Delete course" onClick={()=>{
                if (confirm('Delete “'+row.title+'” and its saved draft? This removes it from the catalogue.')) void mutate(()=>deleteCourse(row.slug))
              }}><Trash2 size={17}/></button>}
            </div></td>
          </tr>
        })}</tbody>
      </table></div>
      {!found.length && <p className="p-10 text-center text-ink-muted">No matching {kind}. Try another search.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 text-sm text-ink-muted">
        <span>{found.length ? start+1 : 0}–{Math.min(start+10,found.length)} of {found.length}</span>
        <div className="flex items-center gap-3 [&_button]:grid [&_button]:size-10 [&_button]:place-items-center [&_button]:rounded-xl [&_button]:border [&_button]:border-line [&_button:disabled]:opacity-40">
          <button aria-label="Previous page" disabled={page===1} onClick={()=>change('page',String(page-1))}><ChevronLeft size={17}/></button>
          Page {page} of {pages}
          <button aria-label="Next page" disabled={page===pages} onClick={()=>change('page',String(page+1))}><ChevronRight size={17}/></button>
        </div>
      </div>
    </section>
  </div>
}
