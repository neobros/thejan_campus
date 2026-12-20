import { z } from 'zod'

export class IntakeError extends Error {
  constructor(status, message, errors) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

export function parse(schema, value) {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const errors = {}
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || 'form'
    errors[key] ??= issue.message
  }
  throw new IntakeError(422, 'Please check the highlighted fields.', errors)
}

const text = (max) => z.string().trim().min(1, 'This field is required.').max(max)
const email = z.email().max(200)
const audience = z.enum(['domestic', 'international'])
const id = text(300)
export const keySchema = z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/, 'A valid idempotency key is required.')

export const enquirySchema = z.strictObject({
  fullName: text(120),
  email,
  phone: z.string().regex(/^\+?[\d ().-]{6,24}$/).optional(),
  country: text(80).optional(),
  audience: audience.or(z.literal('unsure')).optional(),
  topic: z.enum(['course', 'admissions', 'fees', 'international', 'agent', 'support', 'campus', 'other']),
  courseSlug: id.optional(),
  campusSlug: id.optional(),
  organisation: text(160).optional(),
  message: z.string().trim().min(10).max(3230),
  privacyAccepted: z.literal(true),
  marketingOptIn: z.boolean(),
  website: z.literal('').optional(),
}).superRefine((input, ctx) => {
  // The separate agent form has no student audience and includes an optional website in the message.
  if (input.topic === 'agent' && (!input.audience || input.organisation)) {
    if (!input.organisation) ctx.addIssue({ code: 'custom', path: ['organisation'], message: 'Enter your organisation.' })
    if (!input.country) ctx.addIssue({ code: 'custom', path: ['country'], message: 'Enter your country.' })
  } else if (input.message.length > 3000) {
    ctx.addIssue({ code: 'custom', path: ['message'], message: 'Keep your message under 3,000 characters.' })
  }
})

export function validateContext(input, { courses, campuses, settings }) {
  const errors = {}
  if (input.courseSlug && !courses.some((course) => course.slug === input.courseSlug)) errors.courseSlug = 'Choose a published course.'
  if (input.campusSlug && !campuses.some((campus) => campus.slug === input.campusSlug)) errors.campusSlug = 'Choose a published campus.'
  if (input.topic === 'agent' && !settings.features.agents) errors.topic = 'Agent enquiries are unavailable.'
  if (input.topic === 'international' && !settings.features.international) errors.topic = 'International enquiries are unavailable.'
  if (input.audience && input.audience !== 'unsure' && !settings.features[input.audience]) errors.audience = 'Choose an available student type.'
  if (Object.keys(errors).length) throw new IntakeError(422, 'Please check the highlighted fields.', errors)
}

export const applicationSchema = z.strictObject({
  selection: z.strictObject({ audience, courseSlug: id, offeringId: id, intakeId: id }),
  personal: z.strictObject({
    givenNames: text(120),
    familyName: text(120),
    preferredName: text(80).optional(),
    email,
    phone: z.string().regex(/^\+\d[\d ().-]{6,22}$/),
    dateOfBirth: z.iso.date().refine((v) => v > '1900-01-01' && v < new Date().toISOString().slice(0, 10)).optional(),
    citizenship: text(80),
    residency: text(80),
    address: text(300).optional(),
  }),
  background: z.strictObject({
    highestQualification: text(160),
    institution: text(160),
    completionYear: z.string().regex(/^\d{4}$/).refine((v) => +v >= 1940 && +v <= new Date().getFullYear() + 2),
    experience: text(1500).optional(),
    languageEvidence: text(300).optional(),
  }),
  agent: z.discriminatedUnion('viaAgent', [
    z.strictObject({ viaAgent: z.literal(false) }),
    z.strictObject({ viaAgent: z.literal(true), agentName: text(160), agentReference: text(80).optional(), agentConsent: z.literal(true) }),
  ]),
  support: z.discriminatedUnion('requested', [
    z.strictObject({ requested: z.literal(false) }),
    z.strictObject({ requested: z.literal(true), details: text(1000) }),
  ]),
  declarations: z.strictObject({ accuracy: z.literal(true), privacy: z.literal(true), admissions: z.literal(true) }),
})

