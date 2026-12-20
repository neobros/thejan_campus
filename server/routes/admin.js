import { verifiedMime } from '../intake/documents.js'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import multer from 'multer'
import sharp from 'sharp'
import { config } from '../config.js'
import { getStore } from '../store/index.js'
import { allow, profile, requireAdmin, signToken } from '../middleware/auth.js'
import { check, currentContent, editableData, seed, validateContent } from '../catalogue.js'

export const adminRouter = Router()
const router = Router()
adminRouter.use('/api/admin', router)
const wrap = (fn) => (req, res, next) => getStore().then((store) => fn(req, res, store)).catch(next)
const attempts = new Map()
setInterval(() => attempts.clear(), 60000).unref()
router.post('/login', wrap(async (req, res, store) => {
  const n = (attempts.get(req.ip) || 0) + 1
  attempts.set(req.ip, n)
  check(n <= 15, 'Please wait a minute and try again.', 429)
  const admin = await store.findAdmin(String(req.body?.username || ''))
  check(admin && !admin.disabled && await bcrypt.compare(String(req.body?.password || ''), admin.passwordHash), 'Incorrect username or password.', 401)
  res.json({ token: signToken(admin), ...profile(admin) })
}))
router.use(requireAdmin)
router.get('/me', (req, res) => res.json({ username: req.admin.sub, roles: req.admin.roles }))
router.get('/users', allow(), wrap(async (_, res, store) => res.json((await store.listAdmins()).map(profile))))
router.get('/audit', allow(), wrap(async (_, res, store) => res.json(await store.listAudit())))

// Serialize edits so concurrent requests cannot validate against the same old catalogue.
let queue = Promise.resolve()
const edit = (fn) => wrap((req, res, store) => {
  const task = queue.then(async () => {
    const result = await fn(req, store)
    await store.log({ at: new Date().toISOString(), actor: req.admin.sub, action: req.method + ' ' + req.path })
    res.json(result ?? { ok: true })
  })
  queue = task.catch(() => {})
  return task
})
router.put('/users/:username', allow(), edit(async (req, store) => {
  const { username } = req.params
  const { roles, password, disabled } = req.body || {}
  check(/^[a-zA-Z0-9_.-]{3,60}$/.test(username) && username !== req.admin.sub, 'Choose another valid username.')
  check(Array.isArray(roles) && roles.length && roles.every((r) => ['admin','manager','officer','editor','approver'].includes(r)), 'Choose valid roles.')
  const previous = await store.findAdmin(username)
  check((previous && !password) || (typeof password === 'string' && password.length >= 12 && Buffer.byteLength(password) <= 72), 'Use a password of 12–72 bytes.')
  const passwordHash = password ? await bcrypt.hash(password, 12) : previous.passwordHash
  if (previous) await store.updateAdmin(username, { roles, passwordHash, disabled: disabled === true })
  else await store.createAdmin(username, passwordHash, roles)
}))

router.use(allow('approver', 'editor'))
router.get('/content/:section', wrap(async (req, res, store) => {
  const { section } = req.params
  check(Object.hasOwn(seed, section) && section !== 'courses', 'Unknown section.')
  const history = (await store.listRevisions()).filter((r) => r.section === section).reverse()
  res.json({ data: editableData(await currentContent())[section], history })
}))
router.post('/content/:section', edit(async (req, store) => {
  const { section } = req.params
  const { state, data, previous, publishAt } = req.body || {}
  check(Object.hasOwn(seed, section) && section !== 'courses', 'Unknown section.')
  const last = (await store.listRevisions()).filter((r) => r.section === section).at(-1)
  check(last?.id === previous, 'Section changed. Refresh before saving.', 409)
  check(['draft','review','published'].includes(state), 'Invalid state.')
  if (state === 'published') {
    check(req.admin.roles.some((r) => ['admin','approver'].includes(r)), 'Approval required.', 403)
    check(last?.state === 'review' && JSON.stringify(last.data) === JSON.stringify(data), 'Submit the exact revision for review first.')
  }
  const at = new Date().toISOString()
  if (publishAt) check(Number.isFinite(Date.parse(publishAt)), 'Invalid publication time.')
  validateContent({ ...editableData(await currentContent()), [section]: data })
  await store.saveRevision({ section, id: randomUUID(), actor: req.admin.sub, state, data, at, publishAt: publishAt ? new Date(publishAt).toISOString() : at })
}))

