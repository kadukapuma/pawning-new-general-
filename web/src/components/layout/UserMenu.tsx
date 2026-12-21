import { Building2, ChevronDown, LogOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ThemeSegmented } from '@/components/theme/ThemeProvider'
import { GlassLayer, Picker } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
}

const roleLabel = (r: string) => r.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function BranchSwitcher() {
  const { user, currentBranch, switchBranch } = useAuth()
  if (!user || !currentBranch) return null

  if (user.branches.length <= 1) {
    return (
      <span className="glass flex h-10 items-center gap-2 rounded-full px-4 text-xs font-medium">
        <Building2 className="size-3.5" />
        {currentBranch.code} · {currentBranch.name}
      </span>
    )
  }

  return (
    <div className="glass flex h-10 items-center gap-1 rounded-full pl-4 text-xs font-medium">
      <Building2 className="size-3.5 shrink-0" />
      <Picker
        aria-label="Working branch"
        className="h-10 w-auto max-w-60 border-0 bg-transparent pr-3 pl-1 text-xs font-medium focus:ring-0"
        value={String(currentBranch.id)}
        options={user.branches.map((b) => ({ value: String(b.id), label: `${b.code} · ${b.name}` }))}
        onChange={async (v) => {
          const id = Number(v)
          await switchBranch(id)
          const b = user.branches.find((x) => x.id === id)
          toast.success(`Now working in ${b?.code} · ${b?.name}`)
        }}
      />
    </div>
  )
}

/** Signed-in user card. `sidebar` fills the sidebar width and opens its menu upward; `rail` is the avatar only, opening to the side. */
export function UserMenu({ placement = 'header' }: { placement?: 'header' | 'sidebar' | 'rail' }) {
  const { user, logout } = useAuth()
  const inSidebar = placement === 'sidebar'
  const inRail = placement === 'rail'
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  if (!user) return null

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={
          inRail
            ? 'mx-auto block rounded-full transition hover:opacity-90'
            : inSidebar
            ? 'flex w-full items-center nav-pill gap-2.5 rounded-full p-1.5 pr-3 text-left transition'
            : 'glass flex h-10 items-center gap-2 rounded-full py-1 pr-2 pl-1 transition hover:bg-popover'
        }
        aria-label={`Account: ${user.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials(user.name)}
        </span>
        {!inRail && (
          <>
            <span className={inSidebar ? 'min-w-0 flex-1 text-left' : 'hidden text-left sm:block'}>
              <span className="block truncate text-sm leading-tight font-medium">{user.name}</span>
              <span className="block truncate text-xs leading-tight text-muted-foreground">{roleLabel(user.roles[0] ?? '')}</span>
            </span>
            <ChevronDown className={inSidebar ? 'size-4 shrink-0 rotate-180 text-muted-foreground' : 'size-4 text-muted-foreground'} />
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={
            inRail
              ? 'absolute bottom-0 left-full z-50 ml-5 w-60 glass-pop isolate rounded-2xl p-1.5'
              : inSidebar
              ? 'absolute right-0 bottom-full left-0 z-50 mb-2 glass-pop isolate rounded-2xl p-1.5'
              : 'absolute right-0 z-50 mt-2 w-56 glass-pop isolate rounded-2xl p-1.5'
          }
        >
          <GlassLayer />
          <div className="px-3 py-2 text-xs text-muted-foreground">
            <span className="block text-sm font-medium text-foreground">{user.name}</span>
            {user.username} · {roleLabel(user.roles[0] ?? '')}
          </div>
          <div className="px-1.5 pb-1.5">
            <ThemeSegmented />
          </div>
          <button
            role="menuitem"
            type="button"
            onClick={() => logout()}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-secondary"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}
