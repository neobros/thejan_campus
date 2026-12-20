import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { config } from '../config.js'
import { IntakeError } from './validation.js'

export function positiveInt(value, fallback) {
  if (value == null || value === '') return fallback
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 1) throw new Error('Intake limits must be positive integers.')
  return n
}

function databasePath() {
  const directory = resolve(config.root, process.env.PRIVATE_DIR || resolve(config.dataDir, 'private'))
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const privatePath = realpathSync(directory)
  for (const root of [resolve(config.root, config.uploadDir), resolve(config.root, '../public'), resolve(config.root, '../dist')]) {
    const path = relative(realpathSyncIfExists(root), privatePath)
    if (!isAbsolute(path) && !/^\.\.(?:[\\/]|$)/.test(path)) throw new Error('PRIVATE_DIR must be outside public web directories.')
  }
  return resolve(privatePath, 'intake.sqlite')
}

function realpathSyncIfExists(path) {
  try {
    return realpathSync(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return path
  }
}

/** Drafts have no reference. Issuing the reference and inserting the mail jobs is a single commit.
 * Files stay in this private database, so deleting an expired record also deletes every upload.
 */
export function openDatabase(file = databasePath()) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS intake (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, tokenHash TEXT, expiresAt INTEGER,
      step INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', snapshot TEXT NOT NULL,
      reference TEXT UNIQUE, receivedAt TEXT, keyHash TEXT, status TEXT, assignedTo TEXT,
      tags TEXT NOT NULL DEFAULT '[]', UNIQUE(kind, keyHash)
    );
    CREATE INDEX IF NOT EXISTS byReceived ON intake(kind, receivedAt DESC);
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY, entry TEXT NOT NULL REFERENCES intake(id) ON DELETE CASCADE,
      type TEXT NOT NULL, fileName TEXT NOT NULL, sizeBytes INTEGER NOT NULL,
      mimeType TEXT NOT NULL, uploadedAt TEXT NOT NULL, scanStatus TEXT NOT NULL DEFAULT 'pending',
      checkAfter INTEGER NOT NULL DEFAULT 0, content BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS byEntry ON documents(entry);
    CREATE TABLE IF NOT EXISTS history (
      entry TEXT NOT NULL REFERENCES intake(id) ON DELETE CASCADE, at TEXT NOT NULL,
      actor TEXT NOT NULL, action TEXT NOT NULL, status TEXT, assignedTo TEXT, reason TEXT, note TEXT
    );
    CREATE INDEX IF NOT EXISTS byEntryDate ON history(entry, at);
    CREATE TABLE IF NOT EXISTS notifications (
      entry TEXT NOT NULL REFERENCES intake(id) ON DELETE CASCADE, audience TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
      nextAttempt INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(entry, audience)
    );
  `)
  return db
}

// Keep transactions synchronous. Await external catalogue or staff lookups before entering.
export function transaction(db, run) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export function expireRecords(db, now = Date.now()) {
  db.prepare('DELETE FROM intake WHERE reference IS NULL AND expiresAt <= ?').run(now)
  const days = positiveInt(process.env.RECORD_RETENTION_DAYS)
  if (days) {
    db.prepare('DELETE FROM intake WHERE receivedAt < ?').run(new Date(now - days * 86_400_000).toISOString())
  }
}

export const digest = (value) => createHash('sha256').update(value).digest('hex')
export const reference = (prefix) => `${prefix}-${randomBytes(3).toString('hex')}-${randomBytes(3).toString('hex')}`.toUpperCase()

export function requireDraft(db, req, replayKey = null) {
  const id = req.params.id ?? req.body?.draftId
  const token = req.get('authorization')?.match(/^Bearer ([\w-]+)$/)?.[1]
  const row = typeof id === 'string' && token &&
    db.prepare('SELECT * FROM intake WHERE id = ? AND tokenHash = ?').get(id, digest(token))
  if (!row || (row.reference && row.keyHash !== replayKey)) {
    throw new IntakeError(404, 'This draft could not be found. Please start a new application.')
  }
  if (row.expiresAt <= Date.now()) throw new IntakeError(410, 'Your draft has expired. Please start a new application.')
  return { ...row, data: JSON.parse(row.data), snapshot: JSON.parse(row.snapshot) }
}

export function listDocuments(db, entry) {
  return db.prepare(`SELECT id, type, fileName, sizeBytes, mimeType, uploadedAt, scanStatus
                     FROM documents WHERE entry = ? ORDER BY uploadedAt`).all(entry)
}

export function publicDraft(db, row) {
  return {
    id: row.id, expiresAt: new Date(row.expiresAt).toISOString(), step: row.step, data: row.data,
    documents: listDocuments(db, row.id), declarationVersions: row.snapshot.declarationVersions,
  }
}

export function audit(db, entry, actor, action, reason = null, note = null) {
  db.prepare(`INSERT INTO history (entry, at, actor, action, status, assignedTo, reason, note)
              SELECT id, ?, ?, ?, status, assignedTo, ?, ? FROM intake WHERE id = ?`)
    .run(new Date().toISOString(), actor, action, reason, note, entry)
}

export function recordSubmission(db, entry) {
  audit(db, entry, 'public', 'received')
  db.prepare("INSERT INTO notifications (entry, audience) VALUES (?, 'staff'), (?, 'applicant')").run(entry, entry)
}
