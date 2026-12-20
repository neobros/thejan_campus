import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'

process.env.NODE_ENV = 'test'
process.env.MAIL_ENABLED = 'false'
process.env.MAIL_TO_FEES = 'fees@example.test'
process.env.DOCUMENT_RULES_JSON = '{"*:*":{"required":["qualification"],"optional":["cv"]}}'
const { createIntakeRouter } = await import('../routes/intake.js')
const { openDatabase, expireRecords } = await import('../intake/store.js')
const { deliverOne, scanOne } = await import('../intake/jobs.js')

const intake = { id: 'start', offeringId: 'offer', status: 'open', startDate: '2099-09-01', applicationDeadline: '2099-08-01' }
const campus = { name: 'Test campus', slug: 'campus', timezone: 'Asia/Colombo' }
const offer = { id: 'offer', campus, audience: 'domestic', deliveryMode: 'online', intakes: [intake], fee: null }
const course = { title: 'Test course', slug: 'test', code: null, level: 'Diploma', offerings: [offer] }
const enquiry = {
  fullName: 'Test Person', email: 'test@example.test', topic: 'fees', audience: 'domestic',
  message: 'Please send fee information.', privacyAccepted: true, marketingOptIn: false,
}
const steps = [
  { selection: { audience: 'domestic', courseSlug: 'test', offeringId: 'offer', intakeId: 'start' } },
  { personal: { givenNames: 'Test', familyName: 'Person', email: 'test@example.test', phone: '+44555555555', citizenship: 'Example', residency: 'Example' } },
  { background: { institution: 'Example School', highestQualification: 'Diploma', completionYear: '2024' } },
  { agent: { viaAgent: false } },
  {},
  { support: { requested: true, details: 'Confidential support note.' } },
  { declarations: { accuracy: true, privacy: true, admissions: true } },
]
const drafts = '/api/application-drafts'
const applications = '/api/admin/admissions/applications'
const enquiries = '/api/admin/admissions/enquiries'
const pdf = '%PDF-1.7\n%%EOF'

async function fixture(t, deliverApplication) {
  const db = openDatabase(':memory:')
  const live = structuredClone({
    courses: [course], campuses: [campus], agents: [], settings: { features: { domestic: true, agents: true } },
  })
  const app = express()
  app.use(express.json())
  app.use(createIntakeRouter({
    deliverApplication,
    db: () => db,
    catalogue: async () => live,
    authenticate: (req, res, next) => {
      const role = req.headers.authorization?.slice(7)
      if (!role) return res.sendStatus(401)
      req.admin = { sub: role, roles: [role] }
      next()
    },
    findAdmin: async (username) => ({ roles: [username] }),
  }))
  const listener = app.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  t.after(() => {
    listener.close()
    db.close()
  })

  async function send(method, path, status, body, token, key) {
    const headers = {}
    if (token) headers.Authorization = 'Bearer ' + token
    if (key) headers['Idempotency-Key'] = key
    if (body && !(body instanceof FormData)) {
      body = JSON.stringify(body)
      headers['Content-Type'] = 'application/json'
    }
    const response = await fetch('http://127.0.0.1:' + listener.address().port + path, { method, headers, body })
    const text = await response.text()
    assert.equal(response.status, status, method + ' ' + path + ' ' + text.slice(0, 250))
    if (status !== 401) assert.match(response.headers.get('cache-control'), /no-store/)
    return response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text
  }

  async function draft() {
    const { id, token } = await send('POST', drafts, 201, {})
    const path = drafts + '/' + id
    return {
      id, token, path,
      get: (status = 200) => send('GET', path, status, undefined, token),
      step: (index, status = 200, data = steps[index]) => send('PATCH', path, status, { data, step: Math.min(index + 1, 6) }, token),
      upload: (status = 201, content = pdf, fileName = 'test.pdf', type = 'qualification') => {
        const form = new FormData()
        form.append('type', type)
        form.append('file', new Blob([content]), fileName)
        return send('POST', path + '/documents', status, form, token)
      },
      submit: (key, status = 201) => send('POST', '/api/applications', status, { draftId: id }, token, key),
    }
  }
  const staff = (path, role = 'manager', status = 200) => send('GET', path, status, undefined, role)
  return { send, db, draft, staff, live }
}

