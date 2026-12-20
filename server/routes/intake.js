import { randomBytes, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Router } from 'express'
import { requireAdmin } from '../middleware/auth.js'
import { getStore } from '../store/index.js'
import { registerReview } from '../intake/review.js'
import { uploadDocument } from '../intake/documents.js'
import { config } from '../config.js'
import { COURSE_NAMES, schema as emailApplication } from '../../src/api/emailApplication.ts'
import { sendMail, startWorkers } from '../intake/jobs.js'
import {
  digest, listDocuments, openDatabase, positiveInt, publicDraft, recordSubmission, reference, requireDraft, transaction,
} from '../intake/store.js'
import {
  applicationSchema, checkDocuments, documentRequirements, enquirySchema, IntakeError, keySchema, parse, patchSchema,
  resolveOffering, validateContext, validateProgress,
} from '../intake/validation.js'

let database
function getDatabase() {
  database ??= openDatabase()
  return database
}

export function startNotifications() {
  startWorkers(getDatabase())
}

function rateLimit(max) {
  const requests = new Map()
  let resetAt = Date.now() + 60_000
  return (req, res, next) => {
    if (Date.now() >= resetAt) {
      requests.clear()
      resetAt = Date.now() + 60_000
    }
    const count = (requests.get(req.ip) ?? 0) + 1
    requests.set(req.ip, count)
    if (count <= max) return next()
    res.set('Retry-After', String(Math.ceil((resetAt - Date.now()) / 1000)))
    next(new IntakeError(429, 'Too many requests. Please wait a minute before trying again.'))
  }
}

function idempotencyKey(req) {
  return digest(parse(keySchema, req.get('Idempotency-Key')))
}

function version() {
  return process.env.DECLARATION_VERSION || '1.0'
}

function enquiryReceipt(db, keyHash, data) {
  const row = db.prepare("SELECT reference, receivedAt, data FROM intake WHERE kind = 'enquiries' AND keyHash = ?").get(keyHash)
  if (!row) return null
  if (!isDeepStrictEqual(JSON.parse(row.data), data)) throw new IntakeError(409, 'This enquiry was already submitted with different details.')
  return { reference: row.reference, receivedAt: row.receivedAt }
}

function applicationReceipt({ reference, receivedAt, snapshot, data }) {
  return {
    reference, receivedAt, courseTitle: snapshot.course, campusName: snapshot.campus.name,
    intakeStartDate: snapshot.intake.startDate, email: data.personal.email,
  }
}

function selectionSnapshot(selection, catalogue) {
  const { course, snapshot } = resolveOffering(selection, catalogue)
  const requirements = documentRequirements(course, selection.audience, process.env.DOCUMENT_RULES_JSON)
  // Normalise optional fields exactly as persisted in SQLite and presented over HTTP.
  return JSON.parse(JSON.stringify({ ...snapshot, requirements }))
}

