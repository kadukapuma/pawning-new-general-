import { rateText } from '@/lib/interest'
import type { RateRange, EarlyRate, Money, Scheme, SchemeVersion } from '@/lib/types'

export type Statement = {
  calculation_date: string
  days: number
  principal: Money
  /** Still to pay, after what was part paid. */
  interest: Money
  /** Already paid towards the unpaid months. */
  interest_part_paid: Money
  service_charge: Money
  letter_charges: Record<string, Money>
  letter_charge: Money
  arrears_total: Money
  redemption_total: Money
  /** Started months not paid yet. */
  months_due: number
  interest_covers_to: string
  early_rate: string | null
  early_applied: boolean
  early_until: string | null
}

export type TicketItem = {
  id: number
  category: string | null
  article_type: string | null
  condition: string | null
  karat: string | null
  description: string | null
  quantity: number
  gross_weight: string
  net_weight: string
  density_reading: string | null
  karat_rate_per_8g: Money
  assessed_value: Money
  status: string
}

export type TicketTxn = {
  id: number
  txn_no: string
  type: 'pawn' | 'opening' | 'part_payment' | 'renewal' | 'redemption' | 'rounding' | 'renewal_in' | 'reversal'
  txn_at: string
  interest_days: number
  principal_before: Money
  interest_due: Money
  interest_paid: Money
  service_charge: Money
  postage_charge: Money
  stamp_duty: Money
  discount: Money
  principal_paid: Money
  principal_added: Money
  principal_after: Money
  cash_received: Money
  cash_paid: Money
  reversal_of_id: number | null
  new_maturity_date: string | null
  remarks: string | null
  created_by: string | null
}

/** One receipt of a renewed loan. `renewal`: what was paid to close it; null on the latest receipt. */
export type RenewalStep = {
  id: number
  receipt_no: string
  status: TicketStatus
  pawn_date: string
  maturity_date: string
  principal: Money
  monthly_interest_rate: string
  renewal: {
    txn_no: string
    date: string
    interest: Money
    charges: Money
    discount: Money
    principal_paid: Money
    cash_received: Money
    created_by: string | null
  } | null
}

/** `metal` and `current_version` only on a single ticket, not in lists. */
export type TicketScheme = Pick<Scheme, 'id' | 'code' | 'name'> & Partial<Pick<Scheme, 'metal' | 'current_version'>>

export type TicketStatus = 'active' | 'redeemed' | 'renewed' | 'forfeited' | 'cancelled'

export type PawnTicket = {
  id: number
  branch?: { id: number; code: string; name: string }
  receipt_no: string
  ticket_no: string
  stock_no: string
  legacy_receipt_no: string | null
  is_opening: boolean
  status: TicketStatus
  renewed_from?: { id: number; receipt_no: string } | null
  renewed_to?: { id: number; receipt_no: string } | null
  /** Every receipt of the loan, oldest first; empty when never renewed. Only on a single ticket. */
  renewals?: RenewalStep[]
  arrears_stage: string
  is_blocked: boolean
  block_reason: string | null
  pawn_date: string
  cycle_start_date: string
  maturity_date: string
  is_overdue: boolean
  valid_months: number
  gross_weight: string
  net_weight: string
  assessed_value: Money
  market_value: Money
  principal_original: Money
  principal_current: Money
  monthly_interest_rate: string
  scheme?: TicketScheme
  scheme_version?: SchemeVersion
  customer?: { id: number; code: string; title: string | null; full_name: string; nic: string; phone1: string; address: string }
  items?: TicketItem[]
  transactions?: TicketTxn[]
  events?: { type: string; at: string; description: string | null; amount: Money | null; user: string | null }[]
  letters?: { cycle_no: number; letter_no: number; due_date: string; issued_at: string; postage_charge: Money }[]
  statement?: Statement
  created_by?: string | null
  created_at: string
}

/** Interest and redemption amounts of a loan that is not given yet. Null until there is an amount and a term. */
export type LoanPreview = {
  scheme: { code: string; name: string; since: string }
  amount: Money
  start_date: string
  due_date: string
  monthly_rate: string
  rate_range: RateRange
  monthly_interest: Money
  early_rate: string
  early_days: number
  early_months: number
  early_interest: Money
  early_rates: (EarlyRate & { interest: Money })[]
  service_charge: Money
  stamp_duty: Money
  postage_charge: Money
  min_capital_after_part_payment: Money
  /** Days: letter 2 after letter 1, letter 3 after letter 2, forfeit after letter 3. */
  letters: [number, number, number]
  /** Early cutoffs and month ends. `date` is the last day the amount applies. */
  schedule: { date: string; months: number; is_due_date: boolean; early_rate: string | null; early_applied: boolean; interest: Money; charges: Money; total: Money }[]
}

/** Value of the articles; the limit is known once staff choose a scheme. */
export type LoanQuote = {
  items: { assessed_value: Money; market_value: Money; karat_rate_per_8g: Money }[]
  assessed_value: Money
  market_value: Money
  gross_weight: string
  net_weight: string
  is_silver: boolean
  max_loan: Money | null
  max_loan_percent: string | null
  monthly_rate: string | null
  rate_range: RateRange | null
  max_term: number | null
  approval_reasons: string[]
  preview: LoanPreview | null
}

/** 202 answer: the loan is above a limit and waits for a second person. */
export type ApprovalNeeded = { approval?: { id: number; reasons: string[] } }

const heldLabel: Record<string, string> = { pledged: 'held', redeemed: 'released', returned: 'released', renewed: 'held on new ticket' }
export const itemStatusLabel = (status: string) => heldLabel[status] ?? status

/** Interest terms printed on a ticket. */
export const interestTerms = (t: PawnTicket) => (t.scheme_version ? rateText(t.scheme_version, t.scheme_version.amount_rates?.length ? t.monthly_interest_rate : t.scheme_version.rate3, t.principal_original) : '')

export function interestLabel(s: Statement) {
  const months = `${s.months_due} month${s.months_due === 1 ? '' : 's'}`
  return s.early_applied ? `Interest (${months}, ${Number(s.early_rate)}% early rate through ${s.early_until})` : `Interest (${months})`
}

export const txnLabel: Record<TicketTxn['type'], string> = {
  pawn: 'Pawn',
  opening: 'Opening balance',
  part_payment: 'Part payment',
  renewal: 'Renewal',
  redemption: 'Redemption',
  rounding: 'Cash rounding',
  renewal_in: 'Opened by renewal',
  reversal: 'Reversal',
}

export const statusTone = (s: TicketStatus) =>
  s === 'active' ? 'success' : s === 'redeemed' || s === 'renewed' ? 'primary' : s === 'forfeited' ? 'danger' : 'neutral'
