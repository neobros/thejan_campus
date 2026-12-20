import type {
  Accreditation, Agent, Article, Campus, Course, CourseCategory, Department, EventItem,
  Faq, GalleryAlbum, InstitutionSettings, Navigation, OrientationSession, Page,
  Policy, Resource, Scholarship, StaffProfile, SupportService, Testimonial,
} from './types'

/** The content import format. The API derives summaries, links and filters after publication. */
export interface PublicContent {
  settings: InstitutionSettings
  navigation: Navigation
  pages: Page[]
  categories: CourseCategory[]
  courses: Course[]
  campuses: Campus[]
  articles: Omit<Article, 'related' | 'readingMinutes'>[]
  events: EventItem[]
  galleryAlbums: GalleryAlbum[]
  testimonials: Testimonial[]
  staff: StaffProfile[]
  accreditations: Accreditation[]
  agents: Agent[]
  scholarships: Scholarship[]
  supportServices: SupportService[]
  orientationSessions: OrientationSession[]
  resources: Resource[]
  policies: (Omit<Policy, 'relatedForms'> & { relatedFormSlugs: string[] })[]
  faqs: Faq[]
  departments: Department[]
}

export interface Overrides {
  courseOverrides: Record<string, { patch?: Partial<Course>; deleted?: boolean; updatedAt?: string }>
  extraCourses: Course[]
  categoryOverrides: Record<string, { enabled?: boolean }>
  published?: Partial<PublicContent>
}
