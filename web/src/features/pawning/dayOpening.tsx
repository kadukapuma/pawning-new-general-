import { TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/features/auth/AuthProvider'
import { useApiQuery } from '@/lib/hooks'

export type DayState = { business_date: string; is_open: boolean; opened_at: string | null; opened_by: string | null }

/** Today's opening for the current branch; only asked for in branches with New Ticket loans. */
export function useDayOpening() {
  const { user } = useAuth()
  return useApiQuery<DayState>(['day-opening', user?.current_branch_id], '/api/v1/day-opening', !!user?.has_new_loans)
}

/** Warning shown where New Ticket work would be refused because the day is not open. */
export function DayNotOpenNotice() {
  const { can } = useAuth()
  const day = useDayOpening()
  if (!day.data || day.data.is_open) return null
  return (
    <p role="status" className="mb-5 flex items-center gap-2 rounded-xl bg-warning/15 px-4 py-3 text-sm">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      <span>
        The day is not open yet, so New Ticket loans cannot be saved.{' '}
        {can('day_opening.open') ? (
          <Link to="/pawning/open-day" className="font-medium text-primary hover:underline">Open the day</Link>
        ) : (
          'Ask a manager to open the day.'
        )}
      </span>
    </p>
  )
}
