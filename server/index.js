import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import express from 'express'
import cors from 'cors'
import { config } from './config.js'
import { getStore } from './store/index.js'
import { contentRouter } from './routes/content.js'
import { adminRouter } from './routes/admin.js'
import { intakeRouter, startNotifications } from './routes/intake.js'
import { getCatalogue } from './catalogue.js'

export const app = express()
app.disable('x-powered-by')
app.set('query parser', 'simple')
app.use(cors({ origin: config.origins.includes('*') ? true : config.origins }))
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('X-Robots-Tag', 'noindex, nofollow')
  next()
})
app.use('/api/admin', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store')
  next()
})
if (config.coursesOnly) {
  const available = /^\/(?:settings|navigation|search|courses(?:\/[^/]+)?|course-categories(?:\/[^/]+)?|course-pdfs\/[^/]+|applications\/email|admin\/(?:login|me|catalogue|uploads|course-pdfs|courses(?:\/[^/]+(?:\/deleted)?)?|categories\/[^/]+|drafts\/(?:courses|categories)\/[^/]+(?:\/publish)?))\/?$/i
  app.use('/api', (req, res, next) => {
    if (available.test(req.path) || (req.path === '/pages' && req.query.path === 'courses')) return next()
    res.set('Cache-Control', 'no-store').status(503).json({ message: 'Coming Soon' })
  })
}
app.use(express.json({ limit: '2mb' }))
// Only generated, transcoded images may be served from public storage.
app.get('/uploads/:file', (req, res, next) => {
  if (!/^[a-f0-9-]{36}\.webp$/.test(req.params.file)) return next()
  res.set('Content-Security-Policy', "default-src 'none'")
  res.sendFile(req.params.file, { root: resolve(config.root, config.uploadDir) })
})
app.get('/health', (_req, res) => res.json({ ok: true }))
app.use(contentRouter)
app.use(intakeRouter)
app.use(adminRouter)
app.use((_req, res) => res.status(404).json({ message: 'Not found.' }))
app.use((err, _req, res, _next) => {
  const status = err.name === 'MulterError' ? 400 : err.status || 500
  if (status >= 500) console.error('[api]', err.name, err.code || 'internal error')
  res.status(status).json({ message: status >= 500 ? 'Server error.' : err.message || 'Invalid request.' })
})

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await getStore()
  const { settings } = await getCatalogue()
  if (!config.coursesOnly) startNotifications()
  app.listen(config.port, config.host, () => {
    console.log('Campus API on ' + config.host + ':' + config.port + (settings.demo ? ' (demo content)' : ''))
  })
}
