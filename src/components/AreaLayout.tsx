import { NavLink, Outlet } from 'react-router'
import { cn } from '@/lib/utils'

type Screen = { readonly path: string; readonly label: string }

/** An area's title, its screen tabs and the active screen. Used by Finances and Gospel. */
export function AreaLayout({ title, screens }: { title: string; screens: readonly Screen[] }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <nav aria-label={title} className="flex flex-wrap gap-1 border-b pb-2">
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
