import { useQueryClient } from '@tanstack/react-query'
import { NavLink, Outlet } from 'react-router'
import { Button } from '@/components/ui/button'
import type { AuthService } from '@/features/auth/auth-service'
import { signOutEverywhere } from '@/features/auth/sign-out'
import { cn } from '@/lib/utils'

const navItems = [
  { to: '/', label: 'Home', end: true },
  { to: '/finances', label: 'Finances', end: false },
]

export function AppLayout({ authService }: { authService: AuthService }) {
  const queryClient = useQueryClient()

  return (
    <div className="min-h-dvh">
      <header className="border-b">
        <div className="mx-auto flex max-w-4xl items-center gap-4 px-4 py-3">
          <span className="font-semibold">ConsistentApp</span>
          <nav aria-label="Main" className="flex gap-1">
            {navItems.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn('rounded-md px-3 py-1.5 text-sm hover:bg-accent', isActive && 'bg-accent font-medium')
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => void signOutEverywhere(authService, queryClient)}
          >
            Sign out everywhere
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
