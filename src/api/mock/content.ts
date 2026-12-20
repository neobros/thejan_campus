import type { PublicContent } from '../content'
import { campuses, categories, courses } from './catalogue'
import { accreditations } from './data/accreditations'
import { agents } from './data/agents'
import { articles } from './data/articles'
import { events } from './data/events'
import { faqs } from './data/faqs'
import { galleryAlbums } from './data/gallery'
import { navigation } from './data/navigation'
import { pages } from './data/pages'
import { staff } from './data/people'
import { policies, resources } from './data/resources'
import { scholarships } from './data/scholarships'
import { settings } from './data/settings'
import { departments, orientationSessions, supportServices } from './data/support'
import { testimonials } from './data/testimonials'

export const demoContent: PublicContent = {
  settings: { ...settings, demo: true }, navigation, pages, categories, courses, campuses, articles, events,
  galleryAlbums, testimonials, staff, accreditations, agents, scholarships, supportServices,
  orientationSessions, resources, policies, faqs, departments,
}
