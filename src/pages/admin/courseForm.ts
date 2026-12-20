import type { Campus, Course, CourseCategory, CourseOffering, CourseSummary } from '@/api/types'
import { uuid } from '@/lib/ids'

export type Catalogue = { courses: Course[]; categories: CourseCategory[]; campuses: Campus[] }

const lines = (items?: string[]) => items?.join('\n') ?? ''
const items = (value: string) => [...new Set(value.split('\n').map((line) => line.trim()).filter(Boolean))]

/** New records start blank. In particular they never inherit another course's claims or tuition. */
export function courseDefaults(course?: Course) {
  const entry = course?.entryRequirements
  return {
    title: course?.title ?? '',
    code: course?.code ?? '',
    slug: course?.slug ?? '',
    category: course?.category.slug ?? '',
    level: course?.level ?? '',
    levelRank: course?.levelRank ?? 1,
    featured: course?.featured ?? false,
    duration: course?.duration ?? '',
    teachingLanguage: course?.teachingLanguage ?? '',
    studyPattern: course?.studyPattern ?? '',
    holidayBreakdown: course?.holidayBreakdown ?? '',
    summary: course?.summary ?? '',
    overview: course?.overview ?? '',
    purpose: course?.purpose ?? '',
    intendedFor: lines(course?.intendedFor),
    outcomes: lines(course?.outcomes),
    modules: course?.modules ?? [],
    moduleNote: course?.moduleNote ?? '',
    general: lines(entry?.general),
    academic: lines(entry?.academic),
    language: lines(entry?.language),
    age: entry?.age ?? '',
    prerequisites: lines(entry?.prerequisites),
    evidence: lines(entry?.evidence),
    domestic: lines(entry?.audienceNotes.domestic),
    international: lines(entry?.audienceNotes.international),
    teaching: lines(course?.delivery.teachingMethods),
    assessment: lines(course?.delivery.assessmentTypes),
    practical: course?.delivery.practical ?? '',
    furtherStudy: lines(course?.pathways.furtherStudy),
    careers: lines(course?.pathways.careers),
    disclaimer: course?.pathways.disclaimer ?? '',
    related: course?.related.map((related) => related.slug) ?? [],
    offerings: course?.offerings ?? [],
    placementEnabled: !!course?.placement,
    placementRequired: course?.placement?.required ?? false,
    placementSummary: course?.placement?.summary ?? '',
    placementDuration: course?.placement?.duration ?? '',
    placementPrerequisites: course?.placement?.prerequisites ?? '',
    placementCosts: course?.placement?.costs ?? '',
    placementArrangedBy: course?.placement?.arrangedBy ?? '',
    creditEnabled: !!course?.creditTransfer,
    creditAvailable: course?.creditTransfer?.available ?? false,
    creditSummary: course?.creditTransfer?.summary ?? '',
    creditEvidence: lines(course?.creditTransfer?.evidence),
    seoTitle: course?.seo?.title ?? '',
    seoDescription: course?.seo?.description ?? '',
    seoImage: course?.seo?.image ?? '',
    noindex: course?.seo?.noindex ?? false,
    uploadedImage: '',
    alt: course?.image.alt ?? '',
  }
}

export type CourseForm = ReturnType<typeof courseDefaults>

function asSummary(course: Course): CourseSummary {
  const { id, slug, title, code, level, levelRank, category, summary, duration, deliveryModes, audiences, campuses, nextIntake, feeFrom, image, featured } = course
  return { id, slug, title, code, level, levelRank, category, summary, duration, deliveryModes, audiences, campuses, nextIntake, feeFrom, image, featured }
}

