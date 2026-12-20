/**
 * Dev-only: dump the demo dataset (courses + study areas) to JSON so the backend can seed MongoDB.
 * Run:  npx vite-node scripts/export-seed.ts
 * Output: server/seed-data/courses.json, server/seed-data/categories.json
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createMockApi } from '../src/api/mock'

const OUT = fileURLToPath(new URL('../server/seed-data/', import.meta.url))

async function main() {
  const api = createMockApi({ latency: 0 })

  const categories = await api.listCategories()
  const list = await api.listCourses({ pageSize: 1000 })
  const courses = []
  for (const summary of list.items) {
    courses.push(await api.getCourse(summary.slug))
  }

  await mkdir(OUT, { recursive: true })
  await writeFile(`${OUT}courses.json`, JSON.stringify(courses, null, 2))
  await writeFile(`${OUT}categories.json`, JSON.stringify(categories, null, 2))

  console.log(`Exported ${courses.length} courses and ${categories.length} study areas to server/seed-data/`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
