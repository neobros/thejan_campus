import { uploadImage } from '@/admin/adminApi'
import { resolveAsset } from '@/admin/overrides'
import { SmartImage } from '@/components/ui/SmartImage'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { Controller, useFieldArray, useFormContext, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import type { Course } from '@/api/types'
import { Button } from '@/components/ui/Button'
import { Checkbox, Fieldset } from '@/components/ui/form'
import { slugify } from '@/lib/ids'
import { CourseField } from './CourseFields'
import { type Catalogue, type CourseForm } from './courseForm'


export function Details({ catalogue, course, uploading }: { uploading: (busy:boolean) => void; catalogue: Catalogue; course?: Course }) {
  const { register, setValue, getFieldState, control } = useFormContext<CourseForm>()
  const category = useWatch({ control, name: 'category' })
  const uploaded = useWatch({control,name:'uploadedImage'})
  const image = course?.image ?? catalogue.categories.find((item) => item.slug === category)?.image
  const related = catalogue.courses.filter((record) => record.slug !== course?.slug)
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <CourseField name="title" label="Course title" required rules={{
          onChange: (event) => {
            if (!course && !getFieldState('slug').isDirty) setValue('slug', slugify(event.target.value))
          },
        }} />
        {course ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-ink">Course path</p>
            <p className="break-all rounded-xl bg-surface-muted px-4 py-3 text-sm text-ink-muted">/courses/{course.slug}</p>
          </div>
        ) : (
          <CourseField name="slug" label="Course URL slug" required hint="This becomes the permanent path after /courses/." rules={{
            pattern: { value: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, message: 'Use lowercase letters, digits and single hyphens.' },
            validate: (slug) => (slug !== 'new' && !catalogue.courses.some((record) => record.slug === slug)) || 'This path is already in use.',
          }} />
        )}
        <CourseField name="category" label="Study area" required rules={{
          onChange: (event) => {
            if (!course) setValue('alt', catalogue.categories.find((c) => c.slug === event.target.value)?.image.alt ?? '')
          },
        }}>
          <option value="">Select a study area</option>
          {catalogue.categories.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
        </CourseField>
        <CourseField name="code" label="Course code" />
        <CourseField name="level" label="Qualification level" />
        <CourseField name="levelRank" label="Qualification sort order" required type="number" hint="Lower numbers list introductory levels first."
          rules={{ validate: (value) => Number.isInteger(value) && Number(value) >= 0 || 'Enter a non-negative whole number.' }} />
        <CourseField name="duration" label="Duration" />
        <CourseField name="teachingLanguage" label="Teaching language" />
        <CourseField name="studyPattern" label="Study pattern" />
        <CourseField name="holidayBreakdown" label="Study and holiday breakdown" />
      </div>
      <CourseField name="summary" label="Course summary" rows={3} />
      {(course || category) && (<>
        {(uploaded || image) && <SmartImage image={uploaded ? {src:resolveAsset(uploaded),alt:''} : image!} className="aspect-video max-w-60 rounded-xl" sizes="240px"/>}
        <ImageFields uploading={uploading}/>
      </>)}
      <Checkbox {...register('featured')} label="Feature this course on the homepage" className="py-2" />
      {related.length > 0 && (
        <Fieldset legend="Related courses">
          <Controller name="related" render={({ field }) => (
            <div className="grid gap-x-5 sm:grid-cols-2">
              {related.map(({ title, slug }) => (
                <Checkbox key={slug} label={title} checked={field.value.includes(slug)} className="min-h-10 py-2"
                  onChange={(event) => field.onChange(event.target.checked ? [...field.value, slug] : field.value.filter((value: string) => value !== slug))} />
              ))}
            </div>
          )} />
        </Fieldset>
      )}
    </div>
  )
}

