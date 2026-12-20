import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import multer from 'multer'
import { listDocuments, positiveInt, requireDraft, transaction } from './store.js'
import { IntakeError } from './validation.js'

const maxBytes = positiveInt(process.env.DOCUMENT_MAX_BYTES, 10 * 1024 * 1024)
const totalBytes = positiveInt(process.env.DOCUMENT_TOTAL_BYTES, 50 * 1024 * 1024)
const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes + 1, files: 1, fields: 1, fieldSize: 64, parts: 3 },
}).single('file')

export function verifiedMime(file) {
  const ext = extname(file.originalname).toLowerCase()
  const bytes = file.buffer
  if (ext === '.pdf' && bytes.subarray(0, 5).toString() === '%PDF-' && bytes.subarray(-1024).includes('%%EOF')) {
    // Also recognise escaped PDF name characters. This precheck does not replace the malware scan.
    const names = bytes.toString('latin1').replace(/#([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    if (/\/(JavaScript|JS|Launch|EmbeddedFiles?|OpenAction|AA|RichMedia|XFA|Encrypt)\b/i.test(names)) {
      throw new IntakeError(422, 'Please upload a plain PDF without active content, attachments or password protection.')
    }
    return 'application/pdf'
  }
  if (ext === '.png' && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    bytes.subarray(-8).equals(Buffer.from('49454e44ae426082', 'hex'))) return 'image/png'
  if (['.jpg', '.jpeg'].includes(ext) && bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) &&
    bytes.subarray(-2).equals(Buffer.from('ffd9', 'hex'))) return 'image/jpeg'
  throw new IntakeError(422, 'Please upload a valid PDF, JPG or PNG with the matching file extension.')
}

export async function uploadDocument(db, req, res) {
  // Authorise before buffering multipart data and recheck at commit, after the upload completes.
  requireDraft(db, req)
  await new Promise((resolve, reject) => {
    receive(req, res, (error) => {
      if (error) reject(new IntakeError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'Check the file size and upload one file at a time.'))
      else resolve()
    })
  })
  const file = req.file
  if (!file || !file.size || file.size > maxBytes || file.originalname.length > 255) {
    throw new IntakeError(422, 'Choose a non-empty file within the upload limit.')
  }
  const mimeType = verifiedMime(file)
  const type = req.body.type
  const id = randomUUID()
  const fileName = file.originalname.replace(/[\p{Cc}\p{Cf}\\/]/gu, '_')
  const uploadedAt = new Date().toISOString()
  transaction(db, () => {
    const draft = requireDraft(db, req)
    if (!draft.snapshot.requirements?.some((r) => r.type === type)) throw new IntakeError(422, 'Choose an item on your document checklist.')
    const existing = listDocuments(db, draft.id)
    if (existing.length >= 30 || existing.reduce((sum, d) => sum + d.sizeBytes, file.size) > totalBytes) {
      throw new IntakeError(413, 'This file would exceed the total document limit.')
    }
    db.prepare(`INSERT INTO documents (id, entry, type, fileName, sizeBytes, mimeType, uploadedAt, content)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, draft.id, type, fileName, file.size, mimeType, uploadedAt, file.buffer)
  })
  res.status(201).json({ id, type, fileName, sizeBytes: file.size, mimeType, uploadedAt, scanStatus: 'pending' })
}
