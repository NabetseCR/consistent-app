import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const schema = z.object({ name: z.string().trim().min(1, 'Enter a name.').max(80, 'Use 80 characters or fewer.') })

type Props = {
  label: string
  submitLabel: string
  defaultValue?: string
  onSubmit: (name: string) => Promise<void>
  onCancel?: () => void
}

/** One-field form for adding or renaming. Shows validation and save errors. */
export function NameForm({ label, submitLabel, defaultValue = '', onSubmit, onCancel }: Props) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: defaultValue } })
  const { errors, isSubmitting } = form.formState
  const error = errors.name?.message ?? errors.root?.message

  const submit = form.handleSubmit(async ({ name }) => {
    try {
      await onSubmit(name)
      form.reset({ name: defaultValue })
    } catch (e) {
      form.setError('root', { message: (e as Error).message })
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2" noValidate>
      <Input aria-label={label} placeholder={label} className="h-8 max-w-56" {...form.register('name')} />
      <Button type="submit" size="sm" disabled={isSubmitting}>
        {submitLabel}
      </Button>
      {onCancel && (
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive w-full text-sm">
          {error}
        </p>
      )}
    </form>
  )
}