export function Curriculum() {
  const { control } = useFormContext<CourseForm>()
  const { fields, append, move, remove } = useFieldArray({ control, name: 'modules' })
  return (
    <div className="space-y-5">
      <CourseField name="outcomes" label="Learning outcomes" rows={4} hint="Add one outcome per line." />
      <div className="grid gap-4 sm:grid-cols-2">
        <CourseField name="teaching" label="Teaching methods" rows={3} hint="Add one method per line." />
        <CourseField name="assessment" label="Assessment types" rows={3} hint="Add one type per line." />
      </div>
      <CourseField name="practical" label="Practical components" rows={2} />
      <CourseField name="moduleNote" label="Curriculum note" />
      {fields.map((item, i) => (
        <fieldset key={item.id} className="min-w-0 space-y-3 rounded-2xl border border-line bg-surface p-4">
          <legend className="px-2 font-semibold text-primary-ink">Module {i + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
            <CourseField name={`modules.${i}.title`} label="Module title" required />
            <CourseField name={`modules.${i}.code`} label="Code" />
            <CourseField name={`modules.${i}.type`} label="Type" required>
              <option value="core">Core</option>
              <option value="elective">Elective</option>
            </CourseField>
          </div>
          <CourseField name={`modules.${i}.summary`} label="Module summary" />
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="icon" disabled={i === 0} aria-label={`Move module ${i + 1} up`} onClick={() => move(i, i - 1)}>
              <ArrowUp aria-hidden className="size-4" />
            </Button>
            <Button variant="secondary" size="icon" disabled={i === fields.length - 1} aria-label={`Move module ${i + 1} down`} onClick={() => move(i, i + 1)}>
              <ArrowDown aria-hidden className="size-4" />
            </Button>
            <Button variant="ghost" className="ml-auto text-danger" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => remove(i)}>
              Remove<span className="sr-only">module {i + 1}</span>
            </Button>
          </div>
        </fieldset>
      ))}
      <Button variant="secondary" icon={<Plus aria-hidden className="size-4" />} onClick={() => append({ title: '', type: 'core' })}>
        Add module
      </Button>
    </div>
  )
}

export function EntryRequirements() {
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-muted">Use approved entry criteria only. Separate items with a new line.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <CourseField name="general" label="General requirements" rows={3} />
        <CourseField name="academic" label="Academic requirements" rows={3} />
        <CourseField name="language" label="Language requirements" rows={3} />
        <CourseField name="prerequisites" label="Prerequisites" rows={3} />
        <CourseField name="evidence" label="Evidence" rows={3} />
        <CourseField name="age" label="Age requirement" />
        <CourseField name="domestic" label="Domestic student notes" rows={3} />
        <CourseField name="international" label="International student notes" rows={3} />
      </div>
    </div>
  )
}


export function ImageFields({uploading}: {uploading:(busy:boolean)=>void}) {
  const {setValue}=useFormContext<CourseForm>()
  return <>
        <label className="block text-sm font-semibold">Course image
          <input type="file" className="mt-2 block w-full" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            uploading(true)
            try { setValue('uploadedImage', (await uploadImage(file)).url, { shouldDirty: true }) }
            catch (error) { toast.error((error as Error).message) }
            finally { uploading(false) }
          }} />
        </label>
        <CourseField name="alt" label="Image description" />

  </>
}

export function ExtraFields({field}: {field:string}) {
  const form=useFormContext<CourseForm>()
  return <>
    {(!field || field==='placement') && <>
            <Checkbox {...form.register('placementEnabled')} label="Show placement information"/>
            <Checkbox {...form.register('placementRequired')} label="Placement is required"/>
            <CourseField name="placementSummary" label="Placement summary" rows={3}/>
            <CourseField name="placementDuration" label="Placement duration"/>
            <CourseField name="placementPrerequisites" label="Placement prerequisites"/>
            <CourseField name="placementCosts" label="Placement costs"/>
            <CourseField name="placementArrangedBy" label="Arranged by"/>
    </>}
    {(!field || field==='credit') && <>
            <Checkbox {...form.register('creditEnabled')} label="Show credit transfer information"/>
            <Checkbox {...form.register('creditAvailable')} label="Credit transfer available"/>
            <CourseField name="creditSummary" label="Credit transfer summary"/>
            <CourseField name="creditEvidence" label="Evidence (one per line)" rows={3}/>
    </>}
    {(!field || field==='seo') && <>
            <CourseField name="seoTitle" label="Search title"/>
            <CourseField name="seoDescription" label="Search description" rows={3}/>
            <CourseField name="seoImage" label="Social image URL"/>
            <Checkbox {...form.register('noindex')} label="Exclude from search indexing"/>

    </>}
  </>
}
