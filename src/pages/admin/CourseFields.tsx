import { Bold, Heading3, Italic, List, PanelsTopLeft } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { useFormContext, useFormState, useWatch, type FieldPath, type RegisterOptions } from 'react-hook-form'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select, Textarea } from '@/components/ui/form'
import type { CourseForm } from './courseForm'

interface CourseFieldProps {
  name: FieldPath<CourseForm>
  label: string
  hint?: string
  required?: boolean
  type?: 'text' | 'number' | 'date'
  rows?: number
  className?: string
  rules?: Omit<RegisterOptions<CourseForm>, 'valueAsNumber' | 'valueAsDate'>
  children?: ReactNode
}

/** Keep labelled inputs and validation messages consistent across dynamic modules and offerings. */
export function CourseField({ name, label, hint, type = 'text', rows, className, rules, required, children }: CourseFieldProps) {
  const { register, getFieldState } = useFormContext<CourseForm>()
  const state = useFormState<CourseForm>({ name })
  const { error } = getFieldState(name, state)
  const bind = register(name, {
    ...(required && { required: `Enter a value for ${label.toLowerCase()}.`, pattern: { value: /\S/, message: 'This field cannot be blank.' } }),
    ...(type === 'number' && { setValueAs: Number }),
    ...rules,
  })
  return (
    <Field label={label} hint={hint} required={required} error={error?.message} className={className}>
      {(control) => children ? (
        <Select {...control} {...bind}>{children}</Select>
      ) : rows ? (
        <Textarea {...control} {...bind} rows={rows} className="min-h-20" />
      ) : (
        <Input {...control} {...bind} type={type} />
      )}
    </Field>
  )
}

export function OverviewEditor() {
  const { register, setValue, control, formState: { errors } } = useFormContext<CourseForm>()
  const [text, summary, outcomeText] = useWatch({ control, name: ['overview', 'summary', 'outcomes'] })
  const ref = useRef<HTMLTextAreaElement>(null)
  const bind = register('overview', {
    validate: (value) => {
      if (/^ {0,3}#\s/m.test(value)) return 'Use smaller headings. The course title is the main heading.'
    },
  })

  function insert(before: string, after = '', template = false) {
    const input = ref.current
    if (!input) return
    const { selectionStart: start, selectionEnd: end, value } = input
    const selected = template ? '' : value.slice(start, end)
    const offset = template ? value.length : start
    const formatted = value.slice(0, offset) + before + selected + after + value.slice(template ? offset : end)
    setValue('overview', formatted, { shouldDirty: true, shouldValidate: true })
    input.focus()
    input.setSelectionRange(offset + before.length, offset + before.length + selected.length)
  }

  function template() {
    const outcomes = outcomeText.split('\n').filter((line) => line.trim()).map((line) => `- ${line}`).join('\n')
    const sections = [summary.trim() && `### Course focus\n\n${summary.trim()}`, outcomes && `### What you will learn\n\n${outcomes}`]
    insert((text ? '\n\n' : '') + sections.filter(Boolean).join('\n\n'), '', true)
  }

  const tools = [
    { label: 'Bold', Icon: Bold, action: () => insert('**', '**') },
    { label: 'Italic', Icon: Italic, action: () => insert('*', '*') },
    { label: 'Subheading', Icon: Heading3, action: () => insert('\n\n### ', '\n\n') },
    { label: 'List item', Icon: List, action: () => insert('\n- ') },
  ]

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1">
        {tools.map(({ label, Icon, action }) => (
          <Button key={label} size="icon" variant="secondary" title={label} aria-label={label} onClick={action}>
            <Icon aria-hidden className="size-4" />
          </Button>
        ))}
        <Button
          variant="secondary"
          onClick={template}
          icon={<PanelsTopLeft aria-hidden className="size-4" />}
          disabled={!summary.trim() && !outcomeText.trim()}
        >
          Insert summary and outcomes
        </Button>
      </div>
      <div className="space-y-3">
        <Field label="Course overview" error={errors.overview?.message} hint="Use Markdown or select text and use the formatting buttons.">
          {(control) => (
            <Textarea
              {...control}
              {...bind}
              rows={12}
              ref={(element) => { bind.ref(element); ref.current = element }}
            />
          )}
        </Field>
      </div>
    </div>
  )
}
