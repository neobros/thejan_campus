import { spawn } from 'node:child_process'
import nodemailer from 'nodemailer'
import { config } from '../config.js'
import { expireRecords, transaction } from './store.js'

/** The scanner receives only a stream, never an applicant-supplied filename or a public URL.
 * On timeout, missing binary or a scan error, leave the file quarantined and retry later.
 */
function scan(content) {
  return new Promise((resolve) => {
    const proc = spawn(process.env.CLAMSCAN_PATH, ['--no-summary', '--alert-encrypted=yes', '--alert-exceeds-max=yes', '-'], {
      stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: 60_000,
    })
    proc.on('error', () => resolve('pending'))
    proc.stdin.on('error', () => resolve('pending'))
    proc.on('close', (code) => resolve(code === 0 ? 'clean' : code === 1 ? 'rejected' : 'pending'))
    proc.stdin.end(content)
  })
}

export async function scanOne(db, check = scan) {
  const file = db.prepare(`UPDATE documents SET checkAfter = ?
    WHERE id = (SELECT id FROM documents WHERE scanStatus = 'pending' AND checkAfter <= ? ORDER BY uploadedAt LIMIT 1)
    RETURNING id, content`).get(Date.now() + 120_000, Date.now())
  if (!file) return false
  const status = await check(file.content)
  if (status === 'clean' || status === 'rejected') {
    db.prepare('UPDATE documents SET scanStatus = ? WHERE id = ?').run(status, file.id)
  }
  return true
}

export async function sendMail(message, key) {
  if (process.env.RESEND_API_KEY) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json', 'Idempotency-Key': key,
      },
      body: JSON.stringify({ ...message, to: [message.to] }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error('Mail service unavailable.')
    return
  }
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) throw new Error('Mail transport unavailable.')
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.office365.com',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    requireTLS: true,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  })
  await transport.sendMail(message)
}

// Build messages from a minimal projection: never pass free-text fields, attachments or notes.
function messageFor({ kind, topic, email, reference, audience }) {
  const application = kind === 'applications'
  const label = application ? 'application' : 'enquiry'
  const staff = audience === 'staff'
  const routing = application ? 'ADMISSIONS' : topic.toUpperCase()
  return {
    from: config.mailFrom,
    to: staff ? process.env[`MAIL_TO_${routing}`] || config.mailTo : email,
    subject: staff ? `New ${label} · ${reference}` : `We received your ${label} · ${reference}`,
    text: staff
      ? `We received ${label} ${reference}. Sign in to the admissions dashboard to review it.`
      : `Your ${label} was received. Your reference is ${reference}. ` +
        (application
          ? 'Admissions will review your request. An application does not guarantee an offer or enrolment.'
          : 'Our team will review your message. This service is not monitored for emergencies.'),
  }
}

export async function deliverOne(db, send = sendMail) {
  const job = transaction(db, () => {
    const row = db.prepare(`SELECT n.entry, n.audience, n.attempts, i.kind, i.reference,
      json_extract(i.data, '$.topic') AS topic,
      coalesce(json_extract(i.data, '$.personal.email'), json_extract(i.data, '$.email')) AS email
      FROM notifications n JOIN intake i ON n.entry = i.id
      WHERE n.status IN ('queued','retrying') AND n.nextAttempt <= ? ORDER BY n.nextAttempt LIMIT 1`).get(Date.now())
    if (row) {
      db.prepare('UPDATE notifications SET nextAttempt = ? WHERE entry = ? AND audience = ?')
        .run(Date.now() + 120_000, row.entry, row.audience)
    }
    return row
  })
  if (!job) return false
  const attempts = job.attempts + 1
  let status = 'sent'
  try {
    await send(messageFor(job), `${job.reference}-${job.audience}`)
  } catch {
    status = attempts >= 6 ? 'failed' : 'retrying'
  }
  const next = Date.now() + 60_000 * 2 ** (attempts - 1)
  db.prepare('UPDATE notifications SET status = ?, attempts = ?, nextAttempt = ? WHERE entry = ? AND audience = ?')
    .run(status, attempts, next, job.entry, job.audience)
  return true
}

export function startWorkers(db) {
  function run(action, delay) {
    async function tick() {
      try {
        await action()
      } catch {
        console.error('[intake] Background processing failed. Check database access and job settings.')
      }
      setTimeout(tick, delay).unref()
    }
    void tick()
  }
  run(() => expireRecords(db), 60 * 60_000)
  if (process.env.CLAMSCAN_PATH) run(() => scanOne(db), 1500)
  if (config.mailEnabled) run(() => deliverOne(db), 2000)
}
