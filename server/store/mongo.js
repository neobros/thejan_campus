import mongoose from 'mongoose'
import { config } from '../config.js'

/**
 * MongoDB store (used when MONGODB_URI is set). Same async interface as the file store.
 * Admin edits are stored as per-course "overrides" (a patch merged over the demo data), plus
 * any fully admin-created courses and per-category on/off flags.
 */
const { Schema, model } = mongoose

const AdminSchema = new Schema({
  username: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  roles: { type: [String], default: ['admin'] },
  disabled: Boolean,
  version: Number,
})

const CourseOverrideSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, index: true },
    patch: { type: Schema.Types.Mixed, default: {} },
    deleted: { type: Boolean, default: false },
  },
  { timestamps: true, minimize: false },
)

const ExtraCourseSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, index: true },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
)

const CategoryOverrideSchema = new Schema(
  { slug: { type: String, required: true, unique: true, index: true }, enabled: { type: Boolean, default: true } },
  { timestamps: true },
)

export async function createMongoStore() {
  let Admin, CourseOverride, ExtraCourse, CategoryOverride, Revision, Audit
  let ready = null

  async function init() {
    ready ??= (async () => {
      await mongoose.connect(config.mongoUri, { dbName: config.dbName })
      Revision = mongoose.models.Revision || model('Revision', new Schema({ record: Schema.Types.Mixed }, { minimize: false }))
      Audit = mongoose.models.Audit || model('Audit', new Schema({ record: Schema.Types.Mixed }))
      Admin = mongoose.models.Admin || model('Admin', AdminSchema)
      CourseOverride = mongoose.models.CourseOverride || model('CourseOverride', CourseOverrideSchema)
      ExtraCourse = mongoose.models.ExtraCourse || model('ExtraCourse', ExtraCourseSchema)
      CategoryOverride = mongoose.models.CategoryOverride || model('CategoryOverride', CategoryOverrideSchema)
    })()
    return ready
  }

  return {
    kind: 'mongo',
    init,

    async listAdmins() {
      return Admin.find().lean()
    },
    async findAdmin(username) {
      return Admin.findOne({ username }).lean()
    },
    async createAdmin(username, passwordHash, roles = ['admin']) {
      await Admin.create({ username, passwordHash, roles })
    },
    async updateAdmin(username, patch) {
      await Admin.updateOne({ username }, { $set: patch, $inc: { version: 1 } })
    },
    async listRevisions() { return (await Revision.find().sort({ _id: 1 }).lean()).map((r) => r.record) },
    async saveRevision(record) { await Revision.create({ record }) },
    async listAudit() { return (await Audit.find().sort({ _id: -1 }).limit(250).lean()).map((a) => a.record) },
    async log(record) { await Audit.create({ record }) },

    async getContent() {
      const [overrides, extras, cats] = await Promise.all([
        CourseOverride.find().lean(),
        ExtraCourse.find().lean(),
        CategoryOverride.find().lean(),
      ])
      const courseOverrides = {}
      for (const o of overrides) courseOverrides[o.slug] = { patch: o.patch || {}, deleted: !!o.deleted, updatedAt: o.updatedAt }
      const categoryOverrides = {}
      for (const c of cats) categoryOverrides[c.slug] = { enabled: c.enabled, updatedAt: c.updatedAt }
      return { courseOverrides, extraCourses: extras.map((e) => e.data), categoryOverrides }
    },

    async upsertCourseOverride(slug, patch) {
      const existing = await CourseOverride.findOne({ slug })
      const merged = { ...(existing?.patch || {}), ...patch }
      const doc = await CourseOverride.findOneAndUpdate({ slug }, { $set: { patch: merged } }, { new: true, upsert: true })
      return { patch: doc.patch, deleted: !!doc.deleted, updatedAt: doc.updatedAt }
    },
    async setCourseDeleted(slug, deleted) {
      await CourseOverride.findOneAndUpdate({ slug }, { $set: { deleted } }, { upsert: true })
    },
    async addExtraCourse(course) {
      await ExtraCourse.findOneAndUpdate({ slug: course.slug }, { $set: { data: course } }, { upsert: true })
    },
    async removeExtraCourse(slug) {
      await Promise.all([ExtraCourse.deleteOne({ slug }), CourseOverride.deleteOne({ slug })])
    },

    async setCategoryEnabled(slug, enabled) {
      await CategoryOverride.findOneAndUpdate({ slug }, { $set: { enabled } }, { upsert: true })
    },
  }
}
