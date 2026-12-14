import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { NewJournalEntry } from '../data/journal-repo'
import { parseTags } from '../domain/tags'

export function JournalForm({ today, onAdd }: { today: string; onAdd: (entry: NewJournalEntry) => Promise<void> }) {
  const [body, setBody] = useState('')
  const [tags, setTags] = useState('')
  const [date, setDate] = useState(today)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!body.trim()) return setError('Write something first.')
    try {
      await onAdd({ written_on: date || today, body: body.trim(), tags: parseTags(tags) })
      setBody('')
      setTags('')
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form aria-label="New journal entry" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-2">
      <textarea aria-label="Entry" placeholder="What did you learn or feel?" maxLength={20000} rows={4}
        className="border-input rounded-md border bg-transparent px-2 py-1 text-sm" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Tags (comma separated)" placeholder="Tags: faith, prayer" className="h-8 w-full sm:w-auto sm:min-w-0 sm:flex-1"
          value={tags} onChange={(e) => setTags(e.target.value)} />
        <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
          Date
          <Input aria-label="Date" type="date" className="h-8 w-40" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm">Save entry</Button>
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </div>
    </form>
  )
}