test('enquiries validate consent and context, ignore honeypot traffic and store once on replay', async (t) => {
  const { db, send, staff } = await fixture(t)
  const key = randomUUID()
  const post = (patch, status) => send('POST', '/api/enquiries', status, { ...enquiry, ...patch }, null, key)
  const result = await post({ privacyAccepted: false }, 422)
  assert.ok(result.errors.privacyAccepted)
  await post({ courseSlug: 'unpublished' }, 422)
  await post({ topic: 'agent', audience: undefined }, 422)
  await post({ website: 'honeypot' }, 201)
  assert.equal(db.prepare('SELECT count(*) AS n FROM intake').get().n, 0)
  const receipt = await post({}, 201)
  assert.deepEqual(receipt, await post({}, 200))
  await post({ email: 'other@example.test' }, 409)
  await send('GET', enquiries, 401)
  await staff(enquiries, 'editor', 403)
  assert.equal((await staff(enquiries, 'officer')).total, 0)
  const list = await staff(enquiries + '?q=Test&status=new')
  assert.equal(list.total, 1)
  const path = enquiries + '/' + receipt.reference
  await send('PATCH', path, 422, { assignedTo: 'editor' }, 'manager')
  await send('PATCH', path, 200, { assignedTo: 'officer', tags: ['follow-up'] }, 'manager')
  const updated = await send('PATCH', path, 200, { status: 'in-progress', reason: 'Checking', note: 'Private staff note' }, 'officer')
  assert.equal(updated.history[0].actor, 'officer')
  assert.deepEqual(updated.tags, ['follow-up'])
  assert.equal(updated.notifications.length, 2)
  assert.equal((await staff(enquiries + '?q=follow-up', 'officer')).total, 1)
  assert.deepEqual(receipt, await post({}, 200))
})

test('draft credentials, step validation, upload checks, record isolation and expiry', async (t) => {
  const { db, send, draft } = await fixture(t)
  const a = await draft()
  const b = await draft()
  await send('GET', a.path, 404)
  await send('GET', a.path, 404, null, b.token)
  await a.step(2, 422)
  await a.step(0, 409, { selection: { ...steps[0].selection, audience: 'international' } })
  await a.step(0)
  await a.step(1, 422, { personal: { ...steps[1].personal, email: 'bad' } })
  const record = await a.get()
  assert.equal(record.step, 1)
  assert.equal(record.tokenHash, undefined)
  assert.equal(record.data.personal, undefined)
  await a.submit(randomUUID(), 422)
  const requirements = await send('GET', a.path + '/document-requirements', 200, undefined, a.token)
  assert.equal(requirements[0].required, true)
  await a.upload(422, pdf, 'wrong.png')
  await a.upload(422, 'empty')
  await a.upload(422, '%PDF-1.7 /JavaScript %%EOF')
  await a.upload(422, pdf, 'test.pdf', 'identity')
  const doc = await a.upload()
  assert.equal(doc.scanStatus, 'pending')
  assert.equal(doc.content, undefined)
  await send('DELETE', b.path + '/documents/' + doc.id, 404, undefined, b.token)
  assert.equal((await a.get()).documents.length, 1)
  await send('DELETE', a.path + '/documents/' + doc.id, 204, undefined, a.token)
  await a.upload()
  db.prepare('UPDATE intake SET expiresAt = 0 WHERE id = ?').run(a.id)
  await a.get(410)
  expireRecords(db)
  await a.get(404)
  await b.get()
  assert.equal(db.prepare('SELECT count(*) AS n FROM documents').get().n, 0)
})

