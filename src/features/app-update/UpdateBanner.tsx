import { Button } from '@/components/ui/button'

type Props = { visible: boolean; onReload: () => void; onDismiss: () => void }

/** Presentational: tells the owner a deployed version is waiting. */
export function UpdateBanner({ visible, onReload, onDismiss }: Props) {
  if (!visible) return null
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-50 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg"
    >
      <div className="mx-auto flex max-w-4xl items-center gap-3">
        <p className="flex-1 text-sm">A new version is available.</p>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Later
        </Button>
        <Button size="sm" onClick={onReload}>
          Reload
        </Button>
      </div>
    </div>
  )
}
