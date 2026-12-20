import { z } from 'zod'

export const COURSE_GROUPS: { label: string; courses: { code: string; name: string }[] }[] = [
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

export const COURSE_NAMES = new Map(COURSE_GROUPS.flatMap((g) => g.courses).map((c) => [c.code, `${c.code} — ${c.name}`]))

export const EDUCATION_LEVELS = [
  'Year 11 or below',
  'Year 12 / GCE A-Levels',
  'Certificate / Vocational qualification',
  'Diploma',
  'Bachelor’s degree or higher',
]

export const ENGLISH_OPTIONS = [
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

export const schema = z.strictObject({
  courses: z.array(z.string().refine(code => COURSE_NAMES.has(code))).max(COURSE_NAMES.size).min(1, 'Select at least one course you’d like to apply for.'),
  startDate: z.string().trim().max(40),
  givenNames: z.string().trim().min(1, 'Enter your given name(s).').max(120, 'Keep this under 120 characters.'),
  familyName: z.string().trim().min(1, 'Enter your family name.').max(120, 'Keep this under 120 characters.'),
  dateOfBirth: z.iso.date(),
  gender: z.string().trim().max(80).min(1, 'Please choose an option.'),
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
  trap: z.string().max(0),
})
