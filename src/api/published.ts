import type { CampusApi } from './contract'
import type { PublicContent } from './content'
import { ApiError } from './errors.ts'
import { courseSummary, isIntakeAvailable, toCampusSummary } from './catalogue.ts'
import { searchAll } from './search.ts'
import type {
  Article, ArticleSummary, Audience, CourseFilterOptions, CourseOption, CourseSummary, DeliveryMode, EventItem,
  EventSummary, FeeListing, IntakeListing, Paginated, Policy, PolicySummary,
} from './types'

type ArticleSeed = PublicContent['articles'][number]
type ReadApi = Pick<CampusApi, Exclude<keyof CampusApi, 'getDocumentRequirements' | 'getApplicationDraft'> & (`list${string}` | `get${string}` | 'search')>

const MODE_LABELS: Record<DeliveryMode, string> = { 'on-campus': 'On campus', online: 'Online', blended: 'Blended' }
const AUDIENCE_LABELS: Record<Audience, string> = { domestic: 'Domestic students', international: 'International students' }

const notFound = (what: string) => new ApiError(`${what} could not be found.`, 404)

function paginate<T>(items: T[], page = 1, pageSize = 9): Paginated<T> {
  const size = Math.max(1, Math.min(pageSize, 48))
  const pageCount = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(Math.max(1, page), pageCount)
  return { items: items.slice((current - 1) * size, current * size), total: items.length, page: current, pageSize: size, pageCount }
}

function readingMinutes(body: string) {
  return Math.max(1, Math.round(body.split(/\s+/).length / 200))
}

function toArticleSummary({ body: _body, seo: _seo, ...article }: ArticleSeed): ArticleSummary {
  return { ...article, readingMinutes: readingMinutes(_body) }
}

function toEventSummary(event: EventItem): EventSummary {
  const { description: _d, organiser: _o, registration: _r, accessibilityContact: _a, seo: _s, ...summary } = event
  return summary
}

