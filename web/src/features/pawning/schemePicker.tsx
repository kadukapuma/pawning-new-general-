import { useAuth } from '@/features/auth/AuthProvider'
import { useLookups } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import type { TicketScheme } from './types'

/**
 * Active New Ticket schemes of the current branch. `own`: the scheme of the loan being renewed,
 * offered even when it was turned off or removed from the branch.
 */
export function useNewSchemes(own?: TicketScheme) {
  const { user } = useAuth()
  const { data } = useLookups()
  const usable: TicketScheme[] = (data?.schemes ?? []).filter(
    (s) => s.interest_method === 'started_month' && s.is_active && s.current_version && s.branches.some((b) => b.id === user?.current_branch_id),
  )
  return own?.current_version && !usable.some((s) => s.id === own.id) ? [own, ...usable] : usable
}

/** New Ticket loans: staff choose the scheme themselves. */
export function SchemePicker({ own, isSilver, value, onChange, error }: {
  own?: TicketScheme
  isSilver: boolean
  value: string
  onChange: (id: string, maxTerm: number) => void
  error?: string
}) {
  const schemes = useNewSchemes(own).filter((s) => (s.metal === 'silver') === isSilver)
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium">Scheme <span className="text-destructive">*</span></span>
      {schemes.length === 0 ? (
        <p className="text-sm text-destructive">
          This branch has no New Ticket scheme for {isSilver ? 'silver' : 'gold'}. Ask an administrator to add one under Pawn Schemes.
        </p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-2" role="radiogroup" aria-label="Scheme">
          {schemes.map((s) => {
            const v = s.current_version!
            const on = value === String(s.id)
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange(String(s.id), v.max_term_months)}
                className={cn(
                  'rounded-xl border px-3 py-2 text-left transition-[border-color]',
                  on ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'bg-popover/60 hover:border-ring',
                )}
              >
                <span className="block text-sm font-medium">{s.code} · {s.name}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {Number(v.rate3)}% / month · up to {Number(v.max_loan_percent)}% of value · {v.max_term_months} mo
                </span>
              </button>
            )
          })}
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
