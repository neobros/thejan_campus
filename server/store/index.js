import bcrypt from 'bcryptjs'
import { config } from '../config.js'
import { createFileStore } from './file.js'

/**
 * Resolves the content store (MongoDB when MONGODB_URI is set, otherwise a JSON-file store),
 * connects it, and seeds the admin account on first run.
 */
let storePromise = null

export function getStore() {
  storePromise ??= (async () => {
    let store
    if (config.mongoUri) {
      const { createMongoStore } = await import('./mongo.js')
      store = await createMongoStore()
      await store.init()
      console.log(`[store] MongoDB connected (${config.dbName})`)
    } else {
      store = createFileStore()
      await store.init()
      console.log('[store] using JSON-file store (set MONGODB_URI to use MongoDB)')
    }

    // Seed the admin account once.
    const admins = await store.listAdmins()
    if (admins.length === 0) {
      const hash = await bcrypt.hash(config.seedAdminPassword, 10)
      await store.createAdmin(config.seedAdminUser, hash)
      console.log(`[store] seeded admin "${config.seedAdminUser}" (change ADMIN_PASSWORD in server/.env)`)
    }

    if (config.production) {
      for (const account of await store.listAdmins()) {
        if (!account.disabled && await bcrypt.compare('admin123', account.passwordHash)) {
          throw new Error('Disable or reset development accounts before production use.')
        }
      }
    }
    return store
  })()
  return storePromise
}