export const patchSchema = z.strictObject({ step: z.int().min(0).max(6), data: applicationSchema.partial() })

export function validateProgress(step, data, { agents, settings }) {
  const sections = ['selection', 'personal', 'background', 'agent', null, 'support']
  if (sections.slice(0, step).some((key) => key && !data[key])) {
    throw new IntakeError(422, 'Please complete the previous application steps.')
  }
  if (data.agent?.viaAgent && (!settings.features.agents || !agents.some((agent) => agent.name === data.agent.agentName))) {
    throw new IntakeError(422, 'Please choose an approved agent.', { 'agent.agentName': 'Choose an approved agent.' })
  }
}

/** Resolve the relationship from the current published catalogue, including the campus-local deadline. */
export function resolveOffering(selection, { courses, settings }) {
  const course = courses.find((item) => item.slug === selection?.courseSlug)
  const offering = course?.offerings.find((item) => item.id === selection.offeringId && item.audience === selection.audience)
  const intake = offering?.intakes.find((item) => item.id === selection.intakeId && item.offeringId === offering.id)
  if (intake && settings.features[selection.audience] && ['open', 'limited'].includes(intake.status)) {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: offering.campus.timezone }).format(new Date())
    if (intake.applicationDeadline >= today && intake.startDate >= today) {
      const snapshot = {
        course: course.title, code: course.code ?? null, level: course.level, campus: offering.campus,
        deliveryMode: offering.deliveryMode, intake, fee: offering.fee,
      }
      return { course, snapshot }
    }
  }
  throw new IntakeError(409, 'This intake is no longer available. Please choose another intake.')
}

const documentLabels = {
  qualification: ['Highest qualification', 'Certificate or completion letter for your highest qualification.'],
  transcript: ['Academic transcript', 'Your academic results, with a certified translation if needed.'],
  language: ['English language evidence', 'Test results or other evidence accepted by admissions.'],
  identity: ['Identity document', 'Only include the document requested by admissions.'],
  cv: ['CV or résumé', 'Include relevant education and experience.'],
  other: ['Other supporting documents', 'Only include items that admissions has requested.'],
}
const types = z.array(z.enum(Object.keys(documentLabels))).max(6)
const rulesSchema = z.record(z.string(), z.strictObject({ required: types, optional: types }))

export function documentRequirements(course, studentType, rules) {
  let rule
  if (rules) {
    const parsed = rulesSchema.parse(JSON.parse(rules))
    rule = parsed[`${course.slug}:${studentType}`] ?? parsed[`*:${studentType}`] ?? parsed['*:*']
  }
  if (!rule && (rules || process.env.NODE_ENV === 'production')) {
    throw new IntakeError(503, 'Document requirements are unavailable for this course. Please contact admissions.')
  }
  if (!rule) {
    // Local development follows the same sample checklist as the mock adapter.
    const international = studentType === 'international'
    const english = course.category.slug === 'english'
    const short = course.category.slug === 'short-courses'
    const required = []
    if (!short && !english) required.push('qualification')
    if (!short && course.levelRank >= 5) required.push('transcript')
    if (international) required.push('identity')
    const optional = Object.keys(documentLabels).filter((type) =>
      !(short && ['qualification', 'transcript'].includes(type)) && (type !== 'language' || english || international))
    rule = { required, optional }
  }
  return [...new Set([...rule.required, ...rule.optional])].map((type) => ({
    type, label: documentLabels[type][0], description: documentLabels[type][1], required: rule.required.includes(type),
  }))
}

export function checkDocuments(requirements, documents) {
  const missing = requirements.filter((r) => r.required && !documents.some((doc) => doc.type === r.type && doc.scanStatus !== 'rejected'))
  if (missing.length) throw new IntakeError(422, `Please upload ${missing.map((r) => r.label).join(', ')}.`)
  if (documents.some((doc) => doc.scanStatus === 'rejected' || !requirements.some((r) => doc.type === r.type))) {
    throw new IntakeError(422, 'Remove rejected or unnecessary uploads before continuing.')
  }
}
