import { CourseDownloads } from './CourseDownloads'
import { slugify } from '@/lib/ids'
import { createContext, useContext, useState } from 'react'
import { Pencil } from 'lucide-react'
import { Popover } from 'radix-ui'
import { FormProvider, useForm } from 'react-hook-form'
import type { AdminCatalogue } from '@/admin/adminApi'
import { resolveAsset } from '@/admin/overrides'
import { courseSummary } from '@/api/catalogue'
import type { Course } from '@/api/types'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/form'
import { CourseView } from '@/pages/courses/CourseDetailPage'
import { Editing, type PointProps } from '@/pages/courses/components/EditPoint'
import { EditorHeader, useDraft } from './EditorHeader'
import { buildCourse, courseDefaults, type CourseForm } from './courseForm'
import { CourseField, OverviewEditor } from './CourseFields'
import { Curriculum, Details, EntryRequirements, ExtraFields, ImageFields } from './CourseEditor'
import { OfferingEditor } from './OfferingEditor'

interface WorkingCopy {
  creating: boolean
  record: Course
  catalogue: AdminCatalogue
  apply: (next: Course) => void
  busy: boolean
}
const Working = createContext<WorkingCopy | null>(null)

export function InlineCourse({course,catalogue}: {course?:Course;catalogue:AdminCatalogue}) {
  const creating = !course
  const [record, setRecord] = useState(() => course ?? buildCourse(courseDefaults(), catalogue))
  const [dirty, setDirty] = useState(false)
  const draft = useDraft('courses', course && catalogue.drafts.courses[course.slug]?.id)
  const view = { ...record, ...courseSummary(record),
    title: record.title || 'Add course title',
    category: record.category.slug ? record.category : {slug:'',name:'Choose category'},
    code: record.code || 'Course code', level: record.level || 'Qualification level',
    summary: record.summary || 'Add a short summary of the course.',
    overview: record.overview || 'Describe what students will learn and who the course is for.',
    studyPattern: record.studyPattern || 'Add study pattern',
    holidayBreakdown: record.holidayBreakdown || 'Add holiday breakdown',
    duration: record.duration || 'Add duration', teachingLanguage: record.teachingLanguage || 'Add language',
    image: { ...record.image, src: resolveAsset(record.image.src) } }
  return <>
    <form className="sticky top-0 z-50" onSubmit={(e) => {
      e.preventDefault()
      if (!record.title || !record.category.slug) return draft.setError('Enter a course title and choose a category to save your draft.')
      if (!record.slug || ['new','filters','constructor'].includes(record.slug) || (creating && catalogue.courses.some((c)=>c.slug===record.slug))) {
        return draft.setError('Choose a unique course URL using the title pencil.')
      }
      void draft.save(record, () => setDirty(false), creating)
    }}>
      <EditorHeader kind="courses" title={creating ? 'Create course' : 'Edit course'} slug={record.slug} dirty={dirty} draft={draft} uploading={false}/>
    </form>
    <Working.Provider value={{creating,record,catalogue,busy:draft.busy,apply(next){setRecord(next);setDirty(true)}}}>
      <Editing.Provider value={PencilButton}>
        <div className="overflow-x-clip rounded-2xl border border-line bg-canvas [--header-h:7rem] max-sm:[&_a.group\/btn]:max-w-full max-sm:[&_a.group\/btn]:whitespace-normal max-sm:[&_a.group\/btn]:h-auto max-sm:[&_a.group\/btn]:py-3" onClickCapture={(e)=>{
          const link=(e.target as Element).closest('a')
          if (link && !link.getAttribute('href')?.startsWith('#')) {e.preventDefault();e.stopPropagation()}
        }}>
          {creating && <div className="border-b border-line bg-primary-soft px-5 py-3 text-sm text-on-primary-soft">
            Use the pencils to fill in your course. Save a draft with a title and category. Add a qualification and summary before publishing. Empty sections stay hidden from visitors.
          </div>}
          <CourseView course={view} editing/>
        </div>
      </Editing.Provider>
    </Working.Provider>
  </>
}

function PencilButton({field,label,className}:PointProps) {
  const [open,setOpen] = useState(false)
  const {busy} = useContext(Working)!
  return <Popover.Root modal open={open} onOpenChange={setOpen}>
    <Popover.Trigger disabled={busy} type="button" aria-label={'Edit '+label} title={'Edit '+label}
      className={(className === 'with-label' ? 'relative' : className || 'relative ml-1')+' z-20 inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-full border border-line bg-surface px-2 align-middle font-sans text-sm font-semibold normal-case tracking-normal text-primary-ink shadow-card hover:bg-primary-soft'}>
      <Pencil size={16} aria-hidden/>{className === 'with-label' && label}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content sideOffset={6} collisionPadding={12} aria-label={'Edit '+label}
        className="z-[100] max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-[min(42rem,92vw)] overflow-auto rounded-2xl border border-line bg-surface p-5 text-ink shadow-xl"
        onInteractOutside={(e)=>e.preventDefault()}>
        <PointForm field={field} label={label} close={()=>setOpen(false)}/>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}

