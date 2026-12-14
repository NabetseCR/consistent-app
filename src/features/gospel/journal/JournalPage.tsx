import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { JournalFilter, JournalRepo } from '../data/journal-repo'
import { JournalForm } from './JournalForm'
import { JournalList } from './JournalList'

type Props = { repo: JournalRepo; today?: string }
const matches = (n: number) => (n === 0 ? 'No entries match.' : n === 1 ? '1 entry matches.' : `${n} entries match.`)

/** Container: the active search (word and/or tag), loading and writes. */
export function JournalPage({ repo, today = new Date().toLocaleDateString('en-CA') }: Props) {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<JournalFilter>({ text: '', tag: null })
  const [draft, setDraft] = useState('')
  const entries = useQuery({ queryKey: ['gospel', 'journal', 'entries', filter], queryFn: () => repo.search(filter) })
  const tags = useQuery({ queryKey: ['gospel', 'journal', 'tags'], queryFn: () => repo.tags() })
  const after = (write: Promise<void>) => write.then(() => queryClient.invalidateQueries({ queryKey: ['gospel', 'journal'] }))
  const filtering = filter.text !== '' || filter.tag !== null

  function search(e: FormEvent) {
    e.preventDefault()
    setFilter((f) => ({ ...f, text: draft.trim() }))
  }
  const toggleTag = (tag: string) => setFilter((f) => ({ ...f, tag: f.tag === tag ? null : tag }))
  function clear() {
    setDraft('')
    setFilter({ text: '', tag: null })
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">Journal</h2>
      <Card>
        <CardHeader><CardTitle>New entry</CardTitle></CardHeader>
        <CardContent><JournalForm today={today} onAdd={(entry) => after(repo.add(entry))} /></CardContent>
      </Card>
      <form role="search" onSubmit={search} className="flex gap-2">
        <Input aria-label="Search journal" type="search" placeholder="Search words" className="h-8"
          value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" size="sm" variant="outline">Search</Button>
      </form>
      {tags.data && tags.data.length > 0 && (
        <div role="group" aria-label="Filter by tag" className="flex flex-wrap gap-1.5">
          {tags.data.map((t) => (
            <button key={t} type="button" aria-pressed={filter.tag === t} onClick={() => toggleTag(t)}
              className={cn('rounded-full border px-2.5 py-0.5 text-xs', filter.tag === t && 'bg-foreground text-background')}>
              #{t}
            </button>
          ))}
        </div>
      )}
      {filtering && entries.data && (
        <div className="flex items-center gap-2 text-sm">
          <p aria-live="polite">{matches(entries.data.length)}</p>
          <Button size="sm" variant="ghost" onClick={clear}>Clear search</Button>
        </div>
      )}
      {entries.isError ? (
        <p role="alert">Could not load your journal.</p>
      ) : !entries.data ? (
        <p aria-busy="true">Loading journal…</p>
      ) : entries.data.length === 0 ? (
        !filtering && <p className="text-muted-foreground text-sm">No journal entries yet.</p>
      ) : (
        <JournalList entries={entries.data} onTag={toggleTag} onDelete={(id) => after(repo.remove(id))} />
      )}
    </div>
  )
}
