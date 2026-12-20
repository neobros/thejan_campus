import { useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { uploadImage } from '@/admin/adminApi'
import { resolveAsset } from '@/admin/overrides'
import { uuid } from '@/lib/ids'
import type { Block, Page } from '@/api/types'
import { BlockRenderer } from '@/components/blocks/BlockRenderer'
import { PageHero } from '@/components/shared/PageHero'
import { HomeHero } from '@/pages/HomePage'

type Item = Record<string, unknown>
type Change = (next: unknown) => void
const label = (key: string) => key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())
const title = (item: Item) => String(item.title || item.heading || item.name || item.question || item.label || item.issue || item.module || item.type || item.slug || item.id || 'Item').replaceAll('*', '')
const input = 'mt-1 block w-full rounded-xl border border-line bg-surface p-2 text-sm font-normal'
const icon = 'inline-flex items-center justify-center gap-2 rounded-full border border-line bg-surface px-3 py-2 text-sm font-semibold text-primary-ink shadow-card hover:bg-primary-soft'

function copy(item: unknown) {
  if (typeof item === 'string') return ''
  if (Array.isArray(item)) return [...item]
  if (!item || typeof item !== 'object') return item
  const next = structuredClone(item) as Item
  if ('id' in next) next.id = uuid()
  if ('slug' in next) next.slug = 'new-' + uuid().slice(0, 8)
  return next
}

function Fields({ value, update, name = '' }: { value: unknown; update: Change; name?: string }) {
  if (Array.isArray(value)) {
    const empty = name === 'actions' ? { label: 'New link', href: '/' } : name === 'slides' ? { title: 'New slide', image: { alt: '' } } : ''
    return <div className="space-y-2">{value.map((entry, i) => <details key={i} className="rounded-xl border border-line bg-canvas p-3">
      <summary className="cursor-pointer truncate font-medium">{i + 1}. {typeof entry === 'object' && entry ? title(entry) : String(entry) || 'New item'}</summary>
      <Fields value={entry} update={(next) => update(value.map((v, j) => j === i ? next : v))} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={icon} onClick={() => update([...value.slice(0,i+1),copy(entry),...value.slice(i+1)])}>Duplicate</button>
        <button className={icon} onClick={() => update(value.filter((_,j) => j !== i))}>Remove</button>
      </div>
    </details>)}
      <button className={icon} onClick={() => update([...value, value.length ? copy(value.at(-1)) : empty])}>+ Add item</button>
    </div>
  }
  if (value && typeof value === 'object') {
    const record = value as Item
    const image = 'alt' in record
    const entries = image ? { src: '', ...record } : record
    return <div className="mt-3 space-y-4">
      {image && <label className="block font-medium">Replace image<input className={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" onChange={async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        try {
          const { url } = await uploadImage(file)
          update({ src: resolveAsset(url), alt: record.alt })
        } catch (error) { toast.error((error as Error).message) }
      }} /></label>}
      {Object.entries(entries).filter(([k]) => !['id','updatedAt','srcSet','slot'].includes(k)).map(([k,v]) => {
        const change = (next: unknown) => update({ ...record, [k]: next, ...(k === 'src' ? { srcSet: undefined } : {}) })
        return v && typeof v === 'object' ? <details key={k} className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer font-semibold">{label(k)} {Array.isArray(v) && '(' + v.length + ')'}</summary>
          <Fields name={k} value={v} update={change} />
        </details> : <Fields key={k} name={k} value={v} update={change} />
      })}
    </div>
  }
  const text = String(value ?? '')
  return <label className="block text-sm font-semibold">{label(name || 'Text')}
    {typeof value === 'boolean' ? <input className="ml-3" type="checkbox" checked={value} onChange={(e) => update(e.target.checked)} /> :
      typeof value === 'number' ? <input className={input} type="number" value={value} onChange={(e) => update(Number(e.target.value))} /> :
      <textarea className={input} rows={['body','summary','description','answer','text'].includes(name) ? 4 : 2} value={text}
        readOnly={name === 'module'} onChange={(e) => update(e.target.value)} />}
  </label>
}

