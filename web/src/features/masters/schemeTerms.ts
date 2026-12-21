import { earlyRates } from '../../lib/earlyRates.ts'
import type { EarlyRate, Scheme, SchemeVersion } from '@/lib/types'

/** One line of the month-by-month table; blank means the full rate. */
export type EarlyCell = { rate: string; days: string }

/** Loans from one amount up to the next type, with their own monthly and early rates. */
export type LoanType = {
  from: string
  /** Last amount of the type, one cent below the next type. Blank on the last type = no limit. */
  to: string
  rate: string
  early: boolean
  /** Each month has its own early rate and days. */
  early_varies: boolean
  early_rate: string
  early_days: string
  early_months: string
  early_cells: EarlyCell[]
}

export type LoanRateValues = {
  /** In order of amount. The first one starts at the smallest loan. */
  types: LoanType[]
  max_loan_percent: string
  max_term_months: string
  service_charge: string
  stamp_duty: string
  min_capital_after_part_payment: string
}

const MAX_MONTHS = 60

/** "2.5000" becomes "2.5". */
const plain = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)))

export const blankType: LoanType = {
  from: '', to: '', rate: '', early: false, early_varies: false, early_rate: '', early_days: '', early_months: '1', early_cells: [],
}

/** A new scheme starts with the center's two loan types; the early rates are left for the user to enter. */
export const blankForm: LoanRateValues = {
  types: [{ ...blankType, from: '0', to: '9999.99', rate: '4', early: true }, { ...blankType, from: '10000', rate: '5', early: true }],
  max_loan_percent: '', max_term_months: '12',
  service_charge: '0', stamp_duty: '0', min_capital_after_part_payment: '0',
}

/** An amount moved by whole cents; blank stays blank. */
const cents = (v: string, by: number) => (v === '' ? '' : String((Math.round(Number(v) * 100) + by) / 100))

function typeFrom(from: string, to: string, rate: string, early: EarlyRate[]): LoanType {
  const last = Math.max(0, ...early.map((r) => r.month))
  const same = early.length === last && early.every((r) => Number(r.rate) === Number(early[0].rate) && r.days === early[0].days)
  return {
    from: plain(from),
    to,
    rate: plain(rate),
    early: early.length > 0,
    early_varies: !same,
    early_rate: plain(early[0]?.rate),
    early_days: plain(early[0]?.days),
    early_months: String(last || 1),
    early_cells: same ? [] : Array.from({ length: last }, (_, i) => {
      const row = early.find((r) => r.month === i + 1)
      return { rate: plain(row?.rate), days: plain(row?.days) }
    }),
  }
}

export function formFrom(v: SchemeVersion): LoanRateValues {
  const rows = [{ from: v.min_amount, rate: v.rate3 }, ...(v.amount_rates ?? [])]
  return {
    types: rows.map((r, i) => typeFrom(r.from, rows[i + 1] ? cents(rows[i + 1].from, -1) : plain(v.max_amount), r.rate, earlyRates(v, r.from))),
    max_loan_percent: plain(v.max_loan_percent),
    max_term_months: plain(v.max_term_months),
    service_charge: plain(v.service_charge),
    stamp_duty: plain(v.stamp_duty),
    min_capital_after_part_payment: plain(v.min_capital_after_part_payment),
  }
}

/** The month-by-month table, always as long as the number of months. */
export function earlyCells(t: LoanType): EarlyCell[] {
  const n = Math.min(MAX_MONTHS, Math.max(0, Math.trunc(Number(t.early_months)) || 0))
  const shared = { rate: t.early_rate, days: t.early_days }
  return Array.from({ length: n }, (_, i) => (t.early_varies ? (t.early_cells[i] ?? { rate: '', days: '' }) : shared))
}

export function earlyRows(t: LoanType) {
  if (!t.early) return []
  return earlyCells(t).map((c, i) => ({ month: i + 1, ...c })).filter((r) => r.rate !== '' || r.days !== '')
}

/** Changes one type. Its neighbours' amounts follow, so types never overlap or leave a gap. */
export function changeType(types: LoanType[], index: number, change: Partial<LoanType>): LoanType[] {
  return types.map((t, i) => {
    if (i === index) return { ...t, ...change }
    if (i === index + 1 && change.to !== undefined) return { ...t, from: cents(change.to, 1) }
    if (i === index - 1 && change.from !== undefined) return { ...t, to: cents(change.from, -1) }
    return t
  })
}

export const addType = (types: LoanType[]): LoanType[] => [...types, { ...blankType, from: cents(types[types.length - 1].to, 1) }]

/** The type before takes over the removed amounts (the type after, for the first one). */
export function removeType(types: LoanType[], index: number): LoanType[] {
  const rest = types.filter((_, i) => i !== index)
  if (index === 0) return rest.map((t, i) => (i === 0 ? { ...t, from: types[0].from } : t))
  return rest.map((t, i) => (i === index - 1 ? { ...t, to: types[index].to } : t))
}

const whole = (v: string, min: number, max: number) => v !== '' && Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max

