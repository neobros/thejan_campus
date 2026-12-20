import { zodResolver } from '@hookform/resolvers/zod'
import {
  ArrowLeft,
  BookOpen,
  Check,
  FileText,
  GraduationCap,
  LifeBuoy,
  Mail,
  Paperclip,
  Phone,
  Send,
  ShieldCheck,
  UploadCloud,
  UserRound,
  X,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState } from 'react'
import { useForm, type Path } from 'react-hook-form'
import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { useSettings } from '@/api/queries'
import { AnimatedCheck, Aurora, GridBackdrop } from '@/components/motion/effects'
import { AppLink } from '@/components/ui/AppLink'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Callout } from '@/components/ui/feedback'
import { Checkbox, Field, FieldError, Fieldset, Input, Select, Textarea } from '@/components/ui/form'
import { Eyebrow, Section } from '@/components/ui/Section'
import { env } from '@/config/env'
import { cn } from '@/lib/cn'
import { isDialable, isEmail, telHref } from '@/lib/links'
import { EASE_OUT_EXPO } from '@/lib/motion'
import { Seo } from '@/lib/seo'

/* ------------------------------------------------------------------------------------------------
 * Reference data (from the AIT / Centre of Excellence enrolment form)
 * ---------------------------------------------------------------------------------------------- */

const COURSE_GROUPS: { label: string; courses: { code: string; name: string }[] }[] = [
  {
    label: 'Beauty & Hairdressing',
    courses: [
      { code: 'SHB30416', name: 'Certificate III in Hairdressing' },
      { code: 'SHB50216', name: 'Diploma of Salon Management' },
      { code: 'SHB30121', name: 'Certificate III in Beauty Services' },
      { code: 'SHB40121', name: 'Certificate IV in Beauty Therapy' },
      { code: 'SHB50121', name: 'Diploma of Beauty Therapy' },
    ],
  },
  {
    label: 'Civil Construction Design',
    courses: [
      { code: 'RII50520', name: 'Diploma of Civil Construction Design' },
      { code: 'RII60520', name: 'Advanced Diploma of Civil Construction Design' },
    ],
  },
  {
    label: 'Building & Construction',
    courses: [
      { code: 'CPC30220', name: 'Certificate III in Carpentry' },
      { code: 'CPC31320', name: 'Certificate III in Wall and Floor Tiling' },
      { code: 'CPC30620', name: 'Certificate III in Painting and Decorating' },
      { code: 'CPC31020', name: 'Certificate III in Solid Plastering' },
      { code: 'CPC31220', name: 'Certificate III in Wall and Ceiling Lining' },
    ],
  },
]

const COURSE_NAMES = new Map(COURSE_GROUPS.flatMap((g) => g.courses).map((c) => [c.code, `${c.code} — ${c.name}`]))

const EDUCATION_LEVELS = [
  'Year 11 or below',
  'Year 12 / GCE A-Levels',
  'Certificate / Vocational qualification',
  'Diploma',
  'Bachelor’s degree or higher',
]

const ENGLISH_OPTIONS = [
  'English was the language of instruction in my studies',
  'I have an IELTS / PTE / TOEFL result',
  'I will complete an English test before starting',
  'Not sure yet — please advise me',
]

/* ------------------------------------------------------------------------------------------------
 * Validation
 * ---------------------------------------------------------------------------------------------- */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+?[\d\s().-]{6,24}$/

