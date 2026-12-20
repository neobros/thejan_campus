import type { PublicContent, Overrides } from './content'
import type { Audience, Campus, CampusSummary, Course, CourseOffering, CourseSummary, FeatureFlags, FeeBasis, Intake, IntakeStatus, Money, Navigation, NavLeaf } from './types'

/** Pages that only exist when the related service is offered (specification §4 "Conditional"). */
export const PAGE_FEATURES: Record<string, keyof FeatureFlags> = {
  'admissions/scholarships': 'scholarships',
  'admissions/credit-transfer': 'creditTransfer',
  international: 'international',
  'international/pre-arrival': 'international',
  'international/living-and-studying': 'international',
  'international/agents': 'agents',
  domestic: 'domestic',
}

const formatters = new Map<string, Intl.DateTimeFormat>()
export function campusDate(timezone: string) {
  if (!formatters.has(timezone)) formatters.set(timezone, new Intl.DateTimeFormat('sv-SE', { timeZone: timezone }))
  return formatters.get(timezone)!.format(new Date())
}

export function isIntakeAvailable(intake: Intake) {
  const today = campusDate(intake.timezone)
  return (intake.status === 'open' || intake.status === 'limited') && intake.applicationDeadline >= today && intake.startDate >= today
}

export function nextIntake(offerings: CourseOffering[]): CourseSummary['nextIntake'] {
  let best: { startDate: string; campus: { slug: string; name: string }; status: IntakeStatus } | null = null
  for (const offering of offerings) {
    for (const intake of offering.intakes) {
      if (!isIntakeAvailable(intake)) continue
      if (!best || intake.startDate < best.startDate) {
        best = { startDate: intake.startDate, campus: { slug: offering.campus.slug, name: offering.campus.name }, status: intake.status }
      }
    }
  }
  return best
}

export function feeFrom(offerings: CourseOffering[]) {
  const result: Partial<Record<Audience, Money & { basis: FeeBasis }>> = {}
  for (const offering of offerings) {
    if (!offering.fee) continue
    const current = result[offering.audience]
    if (!current || Number(offering.fee.tuition.amount) < Number(current.amount)) {
      result[offering.audience] = { ...offering.fee.tuition }
    }
  }
  return result
}

export function toCampusSummary(campus: Campus): CampusSummary {
  return {
    id: campus.id,
    slug: campus.slug,
    name: campus.name,
    city: campus.city,
    address: campus.address,
    summary: campus.summary,
    image: campus.image,
    studyAreas: campus.studyAreas,
    timezone: campus.timezone,
  }
}


export function courseSummary(course: Course): CourseSummary {
  const { id, slug, title, code, level, levelRank, category, summary, duration, image, featured, offerings } = course
  const campuses = new Map(offerings.map(({ campus }) => [campus.slug, { slug: campus.slug, name: campus.name }]))
  return {
    id, slug, title, code, level, levelRank, category, summary, duration, image, featured,
    campuses: [...campuses.values()],
    audiences: [...new Set(offerings.map((o) => o.audience))],
    deliveryModes: [...new Set(offerings.map((o) => o.deliveryMode))],
    nextIntake: nextIntake(offerings), feeFrom: feeFrom(offerings),
  }
}

function filterNavigation(nav: Navigation, settings: PublicContent['settings'], visible: (item: NavLeaf) => boolean): Navigation {
  const leaf = (items: NavLeaf[]) => items.filter(visible)
  const utility = leaf(nav.utility)
  if (settings.studentPortalUrl) utility.push({ label: 'Student portal', href: settings.studentPortalUrl })
  return {
    main: nav.main
      .filter(visible)
      .map((item) => ({ ...item, groups: item.groups?.map((g) => ({ ...g, items: leaf(g.items) })).filter((g) => g.items.length) })),
    utility,
    footer: nav.footer.map((col) => ({ ...col, links: leaf(col.links) })).filter((col) => col.links.length),
    legal: leaf(nav.legal),
  }
}


