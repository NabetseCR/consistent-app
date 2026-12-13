import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { bucketTemplates } from '../domain/starter-plan'

export function TemplatePicker({ onPick, busy }: { onPick: (templateId: string) => void; busy: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <p>Choose how to split your income. You can rename buckets, change percentages and edit categories afterwards.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {bucketTemplates.map((t) => (
          <Card key={t.id}>
            <CardHeader>
              <CardTitle>{t.label}</CardTitle>
              <CardDescription>{t.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button disabled={busy} onClick={() => onPick(t.id)}>
                Use {t.label}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