/** Problems by field name, in plain words. Fields of a type are named `types.0.rate`. Empty when the form can be saved. */
export function problems(f: LoanRateValues): Record<string, string> {
  const out: Record<string, string> = {}

  f.types.forEach((t, i) => {
    const add = (key: string, text: string) => { out[`types.${i}.${key}`] = text }
    const last = i === f.types.length - 1
    if (t.from === '' && i > 0) add('from', 'Enter the first amount.')
    if (t.to === '' ? !last : Number(t.to) <= 0 || Number(t.to) < Number(t.from)) add('to', t.to === '' ? 'Enter the last amount.' : 'Must be more than the start amount.')
    if (!(Number(t.rate) > 0 && Number(t.rate) <= 100)) add('rate', 'Enter a rate above 0, up to 100%.')
    if (!t.early) return

    const badRate = (v: string) => !(Number(v) > 0 && Number(v) < Number(t.rate))
    const rateText = 'Must be above 0 and below this monthly rate.'
    if (!whole(t.early_months, 1, MAX_MONTHS)) add('early_months', `Enter 1 to ${MAX_MONTHS}.`)
    if (!t.early_varies) {
      if (badRate(t.early_rate)) add('early_rate', rateText)
      if (!whole(t.early_days, 1, 27)) add('early_days', 'Enter 1 to 27.')
      return
    }
    const rows = earlyRows(t)
    if (!rows.length) add('early_cells', 'Enter a rate for at least one month, or turn the early rate off.')
    for (const r of rows) {
      if (badRate(r.rate)) add(`early.${r.month}.rate`, rateText)
      if (!whole(r.days, 1, 27)) add(`early.${r.month}.days`, 'Enter 1 to 27.')
    }
  })

  if (!(Number(f.max_loan_percent) >= 1 && Number(f.max_loan_percent) <= 100)) out.max_loan_percent = 'Enter 1 to 100%.'
  if (!whole(f.max_term_months, 1, MAX_MONTHS)) out.max_term_months = `Enter 1 to ${MAX_MONTHS}.`
  return out
}

/** API errors under the form's field names. The API lists early rows by position, the form by month. */
export function formErrors(f: LoanRateValues, server: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(server).map(([key, text]) => {
    if (key === 'min_amount') return ['types.0.from', text]
    if (key === 'max_amount') return [`types.${f.types.length - 1}.to`, text]
    if (key === 'rate3') return ['types.0.rate', text]
    const [, row, rest] = key.match(/^(?:amount_rates\.(\d+)\.)?(.+)$/)!
    const i = row === undefined ? 0 : Number(row) + 1
    const early = rest.match(/^early_rates\.(\d+)\.(\w+)$/)
    if (!early || !f.types[i]) return [row === undefined ? key : `types.${i}.${rest}`, text]
    const month = earlyRows(f.types[i])[Number(early[1])]?.month
    return [f.types[i].early_varies ? `types.${i}.early.${month}.${early[2]}` : `types.${i}.early_${early[2]}`, text]
  }))
}

/** API body. Letters have their own setup page, so a change keeps the current letter terms. */
export function toPayload(f: LoanRateValues, current?: SchemeVersion | null) {
  const early = (t: LoanType) => earlyRows(t).map((r) => ({ month: r.month, rate: r.rate, days: Number(r.days) }))
  const [first, ...others] = f.types
  return {
    min_amount: first.from || '0',
    max_amount: others.length ? others[others.length - 1].to || null : first.to || null,
    rate3: first.rate,
    early_rates: early(first),
    amount_rates: others.map((t) => ({ from: t.from, rate: t.rate, early_rates: early(t) })),
    max_loan_percent: f.max_loan_percent,
    max_term_months: f.max_term_months,
    service_charge: f.service_charge || '0',
    stamp_duty: f.stamp_duty || '0',
    min_capital_after_part_payment: f.min_capital_after_part_payment || '0',
    postage_charge: current?.postage_charge ?? '0',
    letter_2_days: current?.letter_2_days ?? 14,
    letter_3_days: current?.letter_3_days ?? 14,
    forfeit_reminder_days: current?.forfeit_reminder_days ?? 14,
  }
}

/** Code printed on tickets: GOLD, then GOLD-2, GOLD-3 … */
export function nextCode(metal: Scheme['metal'], schemes: Pick<Scheme, 'code'>[]) {
  const used = new Set(schemes.map((s) => s.code.toUpperCase()))
  const base = metal.toUpperCase()
  let code = base
  for (let n = 2; used.has(code); n++) code = `${base}-${n}`
  return code
}

/** Total unpaid interest at each month's early date (when it has one) and month end, for the type that covers `amount`. */
export function exampleRows(f: LoanRateValues, amount: number, months = 3) {
  const type = f.types.findLast((t) => amount >= Number(t.from)) ?? f.types[0]
  const rate = Number(type.rate)
  const early = new Map(earlyRows(type).map((r) => [r.month, r]))
  const interest = (percent: number) => Math.round(amount * percent) / 100
  return Array.from({ length: months }, (_, i) => {
    const row = early.get(i + 1)
    return {
      month: i + 1,
      early: row ? { days: Number(row.days), interest: interest(rate * i + Number(row.rate)) } : null,
      full: interest(rate * (i + 1)),
    }
  })
}
