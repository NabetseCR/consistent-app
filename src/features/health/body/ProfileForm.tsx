import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Activity, BodyProfile, Sex } from '../data/body-repo'
import { activityLabels, parseDecimal } from '../domain/body'

const selectClass = 'border-input text-foreground h-8 min-w-0 rounded-md border bg-transparent px-2 text-sm'
const labelClass = 'text-muted-foreground flex min-w-0 flex-col gap-1 text-xs'

type Props = { profile: BodyProfile | null; today: string; onSave: (p: BodyProfile) => Promise<void>; onCancel?: (() => void) | undefined }

export function ProfileForm({ profile, today, onSave, onCancel }: Props) {
  const [sex, setSex] = useState<Sex | ''>(profile?.sex ?? '')
  const [birth, setBirth] = useState(profile?.birth_on ?? '')
  const [height, setHeight] = useState(profile ? String(profile.height_cm) : '')
  const [activity, setActivity] = useState<Activity | ''>(profile?.activity ?? '')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const cm = parseDecimal(height)
    if (!sex) return setError('Choose your sex. The calorie formula needs it.')
    if (!birth || birth < '1900-01-01' || birth > today) return setError('Enter your birth date.')
    if (cm === null || cm < 100 || cm > 250) return setError('Height must be between 100 and 250 cm.')
    if (!activity) return setError('Choose how active you are.')
    try {
      await onSave({ sex, birth_on: birth, height_cm: cm, activity })
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="Body profile" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <label className={labelClass}>
          Sex
          <select className={selectClass} value={sex} onChange={(e) => setSex(e.target.value as Sex | '')}>
            <option value="">Choose</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
        </label>
        <label className={labelClass}>
          Height (cm)
          <Input inputMode="decimal" maxLength={5} className="h-8" value={height} onChange={(e) => setHeight(e.target.value)} />
        </label>
        <label className={`${labelClass} col-span-2`}>
          Birth date
          <Input type="date" min="1900-01-01" max={today} className="h-8 min-w-0" value={birth} onChange={(e) => setBirth(e.target.value)} />
        </label>
        <label className={`${labelClass} col-span-2`}>
          Activity
          <select className={selectClass} value={activity} onChange={(e) => setActivity(e.target.value as Activity | '')}>
            <option value="">Choose</option>
            {Object.entries(activityLabels).map(([value, { long }]) => <option key={value} value={value}>{long}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm">Save profile</Button>
        {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </form>
  )
}
