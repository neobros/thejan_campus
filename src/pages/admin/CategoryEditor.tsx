import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Pencil } from 'lucide-react'
import type { CourseCategory } from '@/api/types'
import { uploadImage, type AdminCatalogue } from '@/admin/adminApi'
import { resolveAsset } from '@/admin/overrides'
import { iconRegistry } from '@/components/ui/icon-names'
import { EditorHeader, useDraft } from './EditorHeader'

const lines = (text: string) => text.split('\n').map((s) => s.trim()).filter(Boolean)

export function CategoryEditor({category,catalogue}: {category:CourseCategory;catalogue:AdminCatalogue}) {
  const draft = useDraft('categories', catalogue.drafts.categories[category.slug]?.id)
  const [uploading,setUploading] = useState(false)
  const {register,handleSubmit,reset,setValue,watch,formState:{isDirty}} = useForm({defaultValues:{
    name:category.name, summary:category.summary, description:category.description, icon:category.icon,
    suitableFor:category.suitableFor.join('\n'), pathways:category.pathways.join('\n'),
    alt:category.image.alt, src:'', title:category.seo?.title || '', meta:category.seo?.description || '',
    social:category.seo?.image || '', noindex:category.seo?.noindex ?? false,
  }})
  const src = watch('src')
  return <form className="mx-auto max-w-3xl space-y-4" onSubmit={handleSubmit((fields) => draft.save({
    ...category, name:fields.name.trim(), summary:fields.summary, description:fields.description, icon:fields.icon,
    suitableFor:lines(fields.suitableFor), pathways:lines(fields.pathways),
    image:fields.src ? {src:resolveAsset(fields.src),alt:fields.alt} : {...category.image,alt:fields.alt},
    seo:{title:fields.title || undefined,description:fields.meta || undefined,image:fields.social || undefined,noindex:fields.noindex},
  },()=>reset(fields)))}>
    <EditorHeader title="Edit category" kind="categories" slug={category.slug} draft={draft} uploading={uploading} dirty={isDirty}/>
    <div className="space-y-5 rounded-2xl border border-line bg-surface p-6 shadow-card [&_label]:block [&_label]:text-sm [&_label]:font-semibold [&_input:not([type=checkbox])]:w-full [&_textarea]:w-full [&_input]:rounded-xl [&_textarea]:rounded-xl [&_input]:border [&_textarea]:border [&_input]:border-line [&_textarea]:border-line [&_input]:p-3 [&_textarea]:p-3 [&_input]:font-normal [&_textarea]:font-normal">
      <h2 className="flex items-center gap-2 font-semibold"><Pencil size={16}/>Category details</h2>
      <label>Category name<input required {...register('name')}/></label>
      <label>Icon <select className="rounded-xl border border-line bg-surface p-2" {...register('icon')}>{Object.keys(iconRegistry).map((key)=><option key={key}>{key}</option>)}</select></label>
      <label>Summary<textarea rows={3} {...register('summary')}/></label>
      <label>Description<textarea rows={5} {...register('description')}/></label>
      <label>Suitable for (one per line)<textarea rows={4} {...register('suitableFor')}/></label>
      <label>Pathways (one per line)<textarea rows={4} {...register('pathways')}/></label>
      {(src || category.image.src) && <img className="h-36 rounded-xl object-cover" src={resolveAsset(src || category.image.src) ?? undefined} alt="Category"/>}
      <label>Replace image<input type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif" onChange={async(e)=>{
        const file=e.target.files?.[0]
        if (!file) return
        setUploading(true)
        try { setValue('src',(await uploadImage(file)).url,{shouldDirty:true}) }
        catch(err){draft.setError((err as Error).message)}
        finally {setUploading(false)}
      }}/></label>
      <label>Image description<input {...register('alt')}/></label>
      <label>Search title<input {...register('title')}/></label>
      <label>Search description<textarea {...register('meta')}/></label>
      <label>Social image URL<input {...register('social')}/></label>
      <label><input type="checkbox" {...register('noindex')}/> Exclude from indexing</label>
    </div>
  </form>
}
