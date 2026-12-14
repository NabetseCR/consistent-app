import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ChapterRange } from '../data/plans-repo'
import { ChapterRangeFields, rangeError } from './ChapterRangeFields'

const start: ChapterRange = { book_code: 'GEN', from: 1, to: 1 }

export function NewPlanForm({ onCreate }: { onCreate: (name: string, range: ChapterRange) => Promise<void> }) {
  const [name, setName] = useState('')
  const [range, setRange] = useState(start)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Give the plan a name.')
    const bad = rangeError(range)
    if (bad) return setError(bad)
    try {
      await onCreate(name.trim(), range)
      setName('')
      setRange(start)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="New plan" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2">
      <Input aria-label="Plan name" placeholder="e.g. Gospel of Mark" maxLength={80} className="h-8"
        value={name} onChange={(e) => setName(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <ChapterRangeFields value={range} onChange={setRange} />
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Create plan</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
