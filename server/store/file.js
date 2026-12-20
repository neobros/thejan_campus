import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { config } from '../config.js'

const empty = () => ({
  admins: [], courseOverrides: {}, extraCourses: {}, categoryOverrides: {}, revisions: [], audit: [],
})

/** Single-process store. Serialize writes and publish a snapshot only after atomic replacement. */
export function createFileStore() {
  const file = resolve(config.dataDir, 'content.json')
  let state = empty()
  let queue = Promise.resolve()

  function change(edit) {
    const task = queue.then(async () => {
      const next = structuredClone(state)
      const result = edit(next)
      await writeFile(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
      await rename(file + '.tmp', file)
      state = next
      return result
    })
    queue = task.catch(() => {})
    return task
  }

  return {
    kind: 'file',
    async init() {
      await mkdir(config.dataDir, { recursive: true })
      try {
        state = { ...empty(), ...JSON.parse(await readFile(file, 'utf8')) }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    },

    async listAdmins() { return state.admins },
    async findAdmin(username) { return state.admins.find((a) => a.username === username) },
    createAdmin(username, passwordHash, roles = ['admin']) {
      return change((s) => {
        if (s.admins.some((a) => a.username === username)) throw Object.assign(new Error('Username already exists.'), { status: 409 })
        s.admins.push({ username, passwordHash, roles, disabled: false, version: 0 })
      })
    },
    updateAdmin(username, patch) {
      return change((s) => {
        const admin = s.admins.find((a) => a.username === username)
        Object.assign(admin, patch, { version: (admin.version ?? 0) + 1 })
      })
    },
    async listRevisions() { return state.revisions },
    saveRevision(revision) { return change((s) => { s.revisions.push(revision) }) },
    async listAudit() { return state.audit.slice(-250).reverse() },
    log(entry) { return change((s) => { s.audit.push(entry) }) },

    async getContent() {
      return {
        courseOverrides: state.courseOverrides,
        extraCourses: Object.values(state.extraCourses),
        categoryOverrides: state.categoryOverrides,
      }
    },

    upsertCourseOverride(slug, patch) {
      return change((s) => {
        const prev = s.courseOverrides[slug] || {}
        s.courseOverrides[slug] = { ...prev, patch: { ...prev.patch, ...patch }, updatedAt: new Date().toISOString() }
        return s.courseOverrides[slug]
      })
    },
    setCourseDeleted(slug, deleted) {
      return change((s) => {
        s.courseOverrides[slug] = { ...s.courseOverrides[slug], deleted, updatedAt: new Date().toISOString() }
      })
    },
    addExtraCourse(course) {
      return change((s) => { s.extraCourses[course.slug] = course })
    },
    removeExtraCourse(slug) {
      return change((s) => {
        delete s.extraCourses[slug]
        delete s.courseOverrides[slug]
      })
    },
    setCategoryEnabled(slug, enabled) {
      return change((s) => { s.categoryOverrides[slug] = { enabled, updatedAt: new Date().toISOString() } })
    },
  }
}
