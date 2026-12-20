import type { CampusApi } from '@/api/contract'
import { ApiError } from '@/api/errors'
import type { ApplicationDraft, ApplicationReceipt, Course, DocumentRequirement, DraftHandle, EnquiryReceipt, UploadedDocument } from '@/api/types'
import { uuid } from '@/lib/ids'
import { catalogue, isIntakeAvailable } from '../catalogue'
import type { Overrides } from '../content'
import { createPublicApi } from '../published'
import { demoContent } from './content'
import { todayIso } from './catalogue'
import { load, makeReference, save } from './store'

const DECLARATION_VERSIONS = { accuracy: 'demo-1.0', privacy: 'demo-1.0', admissions: 'demo-1.0' }
const DRAFT_LIFETIME_DAYS = 7
const SCAN_SECONDS = 3

/* ------------------------------------------------------------------------------------------------
 * Draft / application persistence (demo only — localStorage)
 * ---------------------------------------------------------------------------------------------- */

interface StoredDraft extends ApplicationDraft {
  token: string
}

interface StoredApplication {
  reference: string
  receivedAt: string
  draft: Omit<StoredDraft, 'token'>
  snapshot: unknown
}

function getDrafts() {
  return load<Record<string, StoredDraft>>('drafts', {})
}

function requireDraft(handle: DraftHandle): StoredDraft {
  const draft = getDrafts()[handle.id]
  if (!draft || draft.token !== handle.token) throw new ApiError('This application draft could not be found. Please start again.', 404)
  if (draft.expiresAt < new Date().toISOString()) throw new ApiError('This application draft has expired. Please start a new application.', 410)
  return draft
}

function withScanState(doc: UploadedDocument): UploadedDocument {
  if (doc.scanStatus !== 'pending') return doc
  const elapsed = (Date.now() - new Date(doc.uploadedAt).getTime()) / 1000
  return elapsed > SCAN_SECONDS ? { ...doc, scanStatus: 'clean' } : doc
}

function publicDraft({ token: _token, ...draft }: StoredDraft): ApplicationDraft {
  return { ...draft, documents: draft.documents.map(withScanState) }
}

function documentRequirements(draft: StoredDraft, courseBySlug: Map<string, Course>): DocumentRequirement[] {
  const selection = draft.data.selection
  const course = selection ? courseBySlug.get(selection.courseSlug) : undefined
  const international = selection?.audience === 'international'
  const isEnglish = course?.category.slug === 'english'
  const isShort = course?.category.slug === 'short-courses'
  const list: DocumentRequirement[] = []
  if (!isShort) {
    list.push({
      type: 'qualification',
      label: 'Highest qualification',
      description: 'Certificate or completion letter for your highest completed qualification.',
      required: !isEnglish,
    })
    list.push({
      type: 'transcript',
      label: 'Academic transcript',
      description: 'Results for your highest qualification. Include a certified English translation if needed.',
      required: (course?.levelRank ?? 0) >= 5,
    })
  }
  if (international || isEnglish) {
    list.push({
      type: 'language',
      label: 'English language evidence',
      description: 'Test results or other evidence accepted by admissions. Leave this empty if you are not sure — we will advise you.',
      required: false,
    })
  }
  list.push({
    type: 'identity',
    label: 'Identity document',
    description: international ? 'Passport identity page.' : 'Only needed if requested by admissions.',
    required: international,
  })
  list.push({ type: 'cv', label: 'CV or résumé', description: 'Optional — useful if you are relying on work experience.', required: false })
  list.push({ type: 'other', label: 'Other supporting documents', description: 'Anything else you would like admissions to consider.', required: false })
  return list
}

/* ------------------------------------------------------------------------------------------------ */

