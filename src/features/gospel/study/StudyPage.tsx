import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { DayCalendar } from '@/components/DayCalendar'
import { MonthHeading } from '@/components/MonthHeading'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { monthLabel } from '@/lib/month'
import type { StudyRepo } from '../data/study-repo'
import { StudyForm } from './StudyForm'
import { StudyList } from './StudyList'

type Props = { repo: StudyRepo; today?: string; deviceTimezone?: string }
const studyKey = (month: string) => ['gospel', 'study', month] as const
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** Container: month state, loading and writes. Calendar, form and list are presentational. */
export function StudyPage({
  repo,
  today = new Date().toLocaleDateString('en-CA'),
  deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone,
}: Props) {
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(today.slice(0, 7))
  const study = useQuery({ queryKey: studyKey(month), queryFn: () => repo.loadMonth(month, deviceTimezone) })
  // Any change can move the streak, which every month shows.
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['gospel', 'study'] })
  const heading = <MonthHeading title="Study" month={month} onChange={setMonth} />

  if (study.isError) return <>{heading}<p role="alert">Could not load your study log.</p></>
  if (!study.data) return <>{heading}<p aria-busy="true">Loading study log…</p></>

  const { entries, streak } = study.data
  return (
    <div className="flex flex-col gap-4">
      {heading}
      <dl className="grid grid-cols-2 gap-3">
        {[['Current streak', streak.current_streak], ['Longest streak', streak.longest_streak]].map(([label, n]) => (
          <Card key={label} className="py-3">
            <CardContent>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="text-2xl font-semibold">{days(Number(n))}</dd>
            </CardContent>
          </Card>
        ))}
      </dl>
      <Card>
        <CardContent>
          <DayCalendar caption="Study days" month={month} marked={new Set(entries.map((e) => e.studied_on))} today={streak.today} states={['studied', 'no study']} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Log study</CardTitle></CardHeader>
        <CardContent>
          <StudyForm
            today={today}
            onAdd={async (entry) => {
              await repo.add(entry)
              await refresh()
            }}
          />
        </CardContent>
      </Card>
      <StudyList
        entries={entries}
        emptyText={`No study logged in ${monthLabel(month)}.`}
        onDelete={async (id) => {
          await repo.remove(id)
          await refresh()
        }}
      />
    </div>
  )
}
