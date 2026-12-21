import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { menuPageFor, type NavGroup } from './navigation'

type Selection = { key: string; to: string | null; visited: Record<string, string | null> }

/** Pages reachable from many screens, with the menu page to show when opened directly. */
const SHARED_PAGES = [{ path: '/pawning/tickets/', home: '/pawning/search' }]

/**
 * The menu page (its `to`) to show as selected. A page without a menu entry belongs to the
 * entry above it (/customers/45 → Customers). A ticket can be opened from many screens, so it
 * stays with the one it was opened from; Back and Forward bring that choice back.
 */
export function useSelectedPage(menu: NavGroup[]): string | null {
  const { key, pathname } = useLocation()

  const resolve = (last: Selection | null): Selection => {
    const shared = SHARED_PAGES.find((p) => pathname.startsWith(p.path))
    const to = shared ? (last?.visited[key] ?? last?.to ?? shared.home) : menuPageFor(menu, pathname)
    return { key, to, visited: { ...last?.visited, [key]: to } }
  }

  const [selection, setSelection] = useState(() => resolve(null))
  if (selection.key === key) return selection.to
  const next = resolve(selection)
  setSelection(next)
  return next.to
}
