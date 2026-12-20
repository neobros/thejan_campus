import { useState } from 'react'
import { FileText, Upload } from 'lucide-react'
import { uploadCoursePdf } from '@/admin/adminApi'
import type { Resource } from '@/api/types'
import { formatFileSize } from '@/lib/format'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input } from '@/components/ui/form'

interface Props {
  files: Resource[]
  setFiles: (files: Resource[]) => void
  library: Resource[]
  busy: boolean
  setBusy: (busy: boolean) => void
}

export function CourseDownloads({files,setFiles,library,busy,setBusy}: Props) {
  const [error,setError] = useState('')
  function update(index: number, item: Resource) {
    setFiles(files.map((current,i) => i === index ? item : current))
  }
  async function upload(file: File, index?: number) {
    setError('')
    if (!/\.pdf$/i.test(file.name) || file.size > 10 * 1024 * 1024 || !file.size) {
      setError('Choose a non-empty PDF up to 10 MB.')
      return
    }
    setBusy(true)
    try {
      const {id,url,sizeBytes} = await uploadCoursePdf(file)
      const previous = index === undefined ? undefined : files[index]
      const item: Resource = {
        id, slug: 'course-pdf-' + id,
        title: previous?.title || file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '),
        type: previous?.type ?? 'brochure', purpose: previous?.purpose ?? '',
        audiences: previous?.audiences ?? ['all'], courseSlugs: [],
        file: { url, sizeBytes, format: 'PDF', language: previous?.file.language || 'English' },
        version: String((Number(previous?.version) || 0) + 1),
        effectiveDate: new Date().toISOString().slice(0,10), owner: previous?.owner ?? 'Course team',
      }
      if (index === undefined) setFiles([item,...files])
      else update(index,item)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  function picker(index?: number) {
    const label = index === undefined ? 'Upload PDF' : 'Replace PDF'
    return <label className="relative inline-flex min-h-10 cursor-pointer items-center gap-2 overflow-hidden rounded-full border border-line bg-surface px-4 text-sm font-semibold text-primary-ink focus-within:ring-2">
      <Upload size={16} aria-hidden/>{label}
      <input type="file" aria-label={index === undefined ? label : label+' for '+files[index].title} accept=".pdf,application/pdf"
        className="absolute inset-0 w-full cursor-pointer opacity-0" onChange={(event)=>{
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(file,index)
        }}/>
    </label>
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center gap-3">{picker()}<span className="text-sm text-ink-muted" aria-live="polite">{busy ? 'Uploading…' : 'PDF only · Up to 10 MB per file'}</span></div>
    <p className="text-sm text-ink-muted">Only upload public course materials. Select Done, then Save and Publish to make changes available to students.</p>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {files.map((item,index) => <div key={item.id} className="space-y-3 rounded-2xl border border-line bg-canvas-alt p-4">
      <p className="flex items-center gap-2 text-sm"><FileText size={17}/>{item.file.format} · {formatFileSize(item.file.sizeBytes)} {item.file.url.endsWith('demo-placeholder.pdf') && '· Demo placeholder'}</p>
      {item.slug === 'course-pdf-'+item.id ? <>
        <label className="block text-sm font-medium">Download title<Input value={item.title} onChange={(e)=>update(index,{...item,title:e.target.value})}/></label>
        <label className="block text-sm font-medium">Description<Input value={item.purpose} onChange={(e)=>update(index,{...item,purpose:e.target.value})}/></label>
        <label className="block text-sm font-medium">Language<Input value={item.file.language} onChange={(e)=>update(index,{...item,file:{...item.file,language:e.target.value}})}/></label>
      </> : <strong className="block">{item.title}</strong>}
      <div className="flex flex-wrap items-center justify-between gap-2">{picker(index)}
        <Button variant="ghost" className="text-danger" onClick={()=>setFiles(files.filter((_,i)=>i!==index))}>Remove</Button>
      </div>
    </div>)}
    <details><summary className="cursor-pointer font-medium">Choose from existing resources</summary>
      <div className="mt-3 space-y-3">{library.map((item)=><Checkbox key={item.slug} label={item.title} checked={files.some((f)=>f.slug===item.slug)} onChange={(e)=>{
        setFiles(e.target.checked ? [...files,item] : files.filter((f)=>f.slug!==item.slug))
      }}/>)}</div>
    </details>
  </fieldset>
}
