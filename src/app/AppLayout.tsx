import { useQueryClient } from '@tanstack/react-query'
import { NavLink, Outlet } from 'react-router'
import { Button } from '@/components/ui/button'
import type { AuthService } from '@/features/auth/auth-service'
import { signOutEverywhere } from '@/features/auth/sign-out'
import { cn } from '@/lib/utils'

const navItems = [
  { to: '/', label: 'Home', end: true },
  { to: '/finances', label: 'Finances', end: false },
  { to: '/health', label: 'Health', end: false },
  { to: '/gospel', label: 'Gospel', end: false },
  { to: '/trips', label: 'Trips', end: false },
]

export function AppLayout({ authService }: { authService: AuthService }) {
  const queryClient = useQueryClient()

  return (
    <div className="min-h-dvh">
      <header className="border-b">
        {/* Phones: brand + sign out on row 1, nav on row 2. sm+: one row. */}
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <span className="font-semibold">ConsistentApp</span>
          <nav aria-label="Main" className="order-last flex w-full gap-1 sm:order-none sm:w-auto">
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
            title="Sign out on every device"
            onClick={() => void signOutEverywhere(authService, queryClient)}
          >
            Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
