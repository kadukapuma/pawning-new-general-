import type { Scheme } from '@/lib/types'
import type { TicketScheme } from './types'

export function branchSchemes(schemes: Scheme[], branchId?: number | null) {
  return schemes.filter((s) => s.is_active && s.current_version && s.branches.some((b) => b.id === branchId))
}

/** Automatic matches are derived from the current inputs, never saved as manual choices. */
export function selectScheme(schemes: TicketScheme[], isSilver: boolean, amount: string, chosen: string, opening: boolean) {
  const eligible = schemes.filter((s) => {
    const v = s.current_version
    return v && (s.metal === 'silver') === isSilver && (opening || !Number(amount)
      || (Number(amount) >= Number(v.min_amount) && (v.max_amount === null || Number(amount) <= Number(v.max_amount))))
  })
  const automatic = !opening && eligible.length === 1
  const selected = automatic ? eligible[0] : eligible.find((s) => String(s.id) === chosen)
  return { eligible, automatic, selected }
}
