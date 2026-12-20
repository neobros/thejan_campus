import { resolve } from 'node:path'
import { Router } from 'express'
import { check, currentContent, getCatalogue, getPublicApi } from '../catalogue.js'
import { config } from '../config.js'

export const contentRouter = Router()
const get = (path, handler) => contentRouter.get(path, (req, res, next) =>
  Promise.resolve().then(() => handler(req, res)).catch(next))

// Only files linked from currently published, visible courses can be downloaded.
get('/api/course-pdfs/:file', async (req, res) => {
  const file = req.params.file
  check(/^[a-f0-9-]{36}\.pdf$/.test(file), 'File not found.', 404)
  const { courses } = await getCatalogue()
  const item = courses.flatMap((c) => c.downloads).find((r) => r.id + '.pdf' === file && r.file.url === config.publicUrl + '/api/course-pdfs/' + file)
  check(item, 'File not found.', 404)
  const name = item.title.replace(/[^a-z0-9 -]/gi, '').trim().slice(0,100) || 'Course guide'
  res.set('Cache-Control', 'private, no-store')
  res.set('Content-Security-Policy', "sandbox; default-src 'none'")
  res.download(resolve(config.dataDir, 'course-pdfs', file), name + '.pdf')
})

// The standalone mock may opt into local edits. Never expose the raw overlay in production.
if (!config.production) get('/api/content/overrides', async (_req, res) => {
  const { courseOverrides, categoryOverrides, extraCourses, published } = await currentContent()
  const visible = new Set((await getCatalogue()).courses.map((c) => c.slug))
  const edits = Object.fromEntries(Object.entries(courseOverrides).map(([slug, edit]) =>
    [slug, visible.has(slug) ? edit : { deleted: true }]))
  res.json({ courseOverrides: edits, categoryOverrides, extraCourses: extraCourses.filter((c) => visible.has(c.slug)), published })
})

const reads = {
  settings: 'getSettings', navigation: 'getNavigation', 'course-categories': 'listCategories',
  'courses/filters': 'getCourseFilterOptions', 'course-options': 'listCourseOptions', campuses: 'listCampuses',
  gallery: 'listGalleryAlbums', testimonials: 'listTestimonials', staff: 'listStaff', accreditations: 'listAccreditations',
  agents: 'listAgents', scholarships: 'listScholarships', 'support-services': 'listSupportServices',
  'orientation-sessions': 'listOrientationSessions', policies: 'listPolicies', faqs: 'listFaqs', departments: 'listDepartments',
}
const details = {
  'course-categories': 'getCategory', courses: 'getCourse', campuses: 'getCampus', articles: 'getArticle', events: 'getEvent', policies: 'getPolicy',
}
const lists = {
  courses: ['listCourses', 'q category level campus mode audience intake sort page pageSize'],
  intakes: ['listIntakes', 'course campus audience includeUnavailable'],
  fees: ['listFees', 'course campus audience'],
  articles: ['listArticles', 'category page pageSize'],
  events: ['listEvents', 'campus type when page pageSize'],
  resources: ['listResources', 'q type audience course'],
}
const allowed = {
  sort: ['title', 'level', 'next-intake'], when: ['upcoming', 'past'],
  mode: ['on-campus', 'online', 'blended'], audience: ['domestic', 'international'], includeUnavailable: ['true', 'false'],
}
function parse(query, fields) {
  const result = {}
  for (const [key, value] of Object.entries(query)) {
    check(fields.split(' ').includes(key) && typeof value === 'string' && value.length <= 256, 'Invalid query parameter.')
    if (allowed[key]) check(allowed[key].includes(value), 'Invalid ' + key)
    if (key === 'page' || key === 'pageSize') {
      check(/^[1-9]\d{0,6}$/.test(value), 'Invalid page number or size.')
      result[key] = Number(value)
    } else result[key] = key === 'includeUnavailable' ? value === 'true' : value
  }
  return result
}
for (const [path, method] of Object.entries(reads)) {
  get('/api/' + path, async (_req, res) => res.json(await (await getPublicApi())[method]()))
}
for (const [path, method] of Object.entries(details)) {
  get('/api/' + path + '/:slug', async (req, res) => res.json(await (await getPublicApi())[method](req.params.slug)))
}
for (const [path, [method, fields]] of Object.entries(lists)) {
  get('/api/' + path, async (req, res) => res.json(await (await getPublicApi())[method](parse(req.query, fields))))
}
get('/api/pages', async (req, res) => res.json(await (await getPublicApi()).getPage(parse(req.query, 'path').path)))
get('/api/search', async (req, res) => {
  const results = await (await getPublicApi()).search(parse(req.query, 'q').q || '')
  res.json(config.coursesOnly ? results.filter(item => item.type === 'course') : results)
})

get('/sitemap.xml', async (_req, res) => {
  const data = await getCatalogue()
  const paths = new Set(config.coursesOnly ? ['/courses', '/apply'] : ['/'])
  const sections = { pages: '', courses: 'courses/', categories: 'courses/category/', campuses: 'campuses/', articles: 'news/', events: 'events/', policies: 'policies/' }
  for (const [name, prefix] of Object.entries(sections)) {
    if (config.coursesOnly && !['courses', 'categories'].includes(name)) continue
    for (const item of data[name]) {
      if (!item.seo?.noindex && !['home', 'search', 'admin', 'apply/confirmation'].includes(item.slug)) paths.add('/' + prefix + item.slug)
    }
  }
  const urls = data.settings.demo ? [] : [...paths].map((path) => '<url><loc>' + config.siteUrl + path + '</loc></url>')
  res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.join('') + '</urlset>')
})
