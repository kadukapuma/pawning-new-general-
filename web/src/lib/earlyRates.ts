import type { AmountRate, EarlyRate, SchemeVersion } from './types'

export type EarlyTerms = Pick<SchemeVersion, 'early_rate' | 'early_days' | 'early_months' | 'early_rates'> & { amount_rates?: AmountRate[] | null }

/**
 * Early rates of the loan type that covers `amount` (same rule as PawnSchemeVersion::earlyRatesFor).
 * A type without its own list, saved by an older version, shares the scheme's early terms.
 */
export function earlyRates(v: EarlyTerms, amount: number | string): EarlyRate[] {
  const type = v.amount_rates?.findLast((r) => Number(amount) >= Number(r.from))
  return type?.early_rates ?? v.early_rates ?? Array.from({ length: v.early_days ? v.early_months : 0 }, (_, i) => ({
    month: i + 1, days: v.early_days, rate: v.early_rate,
  }))
}