export function createIntakeRouter({
  deliverApplication = sendMail,
  db = getDatabase,
  catalogue = async () => (await import('../catalogue.js')).getCatalogue(),
  authenticate = requireAdmin,
  findAdmin = async (username) => (await getStore()).findAdmin(username),
} = {}) {
  const router = Router()
  const drafts = '/api/application-drafts'
  const draft = drafts + '/:id'
  router.use([drafts, '/api/applications', '/api/enquiries', '/api/admin/admissions'], (_req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' })
    next()
  })
  router.use([drafts, '/api/applications', '/api/enquiries'], rateLimit(150))

  router.post('/api/applications/email', rateLimit(5), async (req, res, next) => {
    try {
      const data = parse(emailApplication, req.body)
      if (process.env.APPLICATION_MAIL_ENABLED !== 'true') throw new IntakeError(503, 'Application email is disabled.')
      const text = [
        'Courses: ' + data.courses.map(code => COURSE_NAMES.get(code)).join(', '),
        'Preferred start: ' + data.startDate,
        'Name: ' + data.givenNames + ' ' + data.familyName,
        'Email: ' + data.email, 'Phone: ' + data.phone,
        'Date of birth: ' + data.dateOfBirth, 'Gender: ' + data.gender,
        'Nationality: ' + data.nationality, 'Country: ' + data.country, 'Address: ' + data.address,
        'Education: ' + data.highestEducation, 'English: ' + data.english + ' ' + data.englishNote,
        'Emergency contact: ' + data.emergencyName + ' ' + data.emergencyPhone,
        'Declaration and contact consent confirmed.',
        'Message: ' + data.message,
      ].join('\n')
      await deliverApplication({
        from: config.mailFrom, to: process.env.MAIL_TO_ADMISSIONS || config.mailTo,
        subject: 'New student application', text,
      }, randomUUID())
      res.json({ sent: true })
    } catch (err) {
      next(err instanceof IntakeError ? err : new IntakeError(503, 'Application email failed.'))
    }
  })

  // Express 4 needs explicit forwarding of rejected async handlers.
  const handle = (fn) => (req, res, next) => Promise.resolve().then(() => fn(db(), req, res)).catch(next)

  router.post('/api/enquiries', rateLimit(10), handle(async (db, req, res) => {
    const receipt = { reference: reference('ENQ'), receivedAt: new Date().toISOString() }
    if (req.body?.website) return res.status(201).json(receipt)
    const key = idempotencyKey(req)
    const input = parse(enquirySchema, req.body)
    const previous = enquiryReceipt(db, key, input)
    if (previous) return res.json(previous)
    validateContext(input, await catalogue())
    const result = transaction(db, () => {
      const replay = enquiryReceipt(db, key, input)
      if (replay) return replay
      const entry = randomUUID()
      const snapshot = { privacyVersion: version(), marketingOptIn: input.marketingOptIn, consentAt: receipt.receivedAt }
      db.prepare(`INSERT INTO intake (id, kind, data, snapshot, reference, receivedAt, keyHash, status)
                  VALUES (?, 'enquiries', ?, ?, ?, ?, ?, 'new')`)
        .run(entry, JSON.stringify(input), JSON.stringify(snapshot), receipt.reference, receipt.receivedAt, key)
      recordSubmission(db, entry)
      return receipt
    })
    res.status(201).json(result)
  }))

  router.post(drafts, rateLimit(12), handle((db, _req, res) => {
    const id = randomUUID()
    const token = randomBytes(32).toString('base64url')
    const expiresAt = Date.now() + positiveInt(process.env.DRAFT_LIFETIME_DAYS, 7) * 86_400_000
    const declarationVersions = { accuracy: version(), privacy: version(), admissions: version() }
    db.prepare("INSERT INTO intake (id, kind, tokenHash, expiresAt, snapshot) VALUES (?, 'applications', ?, ?, ?)")
      .run(id, digest(token), expiresAt, JSON.stringify({ declarationVersions }))
    res.status(201).json({ id, token, expiresAt: new Date(expiresAt).toISOString() })
  }))

  router.get(draft, handle((db, req, res) => res.json(publicDraft(db, requireDraft(db, req)))))

  router.patch(draft, handle(async (db, req, res) => {
    requireDraft(db, req)
    const patch = parse(patchSchema, req.body)
    const live = await catalogue()
    const updated = transaction(db, () => {
      const row = requireDraft(db, req)
      const data = { ...row.data, ...patch.data }
      validateProgress(patch.step, data, live)
      if (patch.data.selection) Object.assign(row.snapshot, selectionSnapshot(data.selection, live))
      if (patch.step >= 5) checkDocuments(row.snapshot.requirements, listDocuments(db, row.id))
      if (!patch.data.declarations) delete data.declarations
      const step = Math.max(row.step, patch.step)
      db.prepare('UPDATE intake SET data = ?, snapshot = ?, step = ? WHERE id = ?')
        .run(JSON.stringify(data), JSON.stringify(row.snapshot), step, row.id)
      return publicDraft(db, { ...row, step, data })
    })
    res.json(updated)
  }))

  router.get(draft + '/document-requirements', handle((db, req, res) => {
    const row = requireDraft(db, req)
    const list = row.snapshot.requirements
    if (!list) throw new IntakeError(422, 'Please choose a course first.')
    // Keep previous uploads removable after a change of course or student type.
    for (const { type } of listDocuments(db, row.id)) {
      if (!list.some((r) => r.type === type)) {
        list.push({ type, label: 'Previous upload', description: 'Remove this file. It is no longer requested.', required: false })
      }
    }
    res.json(list)
  }))
  router.post(draft + '/documents', rateLimit(20), handle(uploadDocument))
  router.delete(draft + '/documents/:documentId', handle((db, req, res) => {
    transaction(db, () => {
      const row = requireDraft(db, req)
      const result = db.prepare('DELETE FROM documents WHERE entry = ? AND id = ?').run(row.id, req.params.documentId)
      if (!result.changes) throw new IntakeError(404, 'Document not found.')
    })
    res.sendStatus(204)
  }))

  router.post('/api/applications', handle(async (db, req, res) => {
    const key = idempotencyKey(req)
    const previous = requireDraft(db, req, key)
    if (previous.reference) return res.json(applicationReceipt(previous))
    const live = await catalogue()
    const receipt = transaction(db, () => {
      const row = requireDraft(db, req, key)
      if (row.reference) return applicationReceipt(row)
      if (db.prepare("SELECT 1 FROM intake WHERE kind = 'applications' AND keyHash = ?").get(key)) {
        throw new IntakeError(409, 'This submission key is already in use.')
      }
      const data = parse(applicationSchema, row.data)
      validateProgress(6, data, live)
      const snapshot = selectionSnapshot(data.selection, live)
      const { declarationVersions, ...presented } = row.snapshot
      if (!isDeepStrictEqual(snapshot, presented)) throw new IntakeError(409, 'Course details changed. Review the course and select your intake again.')
      if (declarationVersions.privacy !== version()) throw new IntakeError(410, 'Declarations have changed. Please start a new application.')
      checkDocuments(snapshot.requirements, listDocuments(db, row.id))
      row.reference = reference('APP')
      row.receivedAt = new Date().toISOString()
      db.prepare("UPDATE intake SET reference = ?, receivedAt = ?, keyHash = ?, status = 'submitted' WHERE id = ?")
        .run(row.reference, row.receivedAt, key, row.id)
      recordSubmission(db, row.id)
      return applicationReceipt(row)
    })
    res.status(201).json(receipt)
  }))

  registerReview(router, { handle, authenticate, findAdmin })
  router.use((err, _req, res, next) => {
    if (!(err instanceof IntakeError)) return next(err)
    res.status(err.status).json({ message: err.message, errors: err.errors })
  })
  return router
}

export const intakeRouter = createIntakeRouter()