const upload = multer({ limits: { fileSize: config.maxUploadBytes, files: 1 } })
router.post('/uploads', upload.single('file'), wrap(async (req, res) => {
  check(req.file, 'Choose an image.')
  const image = sharp(req.file.buffer, { limitInputPixels: 40000000 })
  const meta = await image.metadata().catch(() => null)
  check(['jpeg','png','webp','gif','heif'].includes(meta?.format), 'Unsupported image.')
  const dir = resolve(config.root, config.uploadDir)
  await mkdir(dir, { recursive: true })
  const name = randomUUID() + '.webp'
  const { width, height } = await image.rotate().resize({ width: 2400, withoutEnlargement: true }).webp().toFile(resolve(dir, name))
  res.status(201).json({ url: '/uploads/' + name, width, height })
}))

router.use(allow('approver'))

const maxPdfSize = 10 * 1024 * 1024
const pdfUpload = multer({ limits: { files: 1, fileSize: maxPdfSize + 1, fields: 0 } })
router.post('/course-pdfs', pdfUpload.single('file'), wrap(async (req, res) => {
  const file = req.file
  check(file && file.size <= maxPdfSize && verifiedMime(file) === 'application/pdf', 'Choose a PDF up to 10 MB.', 422)
  const id = randomUUID()
  const dir = resolve(config.dataDir, 'course-pdfs')
  await mkdir(dir, { recursive: true })
  await writeFile(resolve(dir, id + '.pdf'), file.buffer, { flag: 'wx', mode: 0o600 })
  res.status(201).json({ id, url: '/api/course-pdfs/' + id + '.pdf', sizeBytes: file.size })
}))
// Keep saved catalogue versions private. Only an explicit publish copies them into public content.
async function versions(store) {
  const latest = new Map()
  for (const row of await store.listRevisions()) {
    if (row.section === 'catalogue') latest.set(row.kind + '/' + row.slug, row)
  }
  return latest
}

router.get('/catalogue', wrap(async (_, res, store) => {
  const overrides = await currentContent()
  const { courses, categories, campuses, resources } = editableData(overrides)
  const rows = await versions(store)
  const drafts = { courses: {}, categories: {} }
  const records = new Map(courses.map((course) => [course.slug, course]))
  for (const row of rows.values()) {
    if (row.state === 'removed') records.delete(row.slug)
    if (row.state !== 'saved') continue
    drafts[row.kind][row.slug] = { id: row.id, data: row.data, at: row.at }
    if (row.kind === 'courses' && !records.has(row.slug)) records.set(row.slug, row.data)
  }
  res.json({ courses: [...records.values()], categories, campuses, resources, overrides, drafts,
    published: courses.map((course) => course.slug) })
}))

router.put('/drafts/:kind/:slug', edit(async (req, store) => {
  const { kind, slug } = req.params
  const { data, previous } = req.body || {}
  check(['courses', 'categories'].includes(kind) && slug === data?.slug && slug !== 'filters' && slug !== 'new', 'Invalid record.')
  const last = (await versions(store)).get(kind + '/' + slug)
  check((last?.state === 'saved' ? last.id : null) === (previous ?? null), 'Another edit was saved. Reload to review it.', 409)
  const current = editableData(await currentContent())
  const original = current[kind].find((item) => item.slug === slug)
  check(original ? original.id === data.id : kind === 'courses', 'This path is already in use.', 409)
  check(last?.state !== 'removed' || !original, 'This path has been retired. Choose a new path.', 409)
  if (kind === 'categories') check(data.name?.trim(), 'Enter a category name.')
  validateContent({ ...current, [kind]: [...current[kind].filter((item) => item.slug !== slug), data] }, kind === 'courses' ? data : undefined)
  const id = randomUUID()
  await store.saveRevision({ id, section: 'catalogue', kind, slug, state: 'saved', data, actor: req.admin.sub, at: new Date().toISOString() })
  return { id }
}))