function PageCanvas({ page, change }: { page: Page; change: (page: Page) => void }) {
  const [index, select] = useState(-1)
  const [slide, setSlide] = useState(0)
  const [preview, toggle] = useState(false)
  const { blocks, hero, ...details } = page
  const block = blocks[index]
  const slides = hero?.slides ?? []
  const active = slides[slide]
  const save = (patch: Partial<Page>) => change({ ...page, ...patch, ...(page.slug === 'about' ? { layout: 'default' as const } : {}), updatedAt: new Date().toISOString() })
  const pick = (i: number) => {
    select(i)
    document.getElementById('editing-panel')?.scrollTo(0,0)
    if (window.innerWidth < 1024) document.getElementById('editing-panel')?.scrollIntoView()
  }
  function move(i: number, delta: number) {
    const list = [...blocks]
    list.splice(i + delta,0,...list.splice(i,1))
    save({ blocks: list })
    select(i + delta)
  }
  function add(type: 'richText' | 'faqs' | 'cta') {
    const base = { id: uuid(), heading: 'New section' }
    const item: Block = type === 'faqs' ? { ...base, type, items: [{ question: 'Question', answer: 'Answer' }] }
      : type === 'cta' ? { ...base, type, body: 'Add a message', actions: [{ label: 'Contact us', href: '/contact' }] }
      : { ...base, type, body: 'Write your content here.' }
    save({ blocks: [...blocks,item] })
    select(blocks.length)
    requestAnimationFrame(() => document.getElementById(item.id)?.scrollIntoView({ block: 'center' }))
  }
  return <>
    {page.slug === 'about' && <p>Publishing edits to About will replace its custom layout with the CMS layout shown below.</p>}
    <div className="flex flex-wrap gap-2">
      <button className={icon} onClick={() => toggle(!preview)}>{preview ? 'Edit page' : 'Preview'}</button>
      {!preview && <><button className={icon} onClick={() => pick(-1)}>Page details</button>
        <button className={icon} onClick={() => add('richText')}>+ Text section</button>
        <button className={icon} onClick={() => add('faqs')}>+ FAQs</button>
        <button className={icon} onClick={() => add('cta')}>+ Call to action</button></>}
    </div>
    <div className={preview ? '' : 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_350px]'}>
      <div className="max-h-[75dvh] overflow-auto rounded-2xl border border-line bg-canvas" onClickCapture={(e) => {
        if ((e.target as Element).closest('a')) { e.preventDefault(); e.stopPropagation() }
      }}>
        <div className="relative">
          {!preview && <div className="absolute top-4 left-4 z-40 flex flex-wrap gap-2">
            <button className={icon} onClick={() => pick(-1)}><Pencil size={15}/> Edit heading</button>
            {slides.map((_,i) => <button className={icon} key={i} onClick={() => { setSlide(i); pick(-2) }}><Pencil size={15}/> Slide {i+1}</button>)}
          </div>}
          {page.slug === 'home' ? <HomeHero key={preview ? 'preview' : slide} page={active && !preview ? { ...page, hero: { ...hero, slides: [active] } } : page} /> :
            <PageHero title={page.title} eyebrow={page.eyebrow} summary={page.summary} image={hero?.image} actions={hero?.actions} />}
        </div>
        {blocks.map((item,i) => <div key={item.id} className={index === i && !preview ? 'relative ring-2 ring-inset ring-primary' : 'relative'}>
          {!preview && <div className="relative z-30 flex flex-wrap gap-1 bg-canvas-alt p-2">
            <button className={icon} onClick={() => pick(i)}><Pencil size={15}/> Edit {label(item.type)}</button>
            <button className={icon} aria-label="Move up" disabled={!i} onClick={() => move(i,-1)}><ArrowUp size={16}/></button>
            <button className={icon} aria-label="Move down" disabled={i === blocks.length-1} onClick={() => move(i,1)}><ArrowDown size={16}/></button>
            <button className={icon} aria-label="Remove section" onClick={() => {
              if (confirm('Remove this section?')) { save({blocks: blocks.filter((_,j) => i !== j)}); select(-1) }
            }}><Trash2 size={16}/></button>
          </div>}
          <BlockRenderer blocks={[item]} />
        </div>)}
      </div>
      {!preview && <aside id="editing-panel" className="max-h-[75dvh] overflow-auto rounded-2xl border border-line bg-canvas-alt p-4">
        <h3 className="text-lg font-semibold">{block ? label(block.type) : index === -2 && active ? 'Slide ' + (slide+1) : 'Page details'}</h3>
        <div key={index + '-' + slide}>
          {block ? <Fields value={Object.fromEntries(Object.entries(block).filter(([k]) => k !== 'type'))} update={(v) => save({blocks: blocks.map((b,i) => i === index ? { ...(v as Block), type: block.type } as Block : b)})} /> :
            index === -2 && active ? <Fields value={active} update={(v) => save({ hero: { ...hero, slides: slides.map((s,i) => i === slide ? v as typeof s : s) } })} /> :
            <Fields value={{ eyebrow: '', summary: '', ...details, hero: { actions: [], image: { alt: '' }, ...hero } }} update={(v) => save(v as Page)} />}
        </div>
      </aside>}
    </div>
  </>
}

