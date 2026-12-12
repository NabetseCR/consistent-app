import { NavLink, Outlet } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

type Screen = { readonly path: string; readonly label: string }

export function FinancesLayout({ screens }: { screens: readonly Screen[] }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Finances</h1>
      <nav aria-label="Finances" className="flex flex-wrap gap-1 border-b pb-2">
        {screens.map(({ path, label }) => (
          <NavLink
            key={path}
            to={path}
            className={({ isActive }) =>
              cn('rounded-md px-3 py-1.5 text-sm hover:bg-accent', isActive && 'bg-accent font-medium')
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}

export function FinancesPlaceholder({ title }: { title: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="text-muted-foreground text-sm">Coming soon.</CardContent>
    </Card>
  )
}
