import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { HabitKind, NewHabit } from '../data/habits-repo'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

export function NewHabitForm({ onAdd }: { onAdd: (habit: NewHabit) => Promise<void> }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<HabitKind>('check')
  const [goal, setGoal] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Give the habit a name.')
    const n = kind === 'check' ? 1 : Number(goal)
    if (!(Number.isInteger(n) && n >= 1 && n <= 1000)) return setError('The goal must be a whole number from 1 to 1000.')
    try {
      await onAdd({ name: name.trim(), kind, goal: n })
      setName('')
      setGoal('')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="New habit" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Habit name" placeholder="e.g. Stretch" maxLength={60} className="h-8 min-w-0 flex-1"
          value={name} onChange={(e) => setName(e.target.value)} />
        <select aria-label="Type" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as HabitKind)}>
          <option value="check">Yes / no</option>
          <option value="count">Count</option>
        </select>
        {kind === 'count' && (
          <Input aria-label="Daily goal" inputMode="numeric" placeholder="Goal" className="h-8 w-20"
            value={goal} onChange={(e) => setGoal(e.target.value)} />
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Add habit</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
