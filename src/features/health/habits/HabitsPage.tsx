import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { DayCalendar } from '@/components/DayCalendar'
import { MonthHeading } from '@/components/MonthHeading'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { HabitsRepo, HabitToday } from '../data/habits-repo'
import { starterHabits } from '../domain/starter-habits'
import { HabitRow } from './HabitRow'
import { NewHabitForm } from './NewHabitForm'

const selectClass = 'border-input h-8 rounded-md border bg-transparent px-2 text-sm'

/** Container: today's check-ins, the month calendar of one habit, and writes. */
export function HabitsPage({ repo }: { repo: HabitsRepo }) {
  const queryClient = useQueryClient()
  const habits = useQuery({ queryKey: ['health', 'habits', 'today'], queryFn: () => repo.loadToday() })
  const today = habits.data?.[0]?.today ?? new Date().toLocaleDateString('en-CA')
  const [month, setMonth] = useState(today.slice(0, 7))
  const [picked, setPicked] = useState<string | null>(null)
  const after = (write: Promise<void>) => write.then(() => queryClient.invalidateQueries({ queryKey: ['health', 'habits'] }))
  const heading = <MonthHeading title="Habits" month={month} onChange={setMonth} />

  if (habits.isError) return <>{heading}<p role="alert">Could not load your habits.</p></>
  if (!habits.data) return <>{heading}<p aria-busy="true">Loading habits…</p></>

  const list = habits.data
  const shown = list.find((h) => h.habit_id === picked) ?? list[0]
  async function addStarters() {
    const have = new Set(list.map((h) => h.name))
    for (const h of starterHabits) if (!have.has(h.name)) await repo.add(h)
    await queryClient.invalidateQueries({ queryKey: ['health', 'habits'] })
  }

  return (
    <div className="flex flex-col gap-4">
      {heading}
      <Card>
        <CardHeader><CardTitle>Today</CardTitle></CardHeader>
        <CardContent>
          {list.length === 0 ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <p className="text-muted-foreground">No habits yet.</p>
              <Button size="sm" variant="outline" onClick={() => void addStarters()}>Add starter habits</Button>
            </div>
          ) : (
            <ul aria-label="Today's habits" className="flex flex-col divide-y">
              {list.map((h) => (
                <HabitRow key={h.habit_id} habit={h}
                  onCount={(count) => after(repo.setCount(h.habit_id, h.today, count))}
                  onArchive={() => after(repo.archive(h.habit_id))} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {shown && (
        <Card>
          <CardContent className="flex flex-col gap-3">
            <label className="flex items-center gap-2 text-sm">
              Calendar for
              <select className={selectClass} value={shown.habit_id} onChange={(e) => setPicked(e.target.value)}>
                {list.map((h) => <option key={h.habit_id} value={h.habit_id}>{h.name}</option>)}
              </select>
            </label>
            <HabitCalendar repo={repo} habit={shown} month={month} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle>New habit</CardTitle></CardHeader>
        <CardContent><NewHabitForm onAdd={(h) => after(repo.add(h))} /></CardContent>
      </Card>
    </div>
  )
}

function HabitCalendar({ repo, habit, month }: { repo: HabitsRepo; habit: HabitToday; month: string }) {
  const days = useQuery({
    queryKey: ['health', 'habits', 'days', habit.habit_id, month],
    queryFn: () => repo.completeDays(habit.habit_id, month),
  })
  const pct = new Intl.NumberFormat(navigator.language, { maximumFractionDigits: 0 }).format(habit.rate as Intl.StringNumericLiteral)
  return (
    <>
      <DayCalendar caption={`${habit.name} completed`} month={month} marked={new Set(days.data ?? [])} today={habit.today}
        states={['complete', 'not complete']} />
      <p className="text-muted-foreground text-sm">
        Complete on {habit.days_complete} of the last {habit.days_tracked} {habit.days_tracked === 1 ? 'day' : 'days'} ({pct}%)
      </p>
    </>
  )
}
