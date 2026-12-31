import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { financeKeys } from '../data/query-keys'
import type { ReviewsRepo, SavedReview } from '../data/reviews-repo'
import { parseReply, type Review } from './review'

const statusLabel = { good: 'Good', watch: 'Watch', attention: 'Needs attention' } as const
const statusClass = {
  good: 'border-emerald-600 text-emerald-700 dark:text-emerald-400',
  watch: 'border-amber-600 text-amber-700 dark:text-amber-400',
  attention: 'border-destructive text-destructive',
} as const
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const areaClass = 'border-input w-full rounded-md border bg-transparent p-2 text-sm'

/** Copies a prompt with the owner's numbers for a Claude chat, and shows the reply they paste back. */
export function ReviewCard({ repo, prompt }: { repo: ReviewsRepo; prompt: (previous: SavedReview | null) => string }) {
  const queryClient = useQueryClient()
  const latest = useQuery({ queryKey: financeKeys.review, queryFn: () => repo.latest() })
  const [copied, setCopied] = useState(false)
  const [byHand, setByHand] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)

  async function copy(saved: SavedReview | null) {
    const text = prompt(saved)
    setCopied(false)
    try {
      await navigator.clipboard.writeText(text)
      setByHand(null)
      setCopied(true)
    } catch {
      setByHand(text)
    }
  }

  return (
    <Card role="region" aria-labelledby="review-heading">
      <CardHeader><h3 id="review-heading" className="font-semibold">Smart analysis</h3></CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {latest.isError && <p role="alert">Could not load your last analysis.</p>}
        {latest.data && <ReviewText saved={latest.data} />}
        {latest.data === null && (
          <p className="text-muted-foreground">Copy the prompt, paste it in a Claude chat, then paste the reply here. The prompt includes your balances and spending.</p>
        )}
        {latest.data !== undefined && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void copy(latest.data)}>Copy prompt</Button>
            {!pasting && <Button size="sm" variant="outline" onClick={() => setPasting(true)}>Paste reply</Button>}
          </div>
        )}
        {copied && <p role="status" className="text-muted-foreground">Copied. Paste it in a Claude chat, copy the whole reply and come back.</p>}
        {byHand !== null && (
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">Could not copy by itself. Select all of this and copy it.</span>
            <textarea aria-label="Prompt" readOnly rows={6} className={areaClass} value={byHand} onFocus={(e) => e.target.select()} />
          </label>
        )}
        {pasting && (
          <ReplyForm
            onCancel={() => setPasting(false)}
            onSave={async (review) => {
              await repo.save(review)
              await queryClient.invalidateQueries({ queryKey: financeKeys.review })
              setCopied(false)
              setPasting(false)
            }}
          />
        )}
      </CardContent>
    </Card>
  )
}

function ReplyForm({ onSave, onCancel }: { onSave: (review: Review) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  async function submit() {
    const parsed = parseReply(text)
    if (!parsed.ok) return setError('That is not the format the app reads. Copy Claude’s whole reply, or ask it to answer again with only the JSON.')
    setError(null)
    setSaving(true)
    try {
      await onSave(parsed.review)
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <textarea aria-label="Claude’s reply" placeholder="Paste Claude’s reply here" rows={5} className={areaClass} value={text} onChange={(e) => setText(e.target.value)} />
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={saving || !text.trim()}>Show analysis</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

function ReviewText({ saved: { created_at, review: r } }: { saved: SavedReview }) {
  return (
    <div className="flex flex-col gap-2 break-words">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded-full border px-2 py-0.5 font-medium ${statusClass[r.status]}`}>{statusLabel[r.status]}</span>
        <span className="text-muted-foreground">From Claude · {dateFormat.format(new Date(created_at))}</span>
      </div>
      <p className="text-base font-semibold">{r.headline}</p>
      <p>{r.summary}</p>
      <Points title="Going well" items={r.wins} />
      <Points title="Be careful with" items={r.concerns} />
      <div>
        <h4 className="font-medium">What to do</h4>
        <ol className="list-decimal pl-5">
          {r.actions.map((a) => (
            <li key={a.title}>
              <span className="font-medium">{a.title}</span>
              {a.why && <span className="text-muted-foreground block">{a.why}</span>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <h4 className="font-medium">{title}</h4>
      <ul className="list-disc pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </div>
  )
}
