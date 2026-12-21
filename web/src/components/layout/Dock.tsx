import { LayoutDashboard, Menu, Plus, Search, Users, X, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/auth/AuthProvider'
import { GlassLayer } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { NavGroup } from './navigation'

/* ================================================================ mobile */

/**
 * Phones/tablets: fixed bottom tab bar with the counter essentials, and a
 * "More" button that opens every module as a bottom sheet.
 */
export function MobileNav({ menu, selected }: { menu: NavGroup[]; selected: string | null }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const [sheet, setSheet] = useState(false)

  useEffect(() => {
    if (!sheet) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false)
    document.addEventListener('keydown', esc)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', esc)
      document.body.style.overflow = overflow
    }
  }, [sheet])

  const tabs: { label: string; icon: LucideIcon; to: string; perm?: string; primary?: boolean }[] = [
    { label: 'Home', icon: LayoutDashboard, to: '/' },
    { label: 'Tickets', icon: Search, to: '/pawning/search', perm: 'pawn.view' },
    { label: 'New pawn', icon: Plus, to: '/pawning/new', perm: 'pawn.create', primary: true },
    { label: 'Customers', icon: Users, to: '/customers', perm: 'customers.view' },
  ]
  const visible = tabs.filter((t) => !t.perm || can(t.perm))
  const isActive = (to: string) => to === selected
  const moreActive = !sheet && !visible.some((t) => isActive(t.to))

  return (
    <div className="lg:hidden">
      <nav
        aria-label="Main"
        className="fixed isolate inset-x-3 bottom-3 z-40 flex items-end justify-around rounded-[1.75rem] px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]"
      >
        <GlassLayer variant="clear" />
        {visible.map((t) =>
          t.primary ? (
            <button
              key={t.to}
              type="button"
              onClick={() => navigate(t.to)}
              aria-label={t.label}
              className="-mt-5 grid size-13 place-items-center rounded-full glass-tint bg-primary text-primary-foreground active:scale-95"
            >
              <t.icon className="size-5" />
            </button>
          ) : (
            <button
              key={t.to}
              type="button"
              onClick={() => navigate(t.to)}
              aria-current={isActive(t.to) ? 'page' : undefined}
              className={cn('flex min-w-14 flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10px] active:bg-secondary', isActive(t.to) ? 'font-medium text-primary' : 'text-muted-foreground')}
            >
              <t.icon className="size-5" />
              {t.label}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => setSheet(true)}
          aria-expanded={sheet}
          className={cn('flex min-w-14 flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10px] active:bg-secondary', moreActive ? 'font-medium text-primary' : 'text-muted-foreground')}
        >
          <Menu className="size-5" />
          More
        </button>
      </nav>

      {sheet && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="All modules">
          <div className="absolute inset-0 bg-black/30" onClick={() => setSheet(false)} />
          <div className="absolute inset-x-0 bottom-0 isolate flex max-h-[85vh] flex-col rounded-t-3xl pb-[env(safe-area-inset-bottom)]">
            <GlassLayer />
            <div className="relative flex items-center justify-between px-5 pt-3 pb-2">
              <span className="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border" />
              <h2 className="pt-2 text-base font-medium">All modules</h2>
              <button type="button" onClick={() => setSheet(false)} aria-label="Close" className="mt-2 rounded-full p-1.5 hover:bg-secondary">
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-4 overflow-y-auto px-4 pb-5">
              {menu.map((g) =>
                g.to ? (
                  <Link key={g.label} to={g.to} onClick={() => setSheet(false)} className="flex items-center gap-3 rounded-2xl bg-secondary/60 px-3 py-3 text-sm font-medium">
                    <span className="grid size-8 place-items-center rounded-full bg-primary/12 text-primary"><g.icon className="size-4" /></span>
                    {g.label}
                  </Link>
                ) : (
                  <section key={g.label}>
                    <h3 className="mb-1.5 flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
                      <g.icon className="size-3.5" /> {g.label}
                    </h3>
                    <div className="grid grid-cols-2 gap-1.5">
                      {g.items?.map((it) => (
                        <Link
                          key={it.to}
                          to={it.to}
                          onClick={() => setSheet(false)}
                          className={cn('rounded-xl px-3 py-2.5 text-[13px] active:bg-secondary', isActive(it.to) ? 'bg-primary/12 font-medium text-primary' : 'bg-secondary/60')}
                        >
                          {it.label}
                        </Link>
                      ))}
                    </div>
                  </section>
                ),
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
