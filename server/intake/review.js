import { z } from 'zod'
import { profile } from '../middleware/auth.js'
import { audit, listDocuments, transaction } from './store.js'
import { IntakeError, parse } from './validation.js'

const transitions = {
  applications: {
    submitted: ['under-review', 'withdrawn'],
    'under-review': ['more-information', 'approved', 'unsuccessful', 'withdrawn'],
    'more-information': ['under-review', 'withdrawn'],
    approved: [], unsuccessful: [], withdrawn: [],
  },
  enquiries: {
    new: ['in-progress', 'resolved', 'spam'],
    'in-progress': ['resolved', 'spam'],
    resolved: ['in-progress'],
    spam: ['new'],
  },
}

const listSchema = z.strictObject({
  q: z.string().trim().max(100).optional(),
  status: z.string().max(32).optional(),
  failed: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})

const updateSchema = z.strictObject({
  status: z.string().max(32).optional(),
  assignedTo: z.string().trim().min(1).max(120).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  reason: z.string().trim().max(500).optional(),
  note: z.string().trim().max(4000).optional(),
})

const canManage = (staff) => staff.roles?.some((role) => ['admin', 'manager'].includes(role))
const canReview = (staff) => canManage(staff) || staff.roles?.includes('officer')

function nextStatuses(row, staff) {
  const statuses = transitions[row.kind][row.status]
  if (row.kind === 'enquiries' || canManage(staff)) return statuses
  return statuses.filter((value) => ['under-review', 'more-information'].includes(value))
}

function authorisedRecord(db, req) {
  const row = db.prepare('SELECT * FROM intake WHERE kind = ? AND reference = ?').get(req.params.kind, req.params.reference)
  if (!row || (!canManage(req.admin) && row.assignedTo !== req.admin.sub)) throw new IntakeError(404, 'Record not found.')
  return row
}

function summary(row) {
  const { reference, receivedAt, status, assignedTo } = row
  const data = JSON.parse(row.data)
  return {
    reference, receivedAt, status, assignedTo, tags: JSON.parse(row.tags),
    name: data.fullName ?? `${data.personal.givenNames} ${data.personal.familyName}`,
    email: data.email ?? data.personal.email,
    subject: data.topic ?? JSON.parse(row.snapshot).course,
  }
}

function detail(db, row, staff) {
  const history = db.prepare(`SELECT at, actor, action, status, assignedTo, reason, note
    FROM history WHERE entry = ? AND action NOT IN ('opened', 'downloaded') ORDER BY rowid DESC`).all(row.id)
  const notifications = db.prepare('SELECT audience, status, attempts FROM notifications WHERE entry = ?').all(row.id)
  return {
    ...summary(row), data: JSON.parse(row.data), snapshot: JSON.parse(row.snapshot),
    documents: listDocuments(db, row.id), history, nextStatuses: nextStatuses(row, staff), notifications,
  }
}

const failedJob = "EXISTS (SELECT 1 FROM notifications n WHERE n.entry = i.id AND n.status = 'failed')"

