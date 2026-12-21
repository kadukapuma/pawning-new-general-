import { earlyRates, type EarlyTerms } from './earlyRates'
import type { AmountRate, EarlyRate, RateRange, SchemeVersion } from './types'
import { formatMoney } from './utils'

export { earlyRates }

export function rangeText(range: RateRange) {
  return range.to === null ? `${formatMoney(range.from)} and above` : `${formatMoney(range.from)} – ${formatMoney(range.to)}`
}

export function amountRanges(min: number, max: number, base: string, rates: Pick<AmountRate, 'from' | 'rate'>[]): RateRange[] {
  return [{ from: String(min), rate: base }, ...rates].map((r, i) => ({
    from: r.from,
    rate: r.rate,
    to: rates[i] ? ((Math.round(Number(rates[i].from) * 100) - 1) / 100).toFixed(2) : Number.isFinite(max) ? String(max) : null,
  }))
}

/** Every loan type of a scheme with its amounts, monthly rate and early rates. */
export function loanTypes(v: SchemeVersion) {
  return amountRanges(Number(v.min_amount), Number(v.max_amount ?? Infinity), v.rate3, v.amount_rates ?? [])
    .map((range) => ({ range, early: earlyRates(v, range.from) }))
}

/** "Months 1–2 at 1% for 7 early days"; months with the same terms are joined. */
export function earlyText(rates: EarlyRate[]): string[] {
  const parts: string[] = []
  for (let i = 0; i < rates.length; i++) {
    const row = rates[i]
    let last = row.month
    while (rates[i + 1]?.month === last + 1 && rates[i + 1].days === row.days && Number(rates[i + 1].rate) === Number(row.rate)) {
      last = rates[++i].month
    }
    const months = last === row.month ? `Month ${last}` : `Months ${row.month}–${last}`
    parts.push(`${months} at ${Number(row.rate)}% for ${row.days} early day${row.days === 1 ? '' : 's'}`)
  }
  return parts
}

export function schemeRateText(v: SchemeVersion) {
  if (!v.amount_rates?.length) return rateText(v, v.rate3, v.min_amount)
  return loanTypes(v).map(({ range, early }) => [`${rangeText(range)} at ${Number(range.rate)}% per started month`, ...earlyText(early)].join(' · ')).join('; ')
}

/** Terms of one loan: its monthly rate and the early rates of its type. `amount` is the original loan. */
export function rateText(v: EarlyTerms, monthlyRate: string, amount: number | string) {
  return [`${Number(monthlyRate)}% per started month`, ...earlyText(earlyRates(v, amount))].join(' · ')
}