const schema = z.object({
  courses: z.array(z.string()).min(1, 'Select at least one course you’d like to apply for.'),
  startDate: z.string().trim().max(40),
  givenNames: z.string().trim().min(1, 'Enter your given name(s).').max(120, 'Keep this under 120 characters.'),
  familyName: z.string().trim().min(1, 'Enter your family name.').max(120, 'Keep this under 120 characters.'),
  dateOfBirth: z.string().trim().min(1, 'Enter your date of birth.'),
  gender: z.string().trim().min(1, 'Please choose an option.'),
  email: z.string().trim().min(1, 'Enter your email address.').refine((v) => EMAIL.test(v), 'Enter a valid email address, like name@example.com.'),
  phone: z.string().trim().min(1, 'Enter your phone number.').refine((v) => PHONE.test(v), 'Enter a valid phone number, including the country code.'),
  nationality: z.string().trim().min(1, 'Enter your nationality.').max(80, 'Keep this under 80 characters.'),
  country: z.string().trim().min(1, 'Enter the country you live in.').max(80, 'Keep this under 80 characters.'),
  address: z.string().trim().max(400, 'Keep your address under 400 characters.'),
  highestEducation: z.string().trim().min(1, 'Select your highest completed level.'),
  english: z.string().trim().min(1, 'Please choose an option.'),
  englishNote: z.string().trim().max(200, 'Keep this under 200 characters.'),
  emergencyName: z.string().trim().max(120, 'Keep this under 120 characters.'),
  emergencyPhone: z
    .string()
    .trim()
    .max(40, 'Keep this under 40 characters.')
    .refine((v) => !v || PHONE.test(v), 'Enter a valid phone number, or leave it blank.'),
  message: z.string().trim().max(2000, 'Keep your message under 2,000 characters.'),
  declaration: z.boolean().refine((v) => v, 'Please confirm the information you have given is true and accurate.'),
  consent: z.boolean().refine((v) => v, 'Please agree to be contacted about your application.'),
  /** Honeypot — hidden from people; bots tend to fill it in. */
  trap: z.string(),
})

type Values = z.input<typeof schema>
type Output = z.output<typeof schema>

const DEFAULTS: Values = {
  courses: [],
  startDate: '',
  givenNames: '',
  familyName: '',
  dateOfBirth: '',
  gender: '',
  email: '',
  phone: '',
  nationality: '',
  country: '',
  address: '',
  highestEducation: '',
  english: '',
  englishNote: '',
  emergencyName: '',
  emergencyPhone: '',
  message: '',
  declaration: false,
  consent: false,
  trap: '',
}

/* ------------------------------------------------------------------------------------------------
 * Steps
 * ---------------------------------------------------------------------------------------------- */

const STEPS = [
  { id: 'personal', title: 'Personal details', icon: UserRound, description: 'Tell us who you are and how to reach you. Please use the name shown on your passport or national ID.' },
  { id: 'course', title: 'Course selection', icon: GraduationCap, description: 'Choose the programmes you’d like to be considered for and when you’d like to start.' },
  { id: 'education', title: 'Education & English', icon: BookOpen, description: 'A quick snapshot of your background — admissions will confirm the details with you.' },
  { id: 'declaration', title: 'Documents & declaration', icon: ShieldCheck, description: 'Add any supporting documents (optional), then confirm your details to submit.' },
] as const

/** Fields validated before you can leave each step. */
const STEP_FIELDS: Path<Values>[][] = [
  ['givenNames', 'familyName', 'dateOfBirth', 'gender', 'email', 'phone', 'nationality', 'country', 'address'],
  ['courses', 'startDate'],
  ['highestEducation', 'english', 'englishNote', 'emergencyName', 'emergencyPhone'],
  ['message', 'declaration', 'consent'],
]

const LAST_STEP = STEPS.length - 1

/* ------------------------------------------------------------------------------------------------
 * Attachments
 * ---------------------------------------------------------------------------------------------- */

const MAX_FILE_BYTES = 5 * 1024 * 1024 // 5 MB per file
const MAX_TOTAL_BYTES = 15 * 1024 * 1024 // 15 MB in total
const MAX_FILES = 6

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/* ------------------------------------------------------------------------------------------------
 * Submission
 * ---------------------------------------------------------------------------------------------- */

/** Resolved submit endpoint (Web3Forms by default once a key is set), or '' when nothing is configured. */
const ENDPOINT = env.applyEndpoint || (env.applyAccessKey ? 'https://api.web3forms.com/submit' : '')
const CONFIGURED = Boolean(ENDPOINT)
/** FormSubmit needs its non-ajax endpoint for a native multipart post that carries file attachments. */
const NATIVE_ENDPOINT = ENDPOINT.replace('/ajax/', '/')
const IS_FORMSUBMIT = /formsubmit\.co/i.test(ENDPOINT)
const IS_WEB3FORMS = /web3forms\.com/i.test(ENDPOINT)
/**
 * Offer the uploader for any service except Web3Forms free (which rejects attachments).
 * Our own backend and FormSubmit both accept files; only the transport differs (ajax vs native post).
 */
const SUPPORTS_UPLOADS = env.applyEnableUploads && !IS_WEB3FORMS