/** Resolve relationships once before any filtering, paging, search or admissions lookup. */
export function catalogue(seed: PublicContent, overrides: Overrides, includeHidden = false, assetBase = ''): PublicContent {
  const data = { ...seed, ...overrides.published }
  const settings = { ...data.settings, demo: seed.settings.demo }
  const enabled = (key?: keyof FeatureFlags) => !key || settings.features[key]
  const categories = data.categories.filter((c) => includeHidden || overrides.categoryOverrides[c.slug]?.enabled !== false)
  const categoryBySlug = new Map(categories.map((c) => [c.slug, c]))
  const campuses = data.campuses.map((campus) => ({
    ...campus, studyAreas: campus.studyAreas.flatMap(({ slug }) => {
      const category = categoryBySlug.get(slug)
      return category ? [{ slug, name: category.name }] : []
    }),
  }))
  const campusBySlug = new Map(campuses.map((c) => [c.slug, c]))
  const resources = new Map(data.resources.map((r) => [r.slug, r]))
  const merged = [...data.courses, ...overrides.extraCourses].flatMap((original) => {
    const edit = overrides.courseOverrides[original.slug]
    if (edit?.deleted && !includeHidden) return []
    const course = { ...original, ...edit?.patch, updatedAt: edit?.updatedAt ?? original.updatedAt }
    const category = categoryBySlug.get(course.category.slug)
    if (!category) return []
    const offerings = course.offerings.flatMap((o) => {
      const campus = campusBySlug.get(o.campus.slug)
      if (!campus || (!includeHidden && !enabled(o.audience))) return []
      const { slug, name, timezone } = campus
      const today = campusDate(timezone)
      const fee = o.fee && (includeHidden || (o.fee.validFrom <= today && (!o.fee.validTo || o.fee.validTo >= today))) ? o.fee : null
      return [{ ...o, campus: { slug, name, timezone }, fee, intakes: o.intakes.map((i) => ({ ...i, timezone })) }]
    })
    if (course.offerings.length && !offerings.length && !includeHidden) return []
    const image = course.image.src?.startsWith('/uploads/') ? { ...course.image, src: assetBase + course.image.src } : course.image
    const downloads = course.downloads.flatMap((item) => {
      if (item.slug === 'course-pdf-' + item.id && item.file.url === '/api/course-pdfs/' + item.id + '.pdf') {
        return [{ ...item, courseSlugs: [course.slug], file: { ...item.file, url: assetBase + item.file.url } }]
      }
      return resources.get(item.slug) ?? []
    })
    return [{ ...course, category: { slug: category.slug, name: category.name }, image, offerings, downloads }]
  })
  const summaries = new Map(merged.map((course) => [course.slug, courseSummary(course)]))
  const courses = merged.map((course) => ({
    ...course, ...summaries.get(course.slug)!,
    related: course.related.flatMap(({ slug }) => summaries.get(slug) ?? []),
  }))
  const pages = data.pages.filter((p) => enabled(PAGE_FEATURES[p.slug]))
  const visible = ({ feature, href }: Pick<NavLeaf, 'href' | 'feature'>) => {
    const path = href.split(/[?#]/)[0].replace(/^\//, '')
    if (!enabled(feature) || !enabled(PAGE_FEATURES[path])) return false
    if (path.startsWith('courses/category/')) return categoryBySlug.has(path.slice('courses/category/'.length))
    if (path.startsWith('courses/')) return summaries.has(path.slice('courses/'.length))
    return !seed.pages.some((p) => p.slug === path) || pages.some((p) => p.slug === path)
  }
  return {
    ...data, settings, courses, campuses,
    resources: [...data.resources, ...courses.flatMap((c) => c.downloads.filter((r) => r.slug === 'course-pdf-' + r.id))],
    categories: categories.map((c) => ({ ...c, courseCount: courses.filter((item) => item.category.slug === c.slug).length })),
    navigation: filterNavigation(data.navigation, settings, visible),
    pages: pages.map((page) => ({ ...page, blocks: page.blocks.map((block) =>
      block.type === 'linkCards' ? { ...block, items: block.items.filter(visible) } : block,
    ) })),
    agents: enabled('agents') ? data.agents : [],
    scholarships: enabled('scholarships') ? data.scholarships : [],
  }
}
