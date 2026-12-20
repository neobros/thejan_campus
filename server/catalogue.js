import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv from 'ajv'
import { createJiti } from 'jiti'
import { config } from './config.js'
import { getStore } from './store/index.js'
import { catalogue } from '../src/api/catalogue.ts'
import { createPublicApi } from '../src/api/published.ts'

const jiti = createJiti(import.meta.url, { alias: { '@': resolve(config.root, '../src') } })
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const schema = readJson(new URL('./content.schema.json', import.meta.url))
const validate = new Ajv({ strict: false }).compile(schema)
export const seed = config.contentFile ? readJson(config.contentFile) : jiti('../src/api/mock/content.ts').demoContent

export function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const validDate = (date) => /^\d{4}-\d\d-\d\d$/.test(date) && !isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date)

function checkFields(value, depth = 0) {
  if (typeof value !== 'object' || !value) return
  check(depth < 40, 'Content is nested too deeply.')
  for (const [key, field] of Object.entries(value)) {
    check(!['__proto__', 'constructor', 'prototype'].includes(key) && !key.startsWith('$') && !key.includes('.'), 'Invalid property.')
    if (typeof field === 'string' && field) {
      if (/^(href|src|website|.*url)$/i.test(key)) {
        check(/^(?:https?:\/\/|\/(?!\/)|#|mailto:|tel:)/i.test(field) && !/[\x00-\x1F\\]/.test(field), 'Invalid link or media URL.')
      }
      if (key === 'timezone' || key === 'locale') {
        try {
          new Intl.DateTimeFormat(key === 'locale' ? field : undefined, key === 'timezone' ? { timeZone: field } : {})
        } catch { check(false, 'Invalid timezone or locale.') }
      }
      if (key === 'currency') check(/^[A-Z]{3}$/.test(field), 'Use a three-letter currency code.')
      if (key === 'amount') check(/^\d+(\.\d{1,2})?$/.test(field) && Number(field) > 0, 'Use a positive decimal amount.')
    } else checkFields(field, depth + 1)
  }
}

export function validateContent(data, draftCourse) {
  if (!validate(data)) {
    const issue = validate.errors[0]
    check(false, (issue.instancePath || 'Content') + ' ' + issue.message + ' ' + (issue.params.missingProperty || issue.params.additionalProperty || ''), 422)
  }
  checkFields(data)
  const ids = new Set()
  for (const [section, items] of Object.entries(data)) {
    if (!Array.isArray(items)) continue
    const names = new Set()
    for (const item of items) {
      const slug = item.slug ?? item.id
      check(slug && !names.has(slug), 'Missing or duplicate identifier in ' + section + '.')
      if ('slug' in item) {
        check(slug.split('/').every((s) => slugPattern.test(s) && s !== 'constructor') && (section === 'pages' || !slug.includes('/')), 'Invalid slug in ' + section)
      }
      names.add(slug)
    }
  }
  const unique = (id) => {
    check(id && !ids.has(id), 'Missing or duplicate course, offering or intake ID.')
    ids.add(id)
  }
  for (const course of data.courses) {
    unique(course.id)
    check(course.title.trim(), 'Course title is required.')
    if (course !== draftCourse) check(course.summary.trim() && course.level.trim(), 'Add a qualification level and summary before publishing.')
    check(data.categories.some((cat) => cat.slug === course.category.slug), 'Choose a valid study area.')
    for (const offering of course.offerings) {
      unique(offering.id)
      check(data.campuses.some((c) => c.slug === offering.campus.slug), 'Choose a valid campus.')
      for (const intake of offering.intakes) {
        unique(intake.id)
        check(intake.offeringId === offering.id && validDate(intake.startDate) && validDate(intake.applicationDeadline) &&
          intake.applicationDeadline <= intake.startDate, 'Invalid intake or application deadline.')
      }
      const fee = offering.fee
      if (fee) check(fee.audience === offering.audience && validDate(fee.validFrom) &&
        (!fee.validTo || (validDate(fee.validTo) && fee.validTo >= fee.validFrom)), 'Invalid fee audience or validity dates.')
    }
  }
  if (config.production) check(!data.settings.demo && !/\[[A-Z][A-Z0-9_]+\]|demo-placeholder\.pdf|\(demo\)/.test(JSON.stringify(data)), 'Remove demo data and placeholders before publishing.')
}
validateContent(seed)

// The newest effective publication wins. Drafts and review copies never enter the public API.
export function publishedSections(revisions, now = new Date().toISOString()) {
  const published = {}
  for (const revision of revisions) {
    if (revision.state === 'published' && revision.publishAt <= now && revision.section !== 'courses') {
      published[revision.section] = revision.data
    }
  }
  return published
}

export async function currentContent() {
  const store = await getStore()
  const [overrides, revisions] = await Promise.all([store.getContent(), store.listRevisions()])
  overrides.published = publishedSections(revisions)
  return overrides
}

export async function getCatalogue() {
  return catalogue(seed, await currentContent(), false, config.publicUrl)
}

export async function getPublicApi() {
  return createPublicApi(await getCatalogue())
}

/** Raw content for editing retains unpublished categories and unmodified feature flags. */
export function editableData(overrides) {
  const data = { ...seed, ...overrides.published }
  const courses = [...data.courses, ...overrides.extraCourses].map((course) => ({
    ...course, ...overrides.courseOverrides[course.slug]?.patch,
  }))
  return { ...data, courses }
}