function buildPayload(values: Output, files: File[]) {
  const fd = new FormData()
  const subject = `New application — ${values.givenNames} ${values.familyName}`.trim()
  // Web3Forms fields
  if (env.applyAccessKey) fd.append('access_key', env.applyAccessKey)
  fd.append('from_name', 'AIT website — Apply')
  fd.append('subject', subject)
  // FormSubmit.co fields (ignored by Web3Forms, so the payload works with either service)
  fd.append('_subject', subject)
  fd.append('_template', 'table')
  fd.append('_captcha', 'false')
  // Honeypot (only a bot fills `trap`): flag it to both services
  if (values.trap) {
    fd.append('botcheck', values.trap)
    fd.append('_honey', values.trap)
  }

  fd.append('Courses applied for', values.courses.map((c) => COURSE_NAMES.get(c) ?? c).join('\n'))
  fd.append('Preferred start', values.startDate || '—')
  fd.append('Preferred location', 'Colombo, Sri Lanka')
  fd.append('Given names', values.givenNames)
  fd.append('Family name', values.familyName)
  fd.append('Date of birth', values.dateOfBirth)
  fd.append('Gender', values.gender)
  fd.append('Email', values.email)
  fd.append('Phone', values.phone)
  fd.append('Nationality', values.nationality)
  fd.append('Country of residence', values.country)
  fd.append('Home address', values.address || '—')
  fd.append('Highest completed education', values.highestEducation)
  fd.append('English proficiency', [values.english, values.englishNote].filter(Boolean).join(' — '))
  fd.append('Emergency contact', [values.emergencyName, values.emergencyPhone].filter(Boolean).join(' · ') || '—')
  fd.append('Message', values.message || '—')
  fd.append('Declaration', 'Confirmed the information is true and accurate')

  files.forEach((file, i) => fd.append(i === 0 ? 'attachment' : `attachment_${i + 1}`, file, file.name))
  return fd
}

/**
 * Submit as a real multipart form (not fetch) so file attachments are delivered. FormSubmit emails
 * the files, then redirects the browser to `_next` — we send it back to /apply?submitted=1, where the
 * page shows the success panel. Used only when attachments are enabled.
 */
function submitNative(values: Output, files: File[]) {
  const subject = `New application — ${values.givenNames} ${values.familyName}`.trim()
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = NATIVE_ENDPOINT
  form.enctype = 'multipart/form-data'
  form.style.display = 'none'

  const add = (name: string, value: string) => {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = value
    form.appendChild(input)
  }

  add('_subject', subject)
  add('_template', 'table')
  add('_captcha', 'false')
  add('_next', `${window.location.origin}/apply?submitted=1`)
  add('from_name', 'AIT website — Apply')
  add('Courses applied for', values.courses.map((c) => COURSE_NAMES.get(c) ?? c).join(', '))
  add('Preferred start', values.startDate || '—')
  add('Preferred location', 'Colombo, Sri Lanka')
  add('Given names', values.givenNames)
  add('Family name', values.familyName)
  add('Date of birth', values.dateOfBirth)
  add('Gender', values.gender)
  add('Email', values.email)
  add('Phone', values.phone)
  add('Nationality', values.nationality)
  add('Country of residence', values.country)
  add('Home address', values.address || '—')
  add('Highest completed education', values.highestEducation)
  add('English proficiency', [values.english, values.englishNote].filter(Boolean).join(' — '))
  add('Emergency contact', [values.emergencyName, values.emergencyPhone].filter(Boolean).join(' · ') || '—')
  add('Message', values.message || '—')
  add('Declaration', 'Confirmed the information is true and accurate')
  if (values.trap) add('_honey', values.trap)

  // Each dropped File goes into its own file input so FormSubmit attaches them all.
  for (const file of files) {
    const fileInput = document.createElement('input')
    fileInput.type = 'file'
    fileInput.name = 'attachment'
    const dt = new DataTransfer()
    dt.items.add(file)
    fileInput.files = dt.files
    form.appendChild(fileInput)
  }

  document.body.appendChild(form)
  form.submit()
}

/* ------------------------------------------------------------------------------------------------
 * Page
 * ---------------------------------------------------------------------------------------------- */