test('application revalidation, single-commit replay, assigned staff only, quarantine and status history', async (t) => {
  const { db, send, draft, staff, live } = await fixture(t)
  const a = await draft()
  for (const step of [0, 1, 2, 3]) await a.step(step)
  await a.step(4, 422)
  await a.upload()
  await scanOne(db, async () => 'rejected')
  await a.step(4, 422)
  const rejected = (await a.get()).documents[0]
  await send('DELETE', a.path + '/documents/' + rejected.id, 204, undefined, a.token)
  const doc = await a.upload()
  for (const step of [4, 5, 6]) await a.step(step)
  const key = randomUUID()
  const offering = live.courses[0].offerings[0]
  offering.intakes[0].status = 'closed'
  await a.submit(key, 409)
  offering.intakes[0].status = 'open'
  offering.fee = { version: 2 }
  await a.submit(key, 409)
  offering.fee = null
  const receipt = await a.submit(key)
  assert.deepEqual(receipt, await a.submit(key, 200))
  await a.submit(randomUUID(), 404)
  await send('POST', '/api/applications', 404, { draftId: a.id }, 'wrong', key)
  await a.get(404)
  assert.equal((await staff(applications)).total, 1)
  const path = applications + '/' + receipt.reference
  const file = path + '/documents/' + doc.id
  await staff(file, 'manager', 404)
  await staff(path, 'officer', 404)
  await staff(path, 'approver', 403)
  await send('PATCH', path, 200, { assignedTo: 'officer' }, 'manager')
  await send('PATCH', path, 403, { assignedTo: null }, 'officer')
  await send('PATCH', path, 422, { status: 'under-review' }, 'officer')
  await send('PATCH', path, 200, { status: 'under-review', reason: 'Review' }, 'officer')
  await send('PATCH', path, 409, { status: 'approved', reason: 'Decision' }, 'officer')
  await scanOne(db, async () => 'clean')
  await staff(file, 'editor', 403)
  assert.equal(await staff(file, 'officer'), pdf)
  const detail = await send('PATCH', path, 200, { status: 'approved', reason: 'Decision', note: 'Private staff note' }, 'manager')
  assert.equal(detail.status, 'approved')
  assert.deepEqual(detail.nextStatuses, [])
  assert.equal(detail.snapshot.fee, null)
  assert.equal(detail.history[0].note, 'Private staff note')
  for (let count = 0; count < 2; count++) {
    await deliverOne(db, async (mail) => {
      assert.doesNotMatch(JSON.stringify(mail), /Private staff note|Confidential support note|test.pdf/)
      assert.equal(mail.attachments, undefined)
    })
  }
  assert.ok((await staff(path)).notifications.every((n) => n.status === 'sent'))
})

test('failed delivery is retried independently of stored receipts and can be requeued by managers', async (t) => {
  const { db, send, staff } = await fixture(t)
  const body = await send('POST', '/api/enquiries', 201, enquiry, null, randomUUID())
  const path = enquiries + '/' + body.reference
  for (let attempt = 0; attempt < 6; attempt++) {
    db.exec('UPDATE notifications SET nextAttempt = 0')
    while (await deliverOne(db, async () => { throw new Error('Transport error') })) {
      // Drain jobs that are due now.
    }
  }
  assert.equal((await staff(enquiries + '?failed=true')).deliveryFailures, 1)
  await send('POST', path + '/retry', 403, {}, 'officer')
  await send('POST', path + '/retry', 200, {}, 'manager')
  const sent = []
  await deliverOne(db, async (mail) => sent.push(mail.to))
  await deliverOne(db, async (mail) => sent.push(mail.to))
  assert.deepEqual(sent.sort(), ['fees@example.test', 'test@example.test'])
  const record = await staff(path)
  assert.ok(record.notifications.every((n) => n.status === 'sent'))
  assert.equal(record.reference, body.reference)
})

test('excessive public submissions are throttled', async (t) => {
  const { send } = await fixture(t)
  for (let count = 0; count < 11; count++) {
    await send('POST', '/api/enquiries', count === 10 ? 429 : 201, { website: 'trap' })
  }
})

test('email applications validate consent and report the mail provider result', async t => {
  const messages = []
  const { send } = await fixture(t, async message => {
    messages.push(message)
    if (messages.length === 1) throw new Error('Unavailable')
  })
  const path = '/api/applications/email'
  const body = {
    courses: ['SHB30416'], startDate: '', givenNames: 'Test', familyName: 'Person',
    dateOfBirth: '2000-01-01', gender: 'Other', email: 'test@example.test', phone: '123456789',
    nationality: 'Test', country: 'Test', address: '', highestEducation: 'Diploma', english: 'Test',
    englishNote: '', emergencyName: '', emergencyPhone: '', message: '', declaration: true, consent: true, trap: '',
  }
  process.env.APPLICATION_MAIL_ENABLED = 'true'
  t.after(() => { delete process.env.APPLICATION_MAIL_ENABLED })
  await send('POST', path, 422, { ...body, consent: false })
  await send('POST', path, 422, { ...body, to: 'other@example.test' })
  await send('POST', path, 503, body)
  assert.deepEqual(await send('POST', path, 200, body), { sent: true })
  assert.equal(messages.length, 2)
  assert.match(messages[1].text, /Certificate III in Hairdressing/)
  assert.match(messages[1].text, /test@example.test/)
})