export function VisualEditor({ selected, select, section, value, update }: { selected: number; select: (index: number) => void; section: string; value: unknown; update: Change }) {
  const list = Array.isArray(value) ? value as Item[] : null
  const i = list?.[selected] ? selected : 0
  const record = list ? list[i] : value as Item
  function change(next: unknown) { update(list ? list.map((item,j) => j === i ? next : item) : next) }
  return <div className="space-y-4">
    {list && <div className="flex flex-wrap items-center gap-3">
      <label className="max-w-full font-medium">Choose {section === 'pages' ? 'page' : 'record'} <select className="max-w-full" value={i} onChange={(e) => select(Number(e.target.value))}>
        {list.map((item,j) => <option key={j} value={j}>{title(item)}</option>)}
      </select></label>
      {(section === 'pages' || record) && <button className={icon} onClick={() => {
        const fresh = section === 'pages' ? { id: uuid(), slug: 'new-' + uuid().slice(0,8), title: 'New page', summary: '', blocks: [], updatedAt: new Date().toISOString() } : copy(record)
        update([...list, fresh]); select(list.length)
      }}><Plus size={16}/>{section === 'pages' ? 'Create page' : 'Duplicate as new'}</button>}
      {record && <button className={icon} onClick={() => { if (confirm('Remove this record from the draft?')) { update(list.filter((_,j) => j !== i)); select(0) } }}>Remove from draft</button>}
    </div>}
    {record && (section === 'pages' ? <PageCanvas key={i} page={record as unknown as Page} change={change}/> :
      <RecordCanvas key={i} record={record} change={change}/>)}
  </div>
}

function RecordCanvas({ record, change }: { record: Item; change: Change }) {
  const keys = Object.keys(record).filter((k) => !['id','updatedAt'].includes(k))
  const [key, choose] = useState(keys[0])
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_390px]">
    <div className="max-h-[70dvh] space-y-2 overflow-auto">
      {keys.map((field) => {
        const value = record[field]
        return <button key={field} className={'flex w-full items-start gap-4 rounded-xl border p-4 text-left ' + (key === field ? 'border-primary bg-primary-soft' : 'border-line')} onClick={() => choose(field)}>
          <Pencil size={16} className="mt-1 shrink-0"/>
          <span className="min-w-0"><strong className="block text-sm">{label(field)}</strong>
            <span className="whitespace-pre-wrap break-words">{describe(value) || 'Add content'}</span>
          </span>
        </button>
      })}
    </div>
    <aside className="max-h-[70dvh] overflow-auto rounded-xl bg-canvas-alt p-4">
      {key && <Fields key={key} value={{ [key]: record[key] }} update={(v) => change({ ...record, ...v as Item })} />}
    </aside>
  </div>
}

function describe(value: unknown): string {
  if (Array.isArray(value)) return value.map(describe).join('\n')
  if (value && typeof value === 'object') {
    const item = value as Item
    return Object.entries(item).filter(([k]) => !['id','srcSet','slot'].includes(k)).map(([,v]) => describe(v)).filter(Boolean).join(' · ')
  }
  return String(value ?? '')
}