/** Read operations shared by the HTTP server and the standalone preview. */
export function createPublicApi(data: PublicContent): ReadApi {
  const { settings, navigation, pages, categories, courses, campuses, articles, events, galleryAlbums, testimonials, staff,
    accreditations, agents, scholarships, supportServices, orientationSessions, resources, policies, faqs, departments } = data
  const sortedArticles = [...articles].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  const courseBySlug = new Map(courses.map((c) => [c.slug, c]))
  const respond = async <T>(produce: () => T) => produce()

  return {
    getSettings: () => respond(() => settings),
    getNavigation: () => respond(() => navigation),
    getPage: (path) => respond(() => {
      const page = pages.find((p) => p.slug === path)
      if (!page) throw notFound('Page')
      return page
    }),

    listCategories: () => respond(() => categories),
    getCategory: (slug) =>
      respond(() => {
        const category = categories.find((c) => c.slug === slug)
        if (!category) throw notFound('Study area')
        return category
      }),

    listCourses: (query) =>
      respond(() => {
        const terms = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean)
        const matches = courses.filter((course) => {
          if (query.category && course.category.slug !== query.category) return false
          if (query.level && course.level !== query.level) return false
          if (terms.length) {
            const haystack = [course.title, course.summary, course.code, course.category.name, course.level, ...course.modules.map((m) => m.title)]
              .join(' ')
              .toLowerCase()
            if (!terms.every((t) => haystack.includes(t))) return false
          }
          // Campus, audience, mode and intake filters must be satisfied by the same offering.
          if (query.campus || query.audience || query.mode || query.intake) {
            return course.offerings.some(
              (o) =>
                (!query.campus || o.campus.slug === query.campus) &&
                (!query.audience || o.audience === query.audience) &&
                (!query.mode || o.deliveryMode === query.mode) &&
                (!query.intake || o.intakes.some((i) => isIntakeAvailable(i) && i.startDate.startsWith(query.intake!))),
            )
          }
          return true
        })
        const summaries = matches.map(courseSummary)
        const sort = query.sort ?? 'title'
        summaries.sort((a, b) => {
          if (sort === 'next-intake') {
            const av = a.nextIntake?.startDate ?? '9999'
            const bv = b.nextIntake?.startDate ?? '9999'
            return av.localeCompare(bv) || a.title.localeCompare(b.title)
          }
          if (sort === 'level') return a.levelRank - b.levelRank || a.title.localeCompare(b.title)
          return a.title.localeCompare(b.title)
        })
        return paginate<CourseSummary>(summaries, query.page, query.pageSize ?? 9)
      }),

    getCourseFilterOptions: () =>
      respond<CourseFilterOptions>(() => {
        const levels = [...new Map(courses.map((c) => [c.level, c.levelRank])).entries()].sort((a, b) => a[1] - b[1])
        const months = new Set<string>()
        for (const course of courses)
          for (const offering of course.offerings)
            for (const intake of offering.intakes) if (isIntakeAvailable(intake)) months.add(intake.startDate.slice(0, 7))
        const audiences = (['domestic', 'international'] as Audience[]).filter((a) => settings.features[a])
        return {
          categories: categories.map((c) => ({ value: c.slug, label: c.name })),
          levels: levels.map(([level]) => ({ value: level, label: level })),
          campuses: campuses.map((c) => ({ value: c.slug, label: c.name })),
          modes: (Object.keys(MODE_LABELS) as DeliveryMode[]).map((value) => ({ value, label: MODE_LABELS[value] })),
          audiences: audiences.map((value) => ({ value, label: AUDIENCE_LABELS[value] })),
          intakeMonths: [...months].sort().map((value) => ({
            value,
            label: new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}-01T00:00:00Z`)),
          })),
        }
      }),

    getCourse: (slug) =>
      respond(() => {
        const course = courseBySlug.get(slug)
        if (!course) throw notFound('Course')
        return course
      }),

    listCourseOptions: () =>
      respond<CourseOption[]>(() =>
        courses
          .map((course) => ({
            slug: course.slug,
            title: course.title,
            level: course.level,
            code: course.code,
            category: course.category.name,
            offerings: course.offerings
              .map((o) => ({ ...o, intakes: o.intakes.filter(isIntakeAvailable) }))
              .filter((o) => o.intakes.length > 0),
          }))
          .filter((course) => course.offerings.length > 0)
          .sort((a, b) => a.title.localeCompare(b.title)),
      ),

    listIntakes: (query) =>
      respond<IntakeListing[]>(() => {
        const rows: IntakeListing[] = []
        for (const course of courses) {
          if (query.course && course.slug !== query.course) continue
          for (const offering of course.offerings) {
            if (query.campus && offering.campus.slug !== query.campus) continue
            if (query.audience && offering.audience !== query.audience) continue
            for (const intake of offering.intakes) {
              if (!query.includeUnavailable && !isIntakeAvailable(intake)) continue
              rows.push({
                ...intake,
                course: { slug: course.slug, title: course.title, level: course.level, code: course.code, category: course.category, image: course.image },
                campus: { slug: offering.campus.slug, name: offering.campus.name },
                audience: offering.audience,
                deliveryMode: offering.deliveryMode,
              })
            }
          }
        }
        return rows.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.course.title.localeCompare(b.course.title))
      }),

    listFees: (query) =>
      respond<FeeListing[]>(() =>
        courses.flatMap((course) =>
          query.course && course.slug !== query.course
            ? []
            : course.offerings
                .filter((o) => (!query.campus || o.campus.slug === query.campus) && (!query.audience || o.audience === query.audience))
                .map((o) => ({
                  offeringId: o.id,
                  course: { slug: course.slug, title: course.title, level: course.level, code: course.code },
                  campus: { slug: o.campus.slug, name: o.campus.name },
                  audience: o.audience,
                  deliveryMode: o.deliveryMode,
                  fee: o.fee,
                })),
        ),
      ),

    listCampuses: () => respond(() => campuses.map(toCampusSummary)),
    getCampus: (slug) =>
      respond(() => {
        const campus = campuses.find((c) => c.slug === slug)
        if (!campus) throw notFound('Campus')
        return campus
      }),

    listArticles: (query) =>
      respond(() =>
        paginate(
          sortedArticles.filter((a) => !query.category || a.category === query.category).map(toArticleSummary),
          query.page,
          query.pageSize ?? 9,
        ),
      ),
    getArticle: (slug) =>
      respond<Article>(() => {
        const article = articles.find((a) => a.slug === slug)
        if (!article) throw notFound('Article')
        const others = sortedArticles.filter((a) => a.slug !== slug)
        const related = [...others.filter((a) => a.category === article.category), ...others.filter((a) => a.category !== article.category)]
          .slice(0, 3)
          .map(toArticleSummary)
        return { ...article, readingMinutes: readingMinutes(article.body), related }
      }),

    listEvents: (query) =>
      respond(() => {
        const now = new Date().toISOString()
        const when = query.when ?? 'upcoming'
        const list = events
          .filter((e) => (when === 'upcoming' ? e.end >= now : e.end < now))
          .filter((e) => (!query.campus || e.campus?.slug === query.campus) && (!query.type || e.type === query.type))
          .sort((a, b) => (when === 'upcoming' ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start)))
          .map(toEventSummary)
        return paginate(list, query.page, query.pageSize ?? 9)
      }),
    getEvent: (slug) =>
      respond(() => {
        const event = events.find((e) => e.slug === slug)
        if (!event) throw notFound('Event')
        return event
      }),

    listGalleryAlbums: () => respond(() => galleryAlbums),
    listTestimonials: () => respond(() => testimonials),
    listStaff: () => respond(() => staff),
    listAccreditations: () => respond(() => accreditations),
    listAgents: () => respond(() => [...agents].sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name))),
    listScholarships: () =>
      respond(() => {
        const order = { open: 0, upcoming: 1, closed: 2 }
        return [...scholarships].sort((a, b) => order[a.status] - order[b.status] || a.closesAt.localeCompare(b.closesAt))
      }),

    listSupportServices: () => respond(() => supportServices),
    listOrientationSessions: () =>
      respond(() => {
        const now = new Date().toISOString()
        return orientationSessions.filter((s) => s.end >= now).sort((a, b) => a.start.localeCompare(b.start))
      }),
    listResources: (query) =>
      respond(() => {
        const q = query.q?.toLowerCase().trim()
        return resources.filter(
          (r) =>
            (!query.type || r.type === query.type) &&
            (!query.audience || r.audiences.includes('all') || r.audiences.includes(query.audience)) &&
            // An empty courseSlugs list means the document applies to every course.
            (!query.course || r.courseSlugs.length === 0 || r.courseSlugs.includes(query.course)) &&
            (!q || `${r.title} ${r.purpose}`.toLowerCase().includes(q)),
        )
      }),
    listPolicies: () =>
      respond<PolicySummary[]>(() =>
        policies
          .map(({ body: _b, file: _f, relatedFormSlugs: _r, contact: _c, seo: _s, ...summary }) => summary)
          .sort((a, b) => a.title.localeCompare(b.title)),
      ),
    getPolicy: (slug) =>
      respond<Policy>(() => {
        const policy = policies.find((p) => p.slug === slug)
        if (!policy) throw notFound('Policy')
        const { relatedFormSlugs, ...rest } = policy
        return { ...rest, relatedForms: resources.filter((r) => relatedFormSlugs.includes(r.slug)) }
      }),
    listFaqs: () => respond(() => faqs),
    listDepartments: () => respond(() => departments),

    search: (q) => respond(() => searchAll(q, data)),

  }
}
