import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { AppointmentsRepo } from '@/features/health/data/appointments-repo'
import type { HabitsRepo } from '@/features/health/data/habits-repo'
import type { DoseStatus, MedicationsRepo } from '@/features/health/data/medications-repo'
import { HabitRow } from '@/features/health/habits/HabitRow'

type Props = {
  medications: MedicationsRepo
  appointments: AppointmentsRepo
  habits: HabitsRepo
  now?: Date
}

// The Health pages' own keys: marking a dose here updates Care, and the other way round.
const keys = {
  medications: ['health', 'care', 'medications'],
  appointments: ['health', 'care', 'appointments'],
  habits: ['health', 'habits', 'today'],
} as const
const WEEK_MS = 7 * 86_400_000

const subheading = 'flex items-baseline justify-between gap-2 text-sm font-semibold'
const more = 'text-muted-foreground text-xs font-normal underline-offset-2 hover:underline'

/** Container: what Health needs from the owner today. Doses and habits can be done right here. */
export function TodayCard({ medications, appointments, habits, now = new Date() }: Props) {
  const queryClient = useQueryClient()
  const doses = useQuery({ queryKey: keys.medications, queryFn: () => medications.load() })
  const appts = useQuery({ queryKey: keys.appointments, queryFn: () => appointments.upcoming() })
  const habitsToday = useQuery({ queryKey: keys.habits, queryFn: () => habits.loadToday() })

  const mark = async (doseId: string, status: DoseStatus) => {
    await medications.mark(doseId, status)
    await queryClient.invalidateQueries({ queryKey: keys.medications })
  }
  const setCount = async (habitId: string, day: string, count: number) => {
    await habits.setCount(habitId, day, count)
    await queryClient.invalidateQueries({ queryKey: ['health', 'habits'] })
  }

  return (
    <Card role="region" aria-labelledby="today-heading">
      <CardHeader>
        <h2 id="today-heading" className="text-lg font-semibold">Today</h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <section className="flex flex-col gap-1.5">
          <div className={subheading}>
            <h3>Medications</h3>
            <Link to="/health/care" className={more}>Care</Link>
          </div>
          {doses.isError && <p role="alert" className="text-sm">Could not load today's doses.</p>}
          {doses.data && <Doses {...doses.data} onMark={mark} />}
        </section>
        <section className="flex flex-col gap-1.5">
          <div className={subheading}>
            <h3>Appointments</h3>
          </div>
          {appts.isError && <p role="alert" className="text-sm">Could not load your appointments.</p>}
          {appts.data && <Appointments {...appts.data} now={now} />}
        </section>
        <section className="flex flex-col gap-1.5">
          <div className={subheading}>
            <h3>Habits</h3>
            <Link to="/health/habits" className={more}>All habits</Link>
          </div>
          {habitsToday.isError && <p role="alert" className="text-sm">Could not load today's habits.</p>}
          {habitsToday.data &&
            (habitsToday.data.length === 0 ? (
              <p className="text-muted-foreground text-sm">No habits yet.</p>
            ) : habitsToday.data.every((h) => h.complete) ? (
              <p className="text-muted-foreground text-sm">All habits done for today.</p>
            ) : (
              <ul aria-label="Habits pending today" className="flex flex-col divide-y">
                {habitsToday.data
                  .filter((h) => !h.complete)
                  .map((h) => (
                    <HabitRow key={h.habit_id} habit={h} onCount={(count) => setCount(h.habit_id, h.today, count)} />
                  ))}
              </ul>
            ))}
        </section>
      </CardContent>
    </Card>
  )
}

type DosesProps = Awaited<ReturnType<MedicationsRepo['load']>> & { onMark: (id: string, status: DoseStatus) => Promise<void> }

function Doses({ timezone, doses, onMark }: DosesProps) {
  if (doses.length === 0) return <p className="text-muted-foreground text-sm">No doses due today.</p>
  // The profile's zone: the zone the doses were scheduled in.
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone })
  const pending = doses.filter((d) => d.status === 'pending').sort((a, b) => a.due_at.localeCompare(b.due_at))
  const done = doses.length - pending.length
  return (
    <>
      <p className="text-muted-foreground text-sm tabular-nums">{done} of {doses.length} {doses.length === 1 ? 'dose' : 'doses'} done</p>
      {pending.length === 0 ? (
        <p className="text-muted-foreground text-sm">All doses done for today.</p>
      ) : (
        <ul aria-label="Doses due today" className="flex flex-col divide-y">
          {pending.map((d) => {
            const at = clock.format(new Date(d.due_at))
            return (
              <li key={d.id} aria-label={`${d.name} at ${at}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="font-medium tabular-nums">{at}</span>
                <span>{d.name}</span>
                <span className="text-muted-foreground">{d.dose}</span>
                <span className="ml-auto flex items-center gap-1">
                  <Button size="sm" onClick={() => void onMark(d.id, 'taken')}>Taken</Button>
                  <Button size="sm" variant="ghost" onClick={() => void onMark(d.id, 'skipped')}>Skip</Button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

type AppointmentsProps = Awaited<ReturnType<AppointmentsRepo['upcoming']>> & { now: Date }

function Appointments({ timezone, appointments, now }: AppointmentsProps) {
  const until = now.getTime() + WEEK_MS
  const soon = appointments
    .filter((a) => new Date(a.starts_at).getTime() <= until)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  if (soon.length === 0) return <p className="text-muted-foreground text-sm">No appointments in the next 7 days.</p>
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: timezone })
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone })
  return (
    <ul aria-label="Appointments this week" className="flex flex-col divide-y">
      {soon.map((a) => (
        <li key={a.id} className="py-1.5 text-sm">
          {day.format(new Date(a.starts_at))} · {clock.format(new Date(a.starts_at))} · {a.provider}
        </li>
      ))}
    </ul>
  )
}