export default function ApplyFormPage() {
  const [params, setParams] = useSearchParams()
  const [submitted, setSubmitted] = useState(() => params.get('submitted') === '1')

  // Returning from FormSubmit's redirect (?submitted=1) means the application was sent.
  useEffect(() => {
    if (params.get('submitted') !== '1') return
    setSubmitted(true)
    const next = new URLSearchParams(params)
    next.delete('submitted')
    setParams(next, { replace: true })
    window.scrollTo({ top: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <Seo
        title="Apply to AIT"
        description="Start your application to the Australian Institute of Technology. Tell us which programme interests you and our admissions team will be in touch."
      />
      <Section
        background="alt"
        contained={false}
        spacing="none"
        className="isolate overflow-hidden pt-[calc(var(--header-h)+0.75rem)] pb-16 sm:pb-24"
      >
        <Aurora intensity="soft" className="-z-10" />
        <GridBackdrop className="-z-10 opacity-60" />
        <div className="container-page">
          {/* Compact header */}
          <Breadcrumbs items={[{ label: 'Apply' }]} className="mb-3" />
          <Eyebrow>Admissions</Eyebrow>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Apply to <span className="text-accent">AIT</span>
          </h1>

          <div className="mt-6">
            {submitted ? (
              <div className="mx-auto max-w-3xl">
                <SuccessPanel onReset={() => setSubmitted(false)} />
              </div>
            ) : (
              <ApplyWizard onSuccess={() => setSubmitted(true)} />
            )}
          </div>
        </div>
      </Section>
    </>
  )
}

/* ------------------------------------------------------------------------------------------------
 * Wizard
 * ---------------------------------------------------------------------------------------------- */

function ApplyWizard({ onSuccess }: { onSuccess: () => void }) {
  const uid = useId()
  const reduceMotion = useReducedMotion()
  const topRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState(0)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [files, setFiles] = useState<File[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    trigger,
    formState: { errors },
  } = useForm<Values, unknown, Output>({ resolver: zodResolver(schema), defaultValues: DEFAULTS, mode: 'onTouched' })

  function scrollToTop() {
    topRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
  }

  async function goNext() {
    const valid = await trigger(STEP_FIELDS[step])
    if (!valid) return
    setDirection(1)
    setStep((s) => Math.min(s + 1, LAST_STEP))
    scrollToTop()
  }

  function goBack() {
    setDirection(-1)
    setStep((s) => Math.max(s - 1, 0))
    scrollToTop()
  }

  /** Jump straight to a step from the rail — only backwards, so people can’t skip required fields. */
  function goToStep(target: number) {
    if (target === step) return
    setDirection(target > step ? 1 : -1)
    setStep(target)
    scrollToTop()
  }

  function addFiles(incoming: FileList | null) {
    if (!incoming || incoming.length === 0) return
    setFileError(null)
    const next = [...files]
    for (const file of Array.from(incoming)) {
      if (next.length >= MAX_FILES) {
        setFileError(`You can attach up to ${MAX_FILES} files.`)
        break
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError(`“${file.name}” is larger than ${formatBytes(MAX_FILE_BYTES)}.`)
        continue
      }
      if (next.some((f) => f.name === file.name && f.size === file.size)) continue
      next.push(file)
    }
    if (next.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES) {
      setFileError(`Attachments add up to more than ${formatBytes(MAX_TOTAL_BYTES)} in total. Please remove a file.`)
      return
    }
    setFiles(next)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index))
    setFileError(null)
  }

  async function onValid(values: Output) {
    if (submitting) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      if (!CONFIGURED) {
        // No email service wired yet — simulate so the flow can be previewed.
        await new Promise((resolve) => setTimeout(resolve, 700))
        onSuccess()
        return
      }
      if (IS_FORMSUBMIT && env.applyEnableUploads) {
        // FormSubmit can't take file uploads over a background request — use a native post that redirects back.
        submitNative(values, files)
        return
      }
      // Everything else (our own backend, Web3Forms, Formspree) posts via fetch; include files where supported.
      const response = await fetch(ENDPOINT, { method: 'POST', body: buildPayload(values, SUPPORTS_UPLOADS ? files : []) })
      if (!response.ok) throw new Error(`Request failed (${response.status})`)
      onSuccess()
    } catch {
      setSubmitError('We couldn’t send your application just now. Please check your connection and try again.')
      setSubmitting(false)
    }
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
  const active = STEPS[step]
  const ActiveIcon = active.icon
  const enter = reduceMotion ? {} : { opacity: 0, x: direction * 28 }
  const exit = reduceMotion ? {} : { opacity: 0, x: direction * -28 }

  return (
    <div ref={topRef} className="mx-auto max-w-3xl scroll-mt-[calc(var(--header-h)+1.5rem)]">
      {/* Horizontal step progress across the top */}
      <TopStepper step={step} onSelect={goToStep} />

      <form
        noValidate
        onSubmit={handleSubmit(onValid)}
        aria-busy={submitting || undefined}
        className="rounded-[1.75rem] border border-line bg-surface p-6 shadow-card sm:p-8 lg:p-10"
      >
          {env.isDev && !CONFIGURED && (
            <Callout tone="warning" title="Email delivery isn’t configured yet (developer note)" className="mb-6">
              Set <code className="font-mono text-[0.85em]">VITE_APPLY_ACCESS_KEY</code> in your <code className="font-mono text-[0.85em]">.env</code> (see
              <code className="font-mono text-[0.85em]"> .env.example</code>). Until then, submissions here are simulated and nothing is sent.
            </Callout>
          )}

          {submitError && (
            <Callout tone="danger" role="alert" title="Your application hasn’t been sent yet" className="mb-6">
              {submitError} Your answers are still here.
            </Callout>
          )}

          {/* Step header */}
          <header className="mb-8 flex items-start gap-4 border-b border-line pb-6">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-accent text-white shadow-[0_8px_20px_-8px] shadow-accent/50">
              <ActiveIcon aria-hidden className="size-6" />
            </span>
            <div className="min-w-0">
              <span className="inline-flex items-center rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-bold uppercase tracking-[0.14em] text-accent">
                Step {step + 1} of {STEPS.length}
              </span>
              <h2 className="mt-2 font-display text-2xl font-semibold leading-tight text-ink">{active.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{active.description}</p>
            </div>
          </header>

          {/* Animated step body */}
          <div className="relative">
            <AnimatePresence mode="wait" initial={false} custom={direction}>
              <motion.div
                key={step}
                initial={enter}
                animate={{ opacity: 1, x: 0 }}
                exit={exit}
                transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
              >
                {step === 0 && <PersonalStep register={register} errors={errors} />}
                {step === 1 && <CourseStep uid={uid} register={register} errors={errors} />}
                {step === 2 && <EducationStep register={register} errors={errors} />}
                {step === 3 && (
                  <DeclarationStep
                    uid={uid}
                    register={register}
                    errors={errors}
                    enableUploads={SUPPORTS_UPLOADS}
                    files={files}
                    fileError={fileError}
                    totalBytes={totalBytes}
                    fileInputRef={fileInputRef}
                    onAddFiles={addFiles}
                    onRemoveFile={removeFile}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Honeypot — always mounted */}
          <div aria-hidden className="absolute -left-[10000px] size-px overflow-hidden">
            <label htmlFor={`${uid}-trap`}>Leave this field empty</label>
            <input id={`${uid}-trap`} type="text" tabIndex={-1} autoComplete="off" {...register('trap')} />
          </div>

          {/* Footer navigation */}
          <div className="mt-8 flex items-center justify-between gap-4 border-t border-line pt-6">
            {step > 0 ? (
              <Button type="button" variant="secondary" onClick={goBack} icon={<ArrowLeft aria-hidden className="size-4" />}>
                Back
              </Button>
            ) : (
              <span className="text-sm text-ink-subtle">
                <span className="text-danger">*</span> Required fields
              </span>
            )}

            {step < LAST_STEP ? (
              <Button type="button" onClick={goNext} arrow>
                Save &amp; continue
              </Button>
            ) : (
              <Button type="submit" size="lg" loading={submitting} icon={submitting ? undefined : <Send aria-hidden className="size-4" />}>
                {submitting ? 'Sending…' : 'Submit application'}
              </Button>
            )}
          </div>
      </form>

      <HelpCard />
    </div>
  )
}

/* ------------------------------------------------------------------------------------------------
 * Stepper + help
 * ---------------------------------------------------------------------------------------------- */

function TopStepper({ step, onSelect }: { step: number; onSelect: (target: number) => void }) {
  return (
    <nav aria-label="Application progress" className="mb-6">
      <ol className="flex">
        {STEPS.map((s, i) => {
          const done = i < step
          const current = i === step
          const isLast = i === STEPS.length - 1
          return (
            <li key={s.id} className="relative flex flex-1 flex-col items-center">
              {/* Connecting line to the next step (behind the markers) */}
              {!isLast && (
                <span aria-hidden className={cn('absolute left-1/2 top-5 h-0.5 w-full rounded-full transition-colors', done ? 'bg-accent' : 'bg-line-strong/40')} />
              )}
              <button
                type="button"
                onClick={() => onSelect(i)}
                disabled={i > step}
                aria-current={current ? 'step' : undefined}
                className={cn('relative z-10 flex flex-col items-center gap-2 px-1', i > step && 'cursor-not-allowed')}
              >
                <span
                  className={cn(
                    'grid size-10 place-items-center rounded-full text-sm font-bold shadow-sm transition-colors',
                    done && 'bg-accent text-on-accent',
                    current && 'bg-gradient-to-br from-primary to-accent text-white ring-4 ring-accent/15',
                    !done && !current && 'border border-line-strong bg-surface text-ink-subtle',
                  )}
                >
                  {done ? <Check aria-hidden strokeWidth={3} className="size-5" /> : i + 1}
                </span>
                <span className="hidden text-center sm:block">
                  <span className={cn('block text-[0.7rem] font-semibold uppercase tracking-[0.1em]', current ? 'text-accent' : 'text-ink-subtle')}>Step {i + 1}</span>
                  <span className={cn('block text-xs leading-tight', current ? 'font-semibold text-ink' : 'text-ink-muted')}>{s.title}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {/* Compact label on small screens where the per-step text is hidden */}
      <p className="mt-3 text-center text-sm font-medium text-ink-muted sm:hidden">
        Step {step + 1} of {STEPS.length} · {STEPS[step].title}
      </p>
    </nav>
  )
}

function HelpCard() {
  const settings = useSettings()
  const { phone, email } = settings.contact
  return (
    <div className="mt-6 flex flex-col gap-4 rounded-[1.5rem] border border-line bg-surface p-5 shadow-card sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <LifeBuoy aria-hidden className="size-4 text-primary-ink" /> Need help with your application?
        </p>
        <p className="mt-1 text-sm text-ink-muted">Our admissions team is happy to help.</p>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {isEmail(email) && (
          <a href={`mailto:${email}`} className="flex items-center gap-2 font-medium text-primary-ink hover:underline">
            <Mail aria-hidden className="size-4 shrink-0" />
            <span className="truncate">{email}</span>
          </a>
        )}
        {isDialable(phone) && (
          <a href={telHref(phone)} className="flex items-center gap-2 font-medium text-primary-ink hover:underline">
            <Phone aria-hidden className="size-4 shrink-0" />
            {phone}
          </a>
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------------------------------
 * Step bodies
 * ---------------------------------------------------------------------------------------------- */

type StepProps = {
  register: ReturnType<typeof useForm<Values, unknown, Output>>['register']
  errors: ReturnType<typeof useForm<Values, unknown, Output>>['formState']['errors']
}

function PersonalStep({ register, errors }: StepProps) {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <Field label="Given name(s)" required error={errors.givenNames?.message}>
        {(c) => <Input {...c} {...register('givenNames')} autoComplete="given-name" />}
      </Field>
      <Field label="Family name" required error={errors.familyName?.message}>
        {(c) => <Input {...c} {...register('familyName')} autoComplete="family-name" />}
      </Field>
      <Field label="Date of birth" required error={errors.dateOfBirth?.message}>
        {(c) => <Input {...c} {...register('dateOfBirth')} type="date" autoComplete="bday" />}
      </Field>
      <Field label="Gender" required error={errors.gender?.message}>
        {(c) => (
          <Select {...c} {...register('gender')}>
            <option value="">Choose…</option>
            <option>Female</option>
            <option>Male</option>
            <option>Prefer not to say</option>
          </Select>
        )}
      </Field>
      <Field label="Email" required error={errors.email?.message}>
        {(c) => <Input {...c} {...register('email')} type="email" inputMode="email" autoComplete="email" spellCheck={false} />}
      </Field>
      <Field label="Phone / WhatsApp" required hint="Include your country code, e.g. +94 …" error={errors.phone?.message}>
        {(c) => <Input {...c} {...register('phone')} type="tel" autoComplete="tel" placeholder="+94" />}
      </Field>
      <Field label="Nationality" required error={errors.nationality?.message}>
        {(c) => <Input {...c} {...register('nationality')} autoComplete="country-name" />}
      </Field>
      <Field label="Country you live in" required error={errors.country?.message}>
        {(c) => <Input {...c} {...register('country')} autoComplete="country-name" />}
      </Field>
      <Field label="Home address" optional className="sm:col-span-2" error={errors.address?.message}>
        {(c) => <Textarea {...c} {...register('address')} rows={2} autoComplete="street-address" className="min-h-20" />}
      </Field>
    </div>
  )
}

function CourseStep({ uid, register, errors }: StepProps & { uid: string }) {
  return (
    <div className="space-y-6">
      <Fieldset legend={<>Courses <span aria-hidden className="text-danger">*</span></>} description="Tick every course you’d like to be considered for. All programmes are delivered at our Colombo campus.">
        <div className="space-y-5">
          {COURSE_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-subtle">{group.label}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {group.courses.map((course) => (
                  <label
                    key={course.code}
                    className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line-strong/60 bg-surface p-3.5 transition-colors hover:border-primary/50 has-[:checked]:border-primary has-[:checked]:bg-primary-soft/40"
                  >
                    <input type="checkbox" value={course.code} className="mt-0.5 size-5 accent-[var(--primary)]" {...register('courses')} />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">{course.name}</span>
                      <span className="block text-xs text-ink-subtle">{course.code}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <FieldError id={`${uid}-courses-error`} message={errors.courses?.message} />
      </Fieldset>

      <Field label="Preferred start" optional hint="Which intake or month would you like to begin?" className="sm:max-w-xs" error={errors.startDate?.message}>
        {(c) => <Input {...c} {...register('startDate')} type="month" />}
      </Field>
    </div>
  )
}

function EducationStep({ register, errors }: StepProps) {
  return (
    <div className="space-y-6">
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Highest completed education" required error={errors.highestEducation?.message}>
          {(c) => (
            <Select {...c} {...register('highestEducation')}>
              <option value="">Choose…</option>
              {EDUCATION_LEVELS.map((level) => (
                <option key={level}>{level}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="English proficiency" required error={errors.english?.message}>
          {(c) => (
            <Select {...c} {...register('english')}>
              <option value="">Choose…</option>
              {ENGLISH_OPTIONS.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="English test score" optional hint="If you have one — e.g. IELTS 6.0." className="sm:col-span-2" error={errors.englishNote?.message}>
          {(c) => <Input {...c} {...register('englishNote')} />}
        </Field>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Emergency contact name" optional error={errors.emergencyName?.message}>
          {(c) => <Input {...c} {...register('emergencyName')} autoComplete="name" />}
        </Field>
        <Field label="Emergency contact phone" optional error={errors.emergencyPhone?.message}>
          {(c) => <Input {...c} {...register('emergencyPhone')} type="tel" />}
        </Field>
      </div>
    </div>
  )
}

function DeclarationStep({
  uid,
  register,
  errors,
  enableUploads,
  files,
  fileError,
  totalBytes,
  fileInputRef,
  onAddFiles,
  onRemoveFile,
}: StepProps & {
  uid: string
  enableUploads: boolean
  files: File[]
  fileError: string | null
  totalBytes: number
  fileInputRef: React.RefObject<HTMLInputElement | null>
  onAddFiles: (files: FileList | null) => void
  onRemoveFile: (index: number) => void
}) {
  return (
    <div className="space-y-8">
      {/* Documents */}
      <div>
        <p className="text-sm font-semibold text-ink">Supporting documents</p>
        {enableUploads ? (
          <>
            <p className="mt-1 mb-3 text-sm text-ink-subtle">Helpful: passport/ID, academic records and any English test result. You can also send these later.</p>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                onAddFiles(e.dataTransfer.files)
              }}
              className="rounded-2xl border-2 border-dashed border-line-strong/60 bg-surface-muted/40 p-6 text-center transition-colors hover:border-primary/50"
            >
              <UploadCloud aria-hidden className="mx-auto size-8 text-ink-subtle" />
              <p className="mt-3 text-sm text-ink-muted">
                Drag files here, or{' '}
                <button type="button" onClick={() => fileInputRef.current?.click()} className="font-semibold text-primary-ink underline underline-offset-4">
                  browse your device
                </button>
                .
              </p>
              <p className="mt-1 text-xs text-ink-subtle">PDF, JPG or PNG · up to {formatBytes(MAX_FILE_BYTES)} each · {MAX_FILES} files max</p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                className="sr-only"
                onChange={(e) => onAddFiles(e.target.files)}
              />
            </div>

            {fileError && <FieldError id={`${uid}-file-error`} message={fileError} />}

            {files.length > 0 && (
              <ul className="mt-4 space-y-2">
                {files.map((file, i) => (
                  <li key={`${file.name}-${file.size}`} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
                    <FileText aria-hidden className="size-5 shrink-0 text-primary-ink" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{file.name}</span>
                    <span className="shrink-0 text-xs text-ink-subtle">{formatBytes(file.size)}</span>
                    <button
                      type="button"
                      onClick={() => onRemoveFile(i)}
                      aria-label={`Remove ${file.name}`}
                      className="grid size-7 shrink-0 place-items-center rounded-full text-ink-subtle transition-colors hover:bg-danger-soft hover:text-danger"
                    >
                      <X aria-hidden className="size-4" />
                    </button>
                  </li>
                ))}
                <li className="flex items-center gap-2 pt-1 text-xs text-ink-subtle">
                  <Paperclip aria-hidden className="size-3.5" />
                  {files.length} file{files.length > 1 ? 's' : ''} · {formatBytes(totalBytes)} total
                </li>
              </ul>
            )}
          </>
        ) : (
          <div className="mt-2 flex items-start gap-3 rounded-2xl border border-line bg-surface-muted/50 p-5">
            <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-primary-ink" />
            <p className="text-sm leading-relaxed text-ink-muted">
              You don’t need to upload documents now. After you submit, our admissions team will email you with instructions to send what they need — usually
              your <span className="font-medium text-ink">passport or ID</span>, <span className="font-medium text-ink">academic records</span> and any{' '}
              <span className="font-medium text-ink">English test result</span>.
            </p>
          </div>
        )}
      </div>

      {/* Anything else */}
      <Field label="Anything else you’d like us to know?" optional error={errors.message?.message}>
        {(c) => <Textarea {...c} {...register('message')} rows={4} />}
      </Field>

      {/* Declaration */}
      <div className="space-y-4 rounded-2xl border border-line bg-surface-muted/50 p-5">
        <div>
          <Checkbox
            {...register('declaration')}
            aria-invalid={errors.declaration ? true : undefined}
            aria-describedby={errors.declaration ? `${uid}-declaration-error` : undefined}
            label={
              <>
                I declare that the information I have provided is true and accurate. <span aria-hidden className="text-danger">*</span>
              </>
            }
          />
          <div className="pl-8">
            <FieldError id={`${uid}-declaration-error`} message={errors.declaration?.message} />
          </div>
        </div>
        <div>
          <Checkbox
            {...register('consent')}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? `${uid}-consent-error` : undefined}
            label={
              <>
                I agree to be contacted about my application and have read the{' '}
                <AppLink href="/about" className="relative z-10 font-semibold text-primary-ink underline underline-offset-4">
                  about AIT
                </AppLink>{' '}
                information. <span aria-hidden className="text-danger">*</span>
              </>
            }
          />
          <div className="pl-8">
            <FieldError id={`${uid}-consent-error`} message={errors.consent?.message} />
          </div>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------------------------------ */

function SuccessPanel({ onReset }: { onReset: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  return (
    <motion.div
      key="success"
      initial={{ opacity: 0, scale: 0.97, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
      className="rounded-[1.75rem] border border-line bg-surface p-8 text-center shadow-card sm:p-12"
    >
      <span className="mx-auto grid size-20 place-items-center rounded-full bg-success-soft text-success">
        <AnimatedCheck className="size-14" />
      </span>
      <h2 ref={headingRef} tabIndex={-1} className="mt-6 font-display text-2xl font-semibold text-ink focus:outline-none sm:text-3xl">
        Application received
      </h2>
      <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed text-ink-muted">
        Thank you for applying to AIT. Our admissions team will review your details and contact you by email about the next steps. Please check your inbox
        (and spam folder) over the coming days.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button variant="secondary" onClick={onReset} icon={<UserRound aria-hidden className="size-4" />}>
          Submit another application
        </Button>
        <ButtonLink href="/about" icon={<GraduationCap aria-hidden className="size-4" />}>
          Discover AIT
        </ButtonLink>
      </div>
    </motion.div>
  )
}
