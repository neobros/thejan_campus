import { coursesOnly } from '../src/config/launch.ts'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import dotenv from 'dotenv'

const root = fileURLToPath(new URL('.', import.meta.url))
if (process.env.NODE_ENV !== 'test') dotenv.config({ path: resolve(root, '.env') })
const production = process.env.NODE_ENV === 'production'
const env = process.env
const port = Number(env.PORT || 3001)
const allowedOrigin = env.ALLOWED_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173'
const origins = allowedOrigin.split(',').map((item) => item.trim()).filter(Boolean)

export const config = {
  coursesOnly: env.NODE_ENV === 'test' ? env.TEST_COURSES_ONLY === 'true' : coursesOnly,
  port, root, production, origins,
  host: env.HOST || '127.0.0.1',
  siteUrl: (env.SITE_URL || origins[0]).replace(/\/+$/, ''),
  publicUrl: (env.API_URL || 'http://localhost:' + port).replace(/\/+$/, ''),
  contentFile: env.CONTENT_FILE ? resolve(root, env.CONTENT_FILE) : null,
  dataDir: resolve(root, env.DATA_DIR || 'data'),
  mailTo: env.MAIL_TO || 'info@aitcampus.com',
  mailFrom: env.MAIL_FROM || env.MAIL_TO || 'info@aitcampus.com',
  mailEnabled: env.MAIL_ENABLED === 'true',
  mongoUri: (env.MONGODB_URI || '').trim(),
  dbName: env.MONGODB_DB || 'ait',
  jwtSecret: env.JWT_SECRET || randomBytes(48).toString('hex'),
  seedAdminUser: env.ADMIN_USERNAME || 'admin',
  seedAdminPassword: env.ADMIN_PASSWORD || 'admin123',
  uploadDir: env.UPLOAD_DIR || 'uploads',
  maxUploadBytes: Number(env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
}

if (production) {
  if (!config.contentFile) throw new Error('Production requires a client-approved CONTENT_FILE.')
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 40 || config.seedAdminPassword.length < 12) {
    throw new Error('Set a random JWT_SECRET (40+ characters) and a strong ADMIN_PASSWORD (12+ characters).')
  }
  if (!env.API_URL || ![...origins, config.publicUrl, config.siteUrl].every((url) => /^https:\/\//i.test(url))) {
    throw new Error('Set explicit HTTPS origins for ALLOWED_ORIGIN, API_URL and SITE_URL.')
  }
}