export function createMockApi({ latency, overrides = { courseOverrides: {}, categoryOverrides: {}, extraCourses: [] }, assetBase }: {
  latency: number
  overrides?: Overrides
  assetBase?: string
}): CampusApi {
  const content = catalogue(demoContent, overrides, false, assetBase)
  const { courses } = content
  const courseBySlug = new Map(courses.map((course) => [course.slug, course]))
  const published = createPublicApi(content)

  function respond<T>(produce: () => T): Promise<T> {
    const wait = latency ? latency * (0.6 + Math.random() * 0.8) : 0
    return new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          // structuredClone keeps callers from mutating the demo dataset.
          resolve(structuredClone(produce()))
        } catch (error) {
          reject(error)
        }
      }, wait)
    })
  }

  const offeringIndex = new Map(
    courses.flatMap((course) => course.offerings.map((offering) => [offering.id, { course, offering }] as const)),
  )

  const reads = Object.fromEntries(Object.entries(published).map(([key, read]) => [
    key, async (...args: never[]) => {
      await respond(() => null)
      return structuredClone(await (read as (...args: never[]) => Promise<unknown>)(...args))
    },
  ])) as typeof published

  return {
    ...reads,
    createEnquiry: (input, { idempotencyKey }) =>
      respond<EnquiryReceipt>(() => {
        const receipts = load<Record<string, EnquiryReceipt>>('enquiry-receipts', {})
        if (receipts[idempotencyKey]) return receipts[idempotencyKey]
        const fieldErrors: Record<string, string> = {}
        if (!input.fullName?.trim()) fieldErrors.fullName = 'Enter your full name.'
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email ?? '')) fieldErrors.email = 'Enter a valid email address.'
        if (!input.message?.trim() || input.message.trim().length < 10) fieldErrors.message = 'Tell us a little more (at least 10 characters).'
        if (!input.privacyAccepted) fieldErrors.privacyAccepted = 'Please confirm you have read the privacy notice.'
        if (Object.keys(fieldErrors).length) throw new ApiError('Please check the highlighted fields.', 422, fieldErrors)
        const receipt: EnquiryReceipt = { reference: makeReference('ENQ'), receivedAt: new Date().toISOString() }
        // Honeypot filled → behave as if accepted but do not store (anti-spam).
        if (!input.website) {
          const stored = load<unknown[]>('enquiries', [])
          save('enquiries', [...stored, { ...receipt, input: { ...input, website: undefined } }])
        }
        save('enquiry-receipts', { ...receipts, [idempotencyKey]: receipt })
        return receipt
      }),

    createApplicationDraft: () =>
      respond<DraftHandle>(() => {
        const drafts = getDrafts()
        const now = Date.now()
        // Drop expired drafts (retention is configurable on the real backend).
        for (const [id, draft] of Object.entries(drafts)) if (new Date(draft.expiresAt).getTime() < now) delete drafts[id]
        const id = uuid()
        const token = uuid()
        const expiresAt = new Date(now + DRAFT_LIFETIME_DAYS * 86_400_000).toISOString()
        drafts[id] = { id, token, expiresAt, step: 0, data: {}, documents: [], declarationVersions: DECLARATION_VERSIONS }
        save('drafts', drafts)
        return { id, token, expiresAt }
      }),

    getApplicationDraft: (handle) => respond(() => publicDraft(requireDraft(handle))),

    saveApplicationDraft: (handle, patch) =>
      respond(() => {
        const draft = requireDraft(handle)
        const next: StoredDraft = { ...draft, step: Math.max(draft.step, patch.step), data: { ...draft.data, ...patch.data } }
        save('drafts', { ...getDrafts(), [draft.id]: next })
        return publicDraft(next)
      }),

    getDocumentRequirements: (handle) => respond(() => documentRequirements(requireDraft(handle), courseBySlug)),

    uploadApplicationDocument: (handle, type, file, onProgress) =>
      new Promise<UploadedDocument>((resolve, reject) => {
        let draft: StoredDraft
        try {
          draft = requireDraft(handle)
        } catch (error) {
          reject(error)
          return
        }
        let progress = 0
        const timer = setInterval(() => {
          progress = Math.min(1, progress + 0.12 + Math.random() * 0.18)
          onProgress?.(progress)
          if (progress < 1) return
          clearInterval(timer)
          const doc: UploadedDocument = {
            id: uuid(),
            type,
            fileName: file.name,
            sizeBytes: file.size,
            mimeType: file.type || 'application/octet-stream',
            scanStatus: 'pending',
            uploadedAt: new Date().toISOString(),
          }
          // Demo mode stores metadata only — file contents never leave the browser.
          save('drafts', { ...getDrafts(), [draft.id]: { ...draft, documents: [...requireDraft(handle).documents, doc] } })
          resolve(doc)
        }, Math.max(80, latency / 2))
      }),

    removeApplicationDocument: (handle, documentId) =>
      respond(() => {
        const draft = requireDraft(handle)
        save('drafts', { ...getDrafts(), [draft.id]: { ...draft, documents: draft.documents.filter((d) => d.id !== documentId) } })
      }),

    submitApplication: (handle, { idempotencyKey }) =>
      respond<ApplicationReceipt>(() => {
        const receipts = load<Record<string, ApplicationReceipt>>('application-receipts', {})
        if (receipts[idempotencyKey]) return receipts[idempotencyKey]

        const draft = requireDraft(handle)
        const { selection, personal, background, declarations } = draft.data
        if (!selection || !personal || !background) throw new ApiError('Some application steps are incomplete.', 422)
        if (!declarations?.accuracy || !declarations.privacy || !declarations.admissions)
          throw new ApiError('Please accept the declarations before submitting.', 422)

        // Revalidate the selection at the moment of submission (spec §6.2).
        const match = offeringIndex.get(selection.offeringId)
        const intake = match?.offering.intakes.find((i) => i.id === selection.intakeId)
        if (!match || match.course.slug !== selection.courseSlug || !intake || !isIntakeAvailable(intake)) {
          throw new ApiError('This intake is no longer accepting applications. Please choose another intake.', 409)
        }
        const missing = documentRequirements(draft, courseBySlug).filter((r) => r.required && !draft.documents.some((d) => d.type === r.type))
        if (missing.length) throw new ApiError(`Please upload: ${missing.map((m) => m.label).join(', ')}.`, 422)

        const receipt: ApplicationReceipt = {
          reference: makeReference('APP'),
          receivedAt: new Date().toISOString(),
          courseTitle: match.course.title,
          campusName: match.offering.campus.name,
          intakeStartDate: intake.startDate,
          email: personal.email,
        }
        const { token: _token, ...stored } = draft
        const applications = load<StoredApplication[]>('applications', [])
        save('applications', [
          ...applications,
          {
            reference: receipt.reference,
            receivedAt: receipt.receivedAt,
            draft: stored,
            // Snapshot of what the applicant saw: course, intake and fee schedule at submission time.
            snapshot: { course: match.course.title, intake, fee: match.offering.fee, declarationVersions: draft.declarationVersions },
          },
        ])
        save('application-receipts', { ...receipts, [idempotencyKey]: receipt })
        const drafts = getDrafts()
        delete drafts[draft.id]
        save('drafts', drafts)
        return receipt
      }),
  }
}

export { todayIso }
