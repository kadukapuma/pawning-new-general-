import { ChevronDown, ChevronLeft, ChevronRight, Gem } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/features/auth/AuthProvider'
import { Beebo } from '@/features/helpdesk/Beebo'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { ThemeToggle } from '@/components/theme/ThemeProvider'
import { GlassLayer } from '@/components/ui'
import { cn } from '@/lib/utils'
import { MobileNav } from './Dock'
import { Footer } from './Footer'
import { readCollapsedPref, writeCollapsedPref } from './navLayout'
import { permissionForPath, visibleNavigation, type NavGroup } from './navigation'
import { BranchSwitcher, UserMenu } from './UserMenu'
import { useSelectedPage } from './useSelectedPage'
import { useSlidingTab } from './useSlidingTab'

const itemBase = 'flex h-10 items-center gap-3 px-4 text-sm font-medium transition-colors duration-300'
/** The selected item's text; the shape behind it is the sliding tab. */
const itemSelected = 'relative z-1 text-(--sheet-foreground)'
const itemResting = 'nav-pill mr-3 rounded-full text-sidebar-foreground'

function SidebarGroup({ group, selected }: { group: NavGroup; selected: string | null }) {
  const isActive = group.items?.some((i) => i.to === selected) ?? false
  const [open, setOpen] = useState(isActive)
  const Icon = group.icon

  if (group.to) {
    const current = group.to === selected
    return (
      <Link to={group.to} aria-current={current || undefined} className={cn(itemBase, current ? itemSelected : itemResting)}>
        <Icon className="size-[18px] shrink-0" />
        {group.label}
      </Link>
    )
  }

  // While the group is open its selected page carries the tab; closed, the group itself does.
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        data-tab={isActive && !open ? '' : undefined}
        className={cn(itemBase, isActive && !open ? cn(itemSelected, 'w-full pr-7') : cn(itemResting, 'w-[calc(100%-0.75rem)]'), isActive && open && 'text-accent')}
      >
        <Icon className="size-[18px] shrink-0" />
        <span className="flex-1 text-left">{group.label}</span>
        <ChevronDown className={cn('size-3.5 opacity-70 transition-transform duration-300', open && 'rotate-180')} />
      </button>
      <div inert={!open} className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0')}>
        <div className="ml-6 min-h-0 space-y-0.5 overflow-hidden">
          {group.items?.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={item.to === selected || undefined}
              className={cn(
                'flex h-9 items-center px-4 text-[13px] transition-colors duration-300 first:mt-1.5',
                item.to === selected ? cn(itemSelected, 'font-medium') : 'mr-3 rounded-full text-sidebar-muted hover:bg-white/10 hover:text-sidebar-foreground',
              )}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}

function SidebarMenu({ menu, selected }: { menu: NavGroup[]; selected: string | null }) {
  const { list, tab } = useSlidingTab(selected)
  return (
    <nav aria-label="Modules" className="min-h-0 flex-1 overflow-y-auto py-5 [scrollbar-width:none]">
      <div ref={list} className="relative isolate space-y-1.5">
        <span ref={tab} aria-hidden className="nav-tab pointer-events-none invisible absolute right-0 mb-0" />
        {menu.map((g) => (
          <SidebarGroup key={g.label} group={g} selected={selected} />
        ))}
      </div>
    </nav>
  )
}

/** The sidebar shrunk to icons. A group's pages open in a panel beside its icon. */
function SidebarRail({ menu, selected }: { menu: NavGroup[]; selected: string | null }) {
  const [open, setOpen] = useState<{ label: string; top: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const { list, tab } = useSlidingTab(selected)

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(null)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [])

  const toggle = (g: NavGroup, button: HTMLElement) => {
    // Line the panel up with its icon, but keep it on screen.
    const height = 48 + (g.items?.length ?? 0) * 36
    const top = Math.max(12, Math.min(button.getBoundingClientRect().top, window.innerHeight - height - 12))
    setOpen((o) => (o?.label === g.label ? null : { label: g.label, top: top - (ref.current?.getBoundingClientRect().top ?? 0) }))
  }
  const group = menu.find((g) => g.label === open?.label)
  const icon = (active: boolean, isOpen: boolean) =>
    cn(
      'grid size-10 shrink-0 place-items-center rounded-full transition-colors duration-300',
      active ? 'relative z-1 text-[#2b2a28]' : isOpen ? 'bg-white/25' : 'nav-pill',
    )

  return (
    <div ref={ref} className="relative min-h-0 flex-1">
      <nav aria-label="Modules" onWheel={() => setOpen(null)} className="h-full overflow-y-auto [scrollbar-width:none]">
        <div ref={list} className="relative isolate flex flex-col items-center gap-1.5">
        <span ref={tab} aria-hidden className="pointer-events-none invisible absolute size-10 rounded-full bg-[#fffdf6]" />
        {menu.map((g) => {
          if (g.to)
            return (
              <Link key={g.label} to={g.to} aria-current={g.to === selected || undefined} title={g.label} aria-label={g.label} onClick={() => setOpen(null)} className={icon(g.to === selected, false)}>
                <g.icon className="size-4" />
              </Link>
            )
          const isOpen = open?.label === g.label
          const isActive = g.items?.some((i) => i.to === selected) ?? false
          return (
            <button
              key={g.label}
              type="button"
              title={g.label}
              aria-label={g.label}
              aria-expanded={isOpen}
              data-tab={isActive ? '' : undefined}
              onClick={(e) => toggle(g, e.currentTarget)}
              className={icon(isActive, isOpen)}
            >
              <g.icon className="size-4" />
            </button>
          )
        })}
        </div>
      </nav>
      {open && group && (
        <div style={{ top: open.top }} className="absolute left-full z-50 ml-5 w-56 glass-pop isolate origin-left rounded-3xl p-2">
          <GlassLayer />
          <p className="px-3 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">{group.label}</p>
          {group.items?.map((it) => {
            const active = it.to === selected
            return (
              <Link
                key={it.to}
                to={it.to}
                onClick={() => setOpen(null)}
                aria-current={active || undefined}
                className={cn('block rounded-2xl px-3 py-2 text-sm', active ? 'bg-accent font-medium text-accent-foreground' : 'hover:bg-secondary')}
              >
                {it.label}
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function AppLayout() {
  return (
    <RequireAuth>
      <Shell />
    </RequireAuth>
  )
}

/**
 * Desktop: sidebar, which can be shrunk to a slim icon rail.
 * Phones/tablets: always the bottom tab bar + "More" sheet.
 */
function Shell() {
  const { can, user } = useAuth()
  const { pathname } = useLocation()
  const menu = visibleNavigation(can, user)
  const selected = useSelectedPage(menu)
  const [collapsed, setCollapsed] = useState(readCollapsedPref)
  const toggleLabel = collapsed ? 'Expand menu' : 'Shrink menu'
  const ToggleIcon = collapsed ? ChevronRight : ChevronLeft
  const toggle = (
    <button
      type="button"
      onClick={() => {
        writeCollapsedPref(!collapsed)
        setCollapsed(!collapsed)
      }}
      aria-label={toggleLabel}
      aria-expanded={!collapsed}
      title={toggleLabel}
      className="grid size-8 shrink-0 place-items-center rounded-full bg-white/20 text-white transition hover:bg-white/30"
    >
      <ToggleIcon className="size-4" />
    </button>
  )
  const themeToggle = <ThemeToggle className="size-8 text-white hover:bg-white/20" />

  return (
    <div className="flex min-h-screen" style={{ '--nav-w': collapsed ? '4.25rem' : '16rem' } as CSSProperties}>
      {/* Plain page colour next to the sidebar, so the selected item joins the page without a seam. */}
      <div aria-hidden className="pointer-events-none fixed inset-y-0 left-0 -z-10 hidden w-[30rem] bg-[linear-gradient(90deg,var(--sheet)_17.5rem,transparent)] lg:block print:hidden" />
      {/* Above the scrolling page, below the sidebar and dialogs. */}
      <div aria-hidden className="nav-shell pointer-events-none z-30 hidden lg:block print:hidden" />
      <aside
        className={cn(
          'dark sidebar-black fixed inset-y-0 left-0 z-40 hidden w-(--nav-w) flex-col py-5 transition-[width] duration-200 lg:flex',
          collapsed ? 'px-3.5' : 'pl-4',
        )}
      >
        {collapsed ? (
          <>
            <div className="mb-3 flex flex-col items-center gap-2">
              <Logo />
              {toggle}
            </div>
            <SidebarRail menu={menu} selected={selected} />
            <div className="mt-3 flex flex-col items-center gap-2 border-t border-[var(--glass-edge)] pt-3">
              {themeToggle}
              <UserMenu placement="rail" />
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1.5 pr-3 pl-1">
              <Brand />
              <span className="ml-auto flex items-center gap-1">
                {themeToggle}
                {toggle}
              </span>
            </div>
            <SidebarMenu menu={menu} selected={selected} />
            <div className="pt-2 pr-3">
              <UserMenu placement="sidebar" />
            </div>
          </>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip transition-[padding] duration-200 lg:pl-(--nav-w)">
        {/* On the dashboard the desktop bar would be empty (branch switcher and user card live
            elsewhere), so it is dropped and the greeting sits at the top. */}
        <header className={cn('sticky top-0 z-20 flex h-18 items-center gap-2 px-4 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-20 before:backdrop-blur-md before:[mask-image:linear-gradient(black_60%,transparent)] md:px-6 print:hidden', pathname === '/' && 'lg:hidden')}>
          <div className="flex items-center gap-2.5 lg:hidden">
            <Brand />
          </div>
          {/* The dashboard shows the branch switcher in its own toolbar, next to "All branches". */}
          {pathname !== '/' && (
            <span className="hidden sm:block">
              <BranchSwitcher />
            </span>
          )}
          <div className="ml-auto flex items-center gap-2 lg:hidden">
            <ThemeToggle className="glass" />
            <UserMenu />
          </div>
        </header>
        <main className="flex-1 px-4 md:px-6">
          <RequireAuth permission={permissionForPath(pathname)}>
            <Outlet />
          </RequireAuth>
        </main>
        {/* Extra space below on phones/tablets, where the tab bar covers the bottom edge. */}
        <Footer className="px-4 pt-6 pb-28 lg:pb-5" />
      </div>

      <MobileNav menu={menu} selected={selected} />
      {user && can('helpdesk.view') && <Beebo key={user.id + '-' + user.current_branch_id} />}
    </div>
  )
}

function Brand() {
  return (
    <>
      <Logo />
      <div className="leading-tight">
        <p className="text-[15px] font-semibold tracking-tight">Sampath</p>
        <p className="text-[11px] tracking-tight whitespace-nowrap text-sidebar-muted">Pawning · Gold loans</p>
      </div>
    </>
  )
}

/** Brand mark used in the sidebar, the top bar and on the login screen. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground', className)}>
      <Gem className="size-[18px]" />
    </span>
  )
}
