import { Plus, Trash2 } from 'lucide-react'
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form'
import { useSettings } from '@/api/queries'
import type { Audience, Campus } from '@/api/types'
import { AUDIENCE_LABELS, FEE_BASIS_LABELS, INTAKE_STATUS, MODE_LABELS, NO_FEE_MESSAGE } from '@/components/shared/labels'
import { Button } from '@/components/ui/Button'
import { uuid } from '@/lib/ids'
import type { CourseForm } from './courseForm'
import { CourseField } from './CourseFields'

const currencyRules = { pattern: { value: /^[A-Z]{3}$/, message: 'Enter a three-letter currency code in capitals.' } }
const amountRules = {
  validate: (value: unknown) => (typeof value === 'string' && /^\d{1,12}(\.\d{1,2})?$/.test(value) && Number(value) > 0)
    || 'Enter a positive amount with up to two decimal places.',
}

function FeeEditor({ index }: { index: number }) {
  const { control, setValue, getValues } = useFormContext<CourseForm>()
  const { currency } = useSettings()
  const path = `offerings.${index}.fee` as const
  const fee = useWatch({ control, name: path })
  if (!fee) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">{NO_FEE_MESSAGE}</p>
        <Button
          variant="secondary"
          onClick={() => setValue(path, {
            id: uuid(),
            version: 1,
            audience: getValues(`offerings.${index}.audience`),
            tuition: { amount: '', currency, basis: 'whole-course' },
            additional: [],
            validFrom: '',
          }, { shouldDirty: true })}
        >
          Add approved fee
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">Approved tuition</h4>
        <Button variant="ghost" className="text-danger" onClick={() => setValue(path, null, { shouldDirty: true })}>
          Remove fee
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <CourseField name={`${path}.tuition.amount`} required label="Amount" rules={amountRules} />
        <CourseField name={`${path}.tuition.currency`} required label="Currency" rules={currencyRules} />
        <CourseField name={`${path}.tuition.basis`} label="Basis" required>
          {Object.entries(FEE_BASIS_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </CourseField>
        <CourseField name={`${path}.validFrom`} label="Valid from" required type="date" />
        <CourseField name={`${path}.validTo`} label="Valid until" type="date"
          rules={{ validate: (value) => !value || String(value) >= getValues(`${path}.validFrom`) || 'Choose a date on or after the start of the fee schedule.' }} />
        <CourseField name={`${path}.paymentNotes`} label="Payment notes" />
      </div>
      <AdditionalCosts index={index} />
    </div>
  )
}

function AdditionalCosts({ index }: { index: number }) {
  const { control, getValues } = useFormContext<CourseForm>()
  const path = `offerings.${index}.fee.additional` as const
  const { fields, append, remove } = useFieldArray({ control, name: path })
  return (
    <div className="space-y-3">
      {fields.map((item, i) => (
        <div className="grid gap-3 sm:grid-cols-3" key={item.id}>
          <CourseField name={`${path}.${i}.label`} label="Additional cost" required />
          <CourseField name={`${path}.${i}.amount`} label="Amount" required rules={amountRules} />
          <CourseField name={`${path}.${i}.currency`} label="Currency" required rules={currencyRules} />
          <CourseField name={`${path}.${i}.basis`} label="Basis" required>
            {Object.entries(FEE_BASIS_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </CourseField>
          <CourseField name={`${path}.${i}.note`} label="Cost notes" />
          <Button variant="ghost" className="self-end text-danger" onClick={() => remove(i)}>Remove cost</Button>
        </div>
      ))}
      <Button variant="secondary" onClick={() => append({
        label: '', amount: '', currency: getValues(`offerings.${index}.fee.tuition.currency`), basis: 'whole-course',
      })}>Add cost</Button>
    </div>
  )
}

function IntakeEditor({ index }: { index: number }) {
  const path = `offerings.${index}.intakes` as const
  const { control, getValues } = useFormContext<CourseForm>()
  const { fields, append, remove } = useFieldArray({ control, name: path, keyName: '_key' })
  return (
    <div className="space-y-4">
      <h4 className="font-semibold">Intakes</h4>
      <p className="text-sm text-ink-muted">Dates use the campus time zone. Only open or limited intakes can accept applications.</p>
      {fields.map((intake, i) => (
        <div key={intake._key} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <CourseField name={`${path}.${i}.startDate`} label="Start date" required type="date" />
          <CourseField name={`${path}.${i}.applicationDeadline`} label="Apply by" required type="date"
            rules={{ validate: (value) => String(value) <= getValues(`${path}.${i}.startDate`) || 'Use a deadline on or before the start date.' }} />
          <CourseField name={`${path}.${i}.status`} label="Availability" required>
            {Object.entries(INTAKE_STATUS).map(([key, { label }]) => <option value={key} key={key}>{label}</option>)}
          </CourseField>
          <Button variant="ghost" size="icon" className="text-danger sm:mt-8" aria-label={`Remove intake ${i + 1}`} onClick={() => remove(i)}>
            <Trash2 aria-hidden className="size-4" />
          </Button>
        </div>
      ))}
      <Button variant="secondary" icon={<Plus aria-hidden className="size-4" />} onClick={() => append({
        id: uuid(), offeringId: getValues(`offerings.${index}.id`), startDate: '', applicationDeadline: '', status: 'closed',
        timezone: getValues(`offerings.${index}.campus.timezone`),
      })}>
        Add intake
      </Button>
    </div>
  )
}

export function OfferingEditor({ campuses }: { campuses: Campus[] }) {
  const { control, getValues, formState: { errors }, clearErrors } = useFormContext<CourseForm>()
  const { fields, append, remove } = useFieldArray({ control, name: 'offerings', keyName: '_key' })
  const { features } = useSettings()
  const audiences = (Object.keys(AUDIENCE_LABELS) as Audience[]).filter((audience) => features[audience])

  function add() {
    clearErrors('offerings')
    append({
      id: uuid(),
      campus: { slug: '', name: '', timezone: '' },
      audience: audiences[0],
      deliveryMode: 'on-campus',
      intakes: [],
      fee: null,
    })
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-muted">Add one offering per campus, audience and delivery mode. Enter fees and dates only once they are approved.</p>
      {fields.map((field, index) => (
        <fieldset key={field._key} className="min-w-0 space-y-5 rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <legend className="px-2 font-semibold text-primary-ink">Offering {index + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <CourseField name={`offerings.${index}.campus.slug`} label="Campus" required rules={{
              validate: (slug) => {
                const selected = getValues(`offerings.${index}`)
                const duplicate = getValues('offerings').some((o, i) => i < index && o.campus.slug === slug && o.audience === selected.audience && o.deliveryMode === selected.deliveryMode)
                return !duplicate || 'This offering already exists.'
              },
            }}>
              <option value="">Select a campus</option>
              {campuses.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
            </CourseField>
            <CourseField name={`offerings.${index}.audience`} label="Audience" required>
              {!audiences.includes(field.audience) && <option value={field.audience}>{AUDIENCE_LABELS[field.audience]} (disabled)</option>}
              {audiences.map((key) => <option key={key} value={key}>{AUDIENCE_LABELS[key]}</option>)}
            </CourseField>
            <CourseField name={`offerings.${index}.deliveryMode`} label="Delivery" required>
              {Object.entries(MODE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </CourseField>
          </div>
          <div className="border-t border-line pt-4"><IntakeEditor index={index} /></div>
          <div className="border-t border-line pt-4"><FeeEditor index={index} /></div>
          <Button variant="ghost" className="text-danger" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => remove(index)}>
            Remove offering {index + 1}
          </Button>
        </fieldset>
      ))}
      {errors.offerings?.root && <p role="alert" className="text-sm text-danger">{errors.offerings.root.message}</p>}
      <Button variant="secondary" icon={<Plus aria-hidden className="size-4" />} disabled={!audiences.length || !campuses.length} onClick={add}>
        Add offering
      </Button>
    </div>
  )
}
