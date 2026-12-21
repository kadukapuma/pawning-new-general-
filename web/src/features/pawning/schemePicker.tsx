import { useAuth } from '@/features/auth/AuthProvider'
import { useLookups } from '@/lib/hooks'
import { schemeRateText } from '@/lib/interest'
import { cn } from '@/lib/utils'
import { branchSchemes } from './schemeSelection'
import type { TicketScheme } from './types'

/**
 * Active schemes of the current branch. `own`: the scheme of the loan being renewed,
 * offered even when it was turned off or removed from the branch.
 */
export function useSchemes(own?: TicketScheme) {
  const { user } = useAuth()
  const { data } = useLookups()
  const usable: TicketScheme[] = branchSchemes(data?.schemes ?? [], user?.current_branch_id)
  return own?.current_version && !usable.some((s) => s.id === own.id) ? [own, ...usable] : usable
}

export function SchemePicker({ schemes, isSilver, value, onChange, error, automatic = false }: {
  schemes: TicketScheme[]
  automatic?: boolean
  isSilver: boolean
  value: string
  onChange: (id: string, maxTerm: number) => void
  error?: string
}) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium">Scheme <span className="text-destructive">*</span></span>
      {schemes.length === 0 ? (
        <p className="text-sm text-destructive">
          No {isSilver ? 'silver' : 'gold'} scheme in this branch covers this loan. Check the amount or ask an administrator.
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
                onClick={() => !automatic && onChange(String(s.id), v.max_term_months)}
                className={cn(
                  'rounded-xl border px-3 py-2 text-left transition-[border-color]',
                  on ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'bg-popover/60 hover:border-ring',
                )}
              >
                <span className="block text-sm font-medium">{s.code} · {s.name}{automatic && on && ' · Auto-selected'}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {schemeRateText(v)} · up to {Number(v.max_loan_percent)}% of value · {v.max_term_months} mo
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