router.post('/drafts/:kind/:slug/publish', edit(async (req, store) => {
  const { kind, slug } = req.params
  const last = (await versions(store)).get(kind + '/' + slug)
  check(last?.state === 'saved' && last.id === req.body?.id, 'Save your changes before publishing. Reload if another editor changed the draft.', 409)
  const current = editableData(await currentContent())
  const original = current[kind].find((item) => item.slug === slug)
  const items = original ? current[kind].map((item) => item.slug === slug ? last.data : item) : [...current[kind], last.data]
  validateContent({ ...current, [kind]: items })
  const at = new Date().toISOString()
  if (kind === 'categories') {
    await store.saveRevision({ id: randomUUID(), section: kind, state: 'published', data: items, actor: req.admin.sub, at, publishAt: at })
  } else if (original) await store.upsertCourseOverride(slug, last.data)
  else await store.addExtraCourse(last.data)
  await store.saveRevision({ id: randomUUID(), section: 'catalogue', kind, slug, state: 'released', actor: req.admin.sub, at })
}))
router.post('/courses', edit(async (req, store) => {
  const data = editableData(await currentContent())
  const course = req.body?.course
  check(course?.slug && course.slug !== 'filters', 'Choose a course slug.')
  check(!data.courses.some((c) => c.slug === course.slug), 'Course slug already exists.', 409)
  validateContent({ ...data, courses: [...data.courses, course] })
  await store.addExtraCourse(course)
  return { slug: course.slug }
}))
router.put('/courses/:slug', edit(async (req, store) => {
  const data = editableData(await currentContent())
  const course = data.courses.find((c) => c.slug === req.params.slug)
  check(course, 'Course not found.', 404)
  const patch = req.body?.patch
  check(patch && typeof patch === 'object' && !Array.isArray(patch) && !('slug' in patch || 'id' in patch), 'Invalid course patch.')
  validateContent({ ...data, courses: data.courses.map((c) => c === course ? { ...c, ...patch } : c) })
  return store.upsertCourseOverride(course.slug, patch)
}))
router.post('/courses/:slug/deleted', edit(async (req, store) => {
  check((await versions(store)).get('courses/' + req.params.slug)?.state !== 'removed', 'Course not found.', 404)
  check(editableData(await currentContent()).courses.some((c) => c.slug === req.params.slug) && typeof req.body?.deleted === 'boolean', 'Invalid course or visibility.')
  await store.setCourseDeleted(req.params.slug, req.body.deleted)
}))
router.delete('/courses/:slug', edit(async (req, store) => {
  const { slug } = req.params
  const last = (await versions(store)).get('courses/' + slug)
  if (seed.courses.some((c) => c.slug === slug)) await store.setCourseDeleted(slug, true)
  else if ((await store.getContent()).extraCourses.some((c) => c.slug === slug)) await store.removeExtraCourse(slug)
  else check(last?.state === 'saved', 'Course not found.', 404)
  await store.saveRevision({ id: randomUUID(), section: 'catalogue', kind: 'courses', slug, state: 'removed', actor: req.admin.sub, at: new Date().toISOString() })
}))
router.put('/categories/:slug', edit(async (req, store) => {
  check(editableData(await currentContent()).categories.some((c) => c.slug === req.params.slug) && typeof req.body?.enabled === 'boolean', 'Invalid category or visibility.')
  await store.setCategoryEnabled(req.params.slug, req.body.enabled)
}))
