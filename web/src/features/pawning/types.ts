import type { LoanType } from '@/features/auth/AuthProvider'
import type { Money, Scheme, SchemeVersion } from '@/lib/types'

export type Statement = {
  calculation_date: string
  days: number
  principal: Money
  gross_interest: Money
  paid_interest: Money
  carried_interest: Money
  interest: Money
  service_charge: Money
  letter_charges: Record<string, Money>
  letter_charge: Money
  arrears_total: Money
  redemption_total: Money
  /** New Ticket loans only. */
  months_due?: number | null
  interest_covers_to?: string | null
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
  type: 'pawn' | 'opening' | 'part_payment' | 'renewal' | 'redemption' | 'rounding' | 'cancellation' | 'renewal_in' | 'reversal'
  txn_at: string
  interest_days: number
  principal_before: Money
  interest_due: Money
  interest_paid: Money
  interest_capitalised: Money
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

/** `metal` and `current_version` only on a single ticket, not in lists. */
export type TicketScheme = Pick<Scheme, 'id' | 'code' | 'name' | 'interest_method'> & Partial<Pick<Scheme, 'metal' | 'current_version'>>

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
  /** Set when the loan is issued and never changed. See LOAN_TYPES. */
  loan_process: LoanType
  renewed_from?: { id: number; receipt_no: string } | null
  renewed_to?: { id: number; receipt_no: string } | null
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

/** Rates and redemption amounts of a loan that is not given yet. Null until there is an amount and a term. */
export type LoanPreview = {
  scheme: { code: string; name: string; since: string }
  amount: Money
  start_date: string
  due_date: string
  rates: { when: string; rate: string; unit: string; amount: Money }[]
  service_charge: Money
  stamp_duty: Money
  postage_charge: Money
  min_capital_after_part_payment: Money
  /** Days: letter 2 after letter 1, letter 3 after letter 2, forfeit after letter 3. */
  letters: [number, number, number]
  /** `fixed`: the same amount applies since the previous row; otherwise interest grows daily. */
  schedule: { date: string; days: number; months: number | null; fixed: boolean; is_due_date: boolean; interest: Money; charges: Money; total: Money }[]
}

export type PawnQuote = {
  items: { assessed_value: Money; market_value: Money; karat_rate_per_8g: Money }[]
  assessed_value: Money
  market_value: Money
  gross_weight: string
  net_weight: string
  is_silver: boolean
  scheme: { id: number; code: string; name: string; version_id: number }
  monthly_rate: string
  max_loan: Money
  term_capacities: Record<string, Money>
  max_term: number
  preview: LoanPreview | null
}

/** Quote of a New Ticket loan: the limit is known once staff choose a scheme. */
export type LoanQuote = {
  items: PawnQuote['items']
  assessed_value: Money
  market_value: Money
  gross_weight: string
  net_weight: string
  is_silver: boolean
  max_loan: Money | null
  max_loan_percent: string | null
  monthly_rate: string | null
  max_term: number | null
  approval_reasons: string[]
  preview: LoanPreview | null
}

/** Names staff see for the two loan types. They differ most in what happens on renewal. */
export const LOAN_TYPES: Record<LoanType, { name: string; short: string; text: string }> = {
  classic: { name: 'Same Ticket Renewal', short: 'Same Ticket', text: 'On renewal, the same ticket continues with the same number.' },
  new: { name: 'New Ticket Renewal', short: 'New Ticket', text: 'On renewal, the customer pays the interest, this ticket closes, and a new ticket opens for the remaining loan.' },
}

/** 202 answer: the loan is above a limit and waits for a second person. */
export type ApprovalNeeded = { approval?: { id: number; reasons: string[] } }

/** Item states as shown on New Ticket loans. */
const heldLabel: Record<string, string> = { pledged: 'held', redeemed: 'released', returned: 'released', renewed: 'held on new ticket' }
export const itemStatusLabel = (t: Pick<PawnTicket, 'loan_process'>, status: string) =>
  t.loan_process === 'new' ? (heldLabel[status] ?? status) : status

/** Interest terms printed on a ticket. */
export const interestTerms = (t: PawnTicket) => {
  const v = t.scheme_version
  if (!v) return ''
  return t.loan_process === 'new'
    ? `${Number(v.rate3)}% for every started month`
    : `${Number(v.rate1)}% up to ${v.period1_days} days, ${Number(v.rate2)}% up to ${v.period2_days} days, then ${Number(v.rate3)}% per month`
}

export const txnLabel: Record<TicketTxn['type'], string> = {
  pawn: 'Pawn',
  opening: 'Opening balance',
  part_payment: 'Part payment',
  renewal: 'Renewal',
  redemption: 'Redemption',
  rounding: 'Cash rounding',
  cancellation: 'Cancellation',
  renewal_in: 'Opened by renewal',
  reversal: 'Reversal',
}

export const statusTone = (s: TicketStatus) =>
  s === 'active' ? 'success' : s === 'redeemed' || s === 'renewed' ? 'primary' : s === 'forfeited' ? 'danger' : 'neutral'