function list(db, req, res) {
  const { kind } = req.params
  const { q, status, page, pageSize, failed } = parse(listSchema, req.query)
  if (status && !Object.hasOwn(transitions[kind], status)) throw new IntakeError(422, 'Invalid status filter.')
  // Only fixed SQL fragments enter the query. All role constraints apply to counts too.
  const params = [kind]
  let where = 'FROM intake i WHERE kind = ? AND reference IS NOT NULL'
  if (!canManage(req.admin)) {
    where += ' AND assignedTo = ?'
    params.push(req.admin.sub)
  }
  const deliveryFailures = db.prepare(`SELECT count(*) AS total ${where} AND ${failedJob}`).get(...params).total
  if (failed === 'true') where += ' AND ' + failedJob
  if (status) {
    where += ' AND status = ?'
    params.push(status)
  }
  if (q) {
    where += ` AND instr(lower(reference || ' ' ||
      coalesce(json_extract(data, '$.fullName'), json_extract(data, '$.personal.givenNames') || ' ' || json_extract(data, '$.personal.familyName')) ||
      ' ' || coalesce(json_extract(data, '$.email'), json_extract(data, '$.personal.email')) ||
      ' ' || coalesce(json_extract(data, '$.topic'), json_extract(snapshot, '$.course')) || ' ' || tags), lower(?)) > 0`
    params.push(q)
  }
  const total = db.prepare(`SELECT count(*) AS total ${where}`).get(...params).total
  const items = db.prepare(`SELECT * ${where} ORDER BY receivedAt DESC, reference LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize).map(summary)
  res.json({ items, page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)), deliveryFailures })
}

function update(db, req, patch) {
  const row = authorisedRecord(db, req)
  const status = patch.status ?? row.status
  const assignedTo = patch.assignedTo === undefined ? row.assignedTo : patch.assignedTo
  if (status !== row.status) {
    if (!nextStatuses(row, req.admin).includes(status)) throw new IntakeError(409, 'That status change is unavailable.')
    if (!patch.reason) throw new IntakeError(422, 'Give a reason for this status change.')
  }
  const tags = patch.tags ? JSON.stringify([...new Set(patch.tags)]) : row.tags
  if (status === row.status && assignedTo === row.assignedTo && tags === row.tags && !patch.note) {
    throw new IntakeError(422, 'Make a change or add a private note.')
  }
  db.prepare('UPDATE intake SET status = ?, assignedTo = ?, tags = ? WHERE id = ?').run(status, assignedTo, tags, row.id)
  audit(db, row.id, req.admin.sub, 'updated', patch.reason || null, patch.note || null)
  return detail(db, authorisedRecord(db, req), req.admin)
}

export function registerReview(router, { handle, authenticate, findAdmin }) {
  const base = '/api/admin/admissions/:kind'
  const path = base + '/:reference'
  router.use(base, authenticate, (req, _res, next) => {
    if (!canReview(req.admin)) return next(new IntakeError(403, 'Admissions access required.'))
    if (!Object.hasOwn(transitions, req.params.kind)) return next(new IntakeError(404, 'Unknown record type.'))
    next()
  })
  router.get(base, handle(list))
  router.get(path, handle((db, req, res) => {
    const row = authorisedRecord(db, req)
    audit(db, row.id, req.admin.sub, 'opened')
    res.json(detail(db, row, req.admin))
  }))
  router.patch(path, handle(async (db, req, res) => {
    const patch = parse(updateSchema, req.body)
    if (patch.assignedTo !== undefined) {
      if (!canManage(req.admin)) throw new IntakeError(403, 'Only managers may assign records.')
      if (patch.assignedTo !== null) {
        const account = await findAdmin(patch.assignedTo)
        if (!account || account.disabled || !canReview(profile(account))) throw new IntakeError(422, 'Choose an active admissions staff member.')
      }
    }
    res.json(transaction(db, () => update(db, req, patch)))
  }))
  router.post(path + '/retry', handle((db, req, res) => {
    if (!canManage(req.admin)) throw new IntakeError(403, 'Only managers may retry delivery.')
    const row = authorisedRecord(db, req)
    transaction(db, () => {
      const result = db.prepare(`UPDATE notifications SET attempts = 0, status = 'queued', nextAttempt = 0
                                  WHERE entry = ? AND status = 'failed'`).run(row.id)
      if (!result.changes) throw new IntakeError(409, 'No failed notifications to retry.')
      audit(db, row.id, req.admin.sub, 'delivery-retried')
    })
    res.json(detail(db, row, req.admin))
  }))
  router.get(path + '/documents/:id', handle((db, req, res) => {
    const row = authorisedRecord(db, req)
    const document = db.prepare(`SELECT fileName, content FROM documents WHERE id = ? AND entry = ? AND scanStatus = 'clean'`)
      .get(req.params.id, row.id)
    if (!document) throw new IntakeError(404, 'This document is unavailable or still quarantined.')
    audit(db, row.id, req.admin.sub, 'downloaded', req.params.id)
    res.attachment(document.fileName).type('application/octet-stream').send(Buffer.from(document.content))
  }))
}
