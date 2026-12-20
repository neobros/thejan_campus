import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { Course } from '@/api/types'
import { getAdminCatalogue, getToken, saveCoursePatch } from './adminApi'
import { invalidateOverrides, resolveAsset } from './overrides'

export function useAdminCatalogue() {
  return useQuery({ queryKey: ['admin', 'catalogue'], queryFn: getAdminCatalogue, retry: false, staleTime: 0 })
}

// A course change can also affect related courses, search, application choices and navigation.
const affected = new Set([
  'courses', 'course', 'course-options', 'course-filters', 'categories', 'category', 'search',
  'intakes', 'fees', 'campuses', 'campus', 'navigation', 'resources',
])

export function useRefreshCatalogue() {
  const qc = useQueryClient()
  return async function refresh() {
    invalidateOverrides()
    // Loaders use ensureQueryData, which could otherwise reuse an inactive hidden record.
    const predicate = ({ queryKey }: { queryKey: readonly unknown[] }) => affected.has(String(queryKey[0]))
    qc.removeQueries({ type: 'inactive', predicate })
    await Promise.all([
      qc.invalidateQueries({ predicate }),
      qc.invalidateQueries({ queryKey: ['admin', 'catalogue'] }),
    ])
  }
}

function matches(current: Course, patch: Partial<Course>) {
  return (Object.keys(patch) as (keyof Course)[]).every((key) => {
    if (key === 'image') return resolveAsset(current.image.src) === resolveAsset(patch.image?.src) && current.image.alt === patch.image?.alt
    return JSON.stringify(current[key]) === JSON.stringify(patch[key])
  })
}

/** Both inline and dashboard edits can be reversed while the success message is visible. */
export function usePublishCourse() {
  const refresh = useRefreshCatalogue()
  return async function publish(previous: Course, patch: Partial<Course>) {
    const token = getToken()
    const { slug } = previous
    await saveCoursePatch(slug, patch)
    await refresh()
    if (!token || token !== getToken()) return

    async function undo() {
      try {
        if (getToken() !== token) return
        // Avoid clobbering a subsequent edit by another staff member.
        const { courses } = await getAdminCatalogue()
        const current = courses.find((course) => course.slug === slug)
        if (getToken() !== token) return
        if (!current || !matches(current, patch)) {
          toast.error('The course has changed again. Review it before editing.')
          return
        }
        const reverse = Object.fromEntries((Object.keys(patch) as (keyof Course)[]).map((key) => [
          key, previous[key] ?? (key === 'featured' ? false : ''),
        ]))
        await saveCoursePatch(slug, reverse)
        await refresh()
        toast.success('Course changes undone.')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not undo the change.')
      }
    }

    toast.success('Course saved', {
      description: patch.title ?? previous.title,
      duration: 12000,
      action: { label: 'Undo', onClick: undo },
    })
  }
}