function normalizeOffering(value: CourseOffering, campuses: Campus[], previous?: CourseOffering) {
  const site = campuses.find((campus) => campus.slug === value.campus.slug)
  if (!site) throw new Error('Select a campus for every offering.')
  const { slug, name, timezone } = site
  const campus = { slug, name, timezone }
  const intakes = value.intakes.map((intake) => ({ ...intake, timezone, offeringId: value.id }))
  let fee = value.fee
  if (fee) {
    fee = {
      ...fee,
      audience: value.audience,
      validTo: fee.validTo || null,
      tuition: { ...fee.tuition, currency: fee.tuition.currency.trim().toUpperCase() },
    }
    if (previous?.fee && JSON.stringify(fee) !== JSON.stringify(previous.fee)) {
      fee.version = previous.fee.version + 1
    }
  }
  return { ...value, campus, intakes, fee }
}

export function buildCourse(input: CourseForm, catalogue: Catalogue, previous?: Course): Course {
  const category = catalogue.categories.find((c) => c.slug === input.category)
  if (input.category && !category) throw new Error('Select a study area.')
  const offerings = input.offerings.map((o) => normalizeOffering(o, catalogue.campuses, previous?.offerings.find((p) => p.id === o.id)))
  const refs = offerings.map(({ campus }) => [campus.slug, { slug: campus.slug, name: campus.name }] as const)
  const related = input.related.flatMap((slug) => {
    const course = catalogue.courses.find((c) => c.slug === slug && c.slug !== input.slug)
    return course ? [asSummary(course)] : []
  })
  return {
    ...previous,
    id: previous?.id ?? uuid(),
    slug: previous?.slug ?? input.slug,
    title: input.title.trim(),
    code: input.code.trim() || null,
    category: { slug: category?.slug ?? '', name: category?.name ?? '' },
    level: input.level.trim(),
    levelRank: input.levelRank,
    duration: input.duration.trim(),
    teachingLanguage: input.teachingLanguage.trim(),
    studyPattern: input.studyPattern.trim(),
    holidayBreakdown: input.holidayBreakdown.trim(),
    featured: input.featured,
    image: { ...(input.uploadedImage ? { src: input.uploadedImage } : previous?.image ?? category?.image), alt: input.alt.trim() },
    summary: input.summary.trim(),
    overview: input.overview.trim(),
    purpose: input.purpose.trim(),
    intendedFor: items(input.intendedFor),
    outcomes: items(input.outcomes),
    modules: input.modules.map((item) => ({ ...item, title: item.title.trim() })),
    moduleNote: input.moduleNote.trim(),
    entryRequirements: {
      general: items(input.general),
      academic: items(input.academic),
      language: items(input.language),
      age: input.age.trim() || null,
      prerequisites: items(input.prerequisites),
      evidence: items(input.evidence),
      audienceNotes: { domestic: items(input.domestic), international: items(input.international) },
    },
    delivery: {
      teachingMethods: items(input.teaching),
      assessmentTypes: items(input.assessment),
      practical: input.practical.trim(),
    },
    pathways: { furtherStudy: items(input.furtherStudy), careers: items(input.careers), disclaimer: input.disclaimer.trim() },
    placement: input.placementEnabled ? {required: input.placementRequired, summary: input.placementSummary, duration: input.placementDuration, prerequisites: input.placementPrerequisites, costs: input.placementCosts, arrangedBy: input.placementArrangedBy} : null,
    creditTransfer: input.creditEnabled ? {available: input.creditAvailable, summary: input.creditSummary, evidence: items(input.creditEvidence)} : null,
    seo: {title: input.seoTitle || undefined, description: input.seoDescription || undefined, image: input.seoImage || undefined, noindex: input.noindex},
    downloads: previous?.downloads ?? [],
    offerings,
    campuses: [...new Map(refs).values()],
    deliveryModes: [...new Set(offerings.map((o) => o.deliveryMode))],
    audiences: [...new Set(offerings.map((o) => o.audience))],
    // Public catalogue reads derive tuition and next intake from the active offerings.
    feeFrom: {},
    nextIntake: null,
    related,
    updatedAt: new Date().toISOString(),
  }
}
