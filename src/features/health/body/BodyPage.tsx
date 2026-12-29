import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { addDays } from '@/lib/month'
import type { BodyRepo, BodyStatus } from '../data/body-repo'
import { activityLabels, averageChange, bmiLabels, formatDay } from '../domain/body'
import { MeasurementList } from './MeasurementList'
import { ProfileForm } from './ProfileForm'
import { WeightChart } from './WeightChart'
import { WeightForm } from './WeightForm'

const DAYS = 90

/** Container: latest weight, its trend over 90 days, and the profile BMI is computed from. */
export function BodyPage({ repo, today = new Date().toLocaleDateString('en-CA') }: { repo: BodyRepo; today?: string }) {
  const queryClient = useQueryClient()
  const from = addDays(today, 1 - DAYS)
  const data = useQuery({ queryKey: ['health', 'body', from], queryFn: () => repo.load(from) })
  const [editing, setEditing] = useState(false)
  const after = (write: Promise<void>) => write.then(() => queryClient.invalidateQueries({ queryKey: ['health', 'body'] }))
  const heading = <h2 className="text-xl font-semibold">Body</h2>

  if (data.isError) return <>{heading}<p role="alert">Could not load your body metrics.</p></>
  if (!data.data) return <>{heading}<p aria-busy="true">Loading body metrics…</p></>

  const { status, measurements } = data.data
  const { profile } = status
  const change = averageChange(measurements)
  return (
    <div className="flex flex-col gap-4">
      {heading}
      <Card>
        <CardContent className="flex flex-col gap-3 text-sm"><Summary status={status} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Log weight</CardTitle></CardHeader>
        <CardContent><WeightForm today={today} onLog={(m) => after(repo.log(m))} /></CardContent>
      </Card>
      {measurements.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Last {DAYS} days</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {change
              ? <p>Your average is {change.text === 'no change' ? 'the same as on' : `${change.text} since`} {formatDay(change.since)}.</p>
              : <p className="text-muted-foreground">Log your weight on another day to see the line.</p>}
            <WeightChart points={measurements} />
            <MeasurementList points={measurements} onRemove={(id) => after(repo.remove(id))} />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle>Your profile</CardTitle></CardHeader>
        <CardContent>
          {profile && !editing ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p>{[profile.sex === 'male' ? 'Male' : 'Female', `${status.age} years`, `${profile.height_cm} cm`, activityLabels[profile.activity].short].join(' · ')}</p>
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit profile</Button>
            </div>
          ) : (
            <ProfileForm profile={profile} today={today} onCancel={profile ? () => setEditing(false) : undefined}
              onSave={(p) => after(repo.saveProfile(p)).then(() => setEditing(false))} />
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function Summary({ status: s }: { status: BodyStatus }) {
  if (s.weight_kg === null || s.measured_on === null) return <p className="text-muted-foreground">No weight logged yet.</p>
  return (
    <>
      <dl className="grid grid-cols-2 gap-3">
        <Stat label="Weight">{s.weight_kg} kg</Stat>
        <Stat label="7-day average">{s.week_avg} kg</Stat>
        {s.bmi !== null && <Stat label="BMI">{s.bmi}{s.bmi_category && ` · ${bmiLabels[s.bmi_category]}`}</Stat>}
        <Stat label="Last logged">{formatDay(s.measured_on)}</Stat>
      </dl>
      <p className="text-muted-foreground text-xs">
        {s.bmi === null
          ? 'Fill in your profile below to see your BMI.'
          : "BMI uses the WHO adult ranges. It only compares weight and height, so it can't tell muscle from fat."}
      </p>
    </>
  )
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-medium tabular-nums">{children}</dd>
    </div>
  )
}