const names:Record<string,keyof CourseForm> = {
  Duration:'duration', 'Study and holiday breakdown':'holidayBreakdown','Study pattern':'studyPattern',
  'Teaching language':'teachingLanguage','Qualification level':'level','Course code':'code',
  Academic:'academic','English language':'language',Prerequisites:'prerequisites','Evidence you will need':'evidence',
}
function PointForm({field,label,close}:PointProps & {close:()=>void}) {
  const {creating,record,catalogue,apply}=useContext(Working)!
  const [uploading,setUploading]=useState(false)
  const [error,setError]=useState('')
  const [files,setFiles]=useState(record.downloads)
  const form=useForm<CourseForm>({defaultValues:courseDefaults(record)})
  const name: string = names[field] ?? field
  const index=Number(field.slice(7))
  function done(data:CourseForm) {
    try {
      const before=buildCourse(courseDefaults(record),catalogue,record)
      const after=buildCourse(data,catalogue,record)
      const changes=Object.fromEntries((Object.keys(after) as (keyof Course)[])
        .filter((key)=>JSON.stringify(after[key])!==JSON.stringify(before[key])).map((key)=>[key,after[key]]))
      const next={...record,...changes,updatedAt:new Date().toISOString()}
      if (creating) next.slug = data.slug.trim() || slugify(next.title)
      if (field==='downloads') {
        if (files.some((item)=>!item.title.trim())) return setError('Give each download a title.')
        next.downloads=files
      }
      apply(next)
      close()
    } catch(e){setError((e as Error).message)}
  }
  function controls(){
    if (field.startsWith('module-')) return <>
      <CourseField name={`modules.${index}.title`} label="Module title" required/>
      <CourseField name={`modules.${index}.code`} label="Code"/>
      <CourseField name={`modules.${index}.type`} label="Type"><option value="core">Core</option><option value="elective">Elective</option></CourseField>
      <CourseField name={`modules.${index}.summary`} label="Module summary" rows={3}/>
    </>
    if (field==='downloads') return <CourseDownloads files={files} setFiles={setFiles} library={catalogue.resources} busy={uploading} setBusy={setUploading}/>
    if (['placement','seo','credit'].includes(field)) return <ExtraFields field={field}/>
    if (creating && name === 'title') return <>
      <CourseField name="title" label="Course title" required rules={{onChange:(e)=>{
        if (!form.getFieldState('slug').isDirty && (!record.slug || record.slug === slugify(record.title))) form.setValue('slug',slugify(e.target.value))
      }}}/>
      <CourseField name="slug" label="Course URL slug" required hint="The permanent address is /courses/ followed by this slug." rules={{
        pattern:{value:/^[a-z0-9]+(?:-[a-z0-9]+)*$/,message:'Use lowercase letters, numbers and single hyphens.'},
        validate:(v)=>!['new','filters','constructor'].includes(String(v)) && !catalogue.courses.some((c)=>c.slug===v) || 'Choose a different URL.'
      }}/>
    </>
    switch(name){
      case 'details': case 'key-facts': return <Details catalogue={catalogue} course={creating ? undefined : record} uploading={setUploading}/>
      case 'image': return <ImageFields uploading={setUploading}/>
      case 'category': return <CourseField name="category" label="Category" required><option value="">Select a category</option>{catalogue.categories.map((item)=><option key={item.slug} value={item.slug}>{item.name}</option>)}</CourseField>
      case 'related': return catalogue.courses.filter((c)=>c.slug!==record.slug && catalogue.published.includes(c.slug)).map((c)=>
        <Checkbox key={c.slug} value={c.slug} {...form.register('related')} label={c.title}/>)
      case 'overview': return <><OverviewEditor/><CourseField name="purpose" label="Course purpose"/><CourseField name="intendedFor" label="Intended audience" rows={3}/></>
      case 'curriculum': return <Curriculum/>
      case 'entry-requirements': return <EntryRequirements/>
      case 'fees': case 'intakes': case 'offerings': case 'Delivery mode': case 'Campus': case 'Campuses':
        return <OfferingEditor campuses={catalogue.campuses}/>
      case 'pathways': return <><CourseField name="furtherStudy" label="Further study" rows={3}/><CourseField name="careers" label="Careers" rows={3}/><CourseField name="disclaimer" label="Disclaimer" rows={2}/></>
      case 'delivery': return <><CourseField name="teaching" label="Teaching methods" rows={3}/><CourseField name="assessment" label="Assessment types" rows={3}/><CourseField name="practical" label="Practical components" rows={3}/></>
      default: return <CourseField name={name as keyof CourseForm} label={label} required={name==='title'}
        rows={['domestic','international','teaching','assessment','practical','furtherStudy','careers','disclaimer','summary','purpose','outcomes','intendedFor','general','academic','prerequisites','evidence','language'].includes(name)?4:undefined}/>
    }
  }
  return <FormProvider {...form}>
    <form noValidate onSubmit={form.handleSubmit(done)} className="space-y-4">
      <h2 className="text-lg font-semibold">Edit {label}</h2>
      {controls()}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="sticky -bottom-5 flex justify-end gap-2 border-t border-line bg-surface py-3">
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button type="submit" disabled={uploading}>Done</Button>
      </div>
    </form>
  </FormProvider>
}
