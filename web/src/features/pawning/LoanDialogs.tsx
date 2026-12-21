import { useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Select, Spinner, Textarea } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { rangeText } from '@/lib/interest'
import type { RateRange } from '@/lib/types'
import { formatMoney } from '@/lib/utils'
import { Line, useQuote, useSubmit } from './ActionDialogs'
import { SchemePicker, useSchemes } from './schemePicker'
import { interestLabel, type ApprovalNeeded, type PawnTicket, type Statement } from './types'

type Common = { ticket: PawnTicket; open: boolean; onClose: () => void; onDone: (txnId: number) => void }

function Owed({ s }: { s: Statement }) {
  const m = s.months_due
  return (
    <>
      <Line label="Loan" value={formatMoney(s.principal)} />
      <Line label={m ? interestLabel(s) : `Interest (paid to ${s.interest_covers_to})`} value={formatMoney(s.interest)} />
      {Number(s.interest_part_paid) > 0 && <Line label="Interest already part paid" value={formatMoney(s.interest_part_paid)} tone="muted" />}
      {Number(s.letter_charge) > 0 && <Line label="Letter postage" value={formatMoney(s.letter_charge)} />}
    </>
  )
}

/** What a payment below the interest due does. Postage is taken first, as in LoanPaymentService. */
function PartPayment({ s, amount }: { s: Statement; amount: string }) {
  const postage = Math.min(Number(amount), Number(s.letter_charge))
  const interest = Number(amount) - postage
  return (
    <>
      <p className="mt-4 mb-1 text-xs font-semibold text-muted-foreground uppercase">Part payment</p>
      {postage > 0 && <Line label="Letter postage paid" value={formatMoney(postage)} />}
      <Line label="Interest paid" value={formatMoney(interest)} tone="success" />
      <Line label="Interest still due" value={formatMoney(Number(s.interest) - interest)} strong />
      <Line label="Loan (no change)" value={formatMoney(s.principal)} tone="muted" />
      <p className="mt-2 text-sm font-medium">This is less than the interest due, so the loan is not renewed. The receipt and due date stay the same.</p>
    </>
  )
}

/* ================================================================ Take payment */

type PaymentQuote = {
  statement: Statement
  due: string
  /** Less than the interest due: saved towards the interest only. */
  is_part: boolean
  /** Early-rate loans: the interest is covered, so the loan must be renewed. */
  renewal_required: boolean
  principal_paid: string
  new_principal: string
}

/** Interest and postage, then any part of the loan. Receipt and due date stay the same. */
export function TakePaymentDialog({ ticket, open, onClose, onDone }: Common) {
  const { can } = useAuth()
  const [amount, setAmount] = useState('')
  const [discount, setDiscount] = useState('')
  const [remarks, setRemarks] = useState('')
  const url = `/api/v1/loans/${ticket.id}/payment`
  const quote = useQuote<PaymentQuote>(['loan-pay-quote', ticket.id], `${url}/quote`, { amount: amount || 0, discount: discount || 0 }, open)
  const { saving, errors, submit, setErrors } = useSubmit(url, ticket, onDone, 'Payment saved')
  useEffect(() => { if (open) { setAmount(''); setDiscount(''); setRemarks(''); setErrors({}) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const q = quote.data
  const amountError = !q || !Number(amount) ? undefined
    : q.renewal_required ? 'This covers the interest. Use “Take payment and renew”.'
      : !q.is_part && Number(amount) < Number(q.due) ? `With a discount, at least ${formatMoney(q.due)} is needed.` : undefined
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Take payment — ${ticket.receipt_no}`}
      description={`Interest is taken first; the rest reduces the loan. Less than the interest is saved as a part payment. The due date stays ${ticket.maturity_date}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={saving} disabled={!q || !Number(amount) || !!amountError || quote.updating} onClick={() => submit({ amount, discount: discount || 0, remarks: remarks || null })}>Save & print</Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <Field label="Amount paid (Rs.)" required error={errors.amount ?? amountError}>
            <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus className="text-lg font-semibold" />
          </Field>
          {can('pawn.discount') && (
            <Field label="Discount on interest (Rs.)" error={errors.discount}>
              <Input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </Field>
          )}
          <Field label="Remarks"><Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} className="min-h-14" /></Field>
        </div>
        <div className="rounded-lg bg-secondary/50 p-4">
          {quote.isError ? (
            <p className="text-sm text-destructive">{errorMessage(quote.error)}</p>
          ) : !q ? (
            <Spinner />
          ) : (
            <>
              <p className="mb-1 text-xs font-semibold text-muted-foreground uppercase">Owed today</p>
              <Owed s={q.statement} />
              <Line label="Interest due in full" value={formatMoney(q.due)} strong />
              {q.is_part && <PartPayment s={q.statement} amount={amount} />}
              {Number(amount) > 0 && !q.is_part && !amountError && (
                <>
                  <p className="mt-4 mb-1 text-xs font-semibold text-muted-foreground uppercase">This payment</p>
                  <Line label="Loan repaid" value={formatMoney(q.principal_paid)} tone="success" />
                  <Line label="Loan left" value={formatMoney(q.new_principal)} strong />
                  <Line label="Interest paid to" value={q.statement.interest_covers_to} tone="muted" />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

/* ================================================================ Renew */

type RenewalQuote = {
  interest_restarts: boolean
  statement: Statement
  stamp_duty: string
  /** Interest and charges less the discount; the rest of the payment reduces the loan. */
  due: string
  principal_payment: string
  to_collect: string
  new_principal: string
  new_rate_range: RateRange | null
  max_loan: string | null
  is_silver: boolean
  new_maturity: string
  approval_reasons: string[]
}

/** The customer pays what is due; this ticket closes and a linked ticket opens. Less than the interest is saved as a part payment instead. */
export function RenewLoanDialog({ ticket, open, onClose, onDone }: Common) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [scheme, setScheme] = useState('')
  const [months, setMonths] = useState('1')
  const [payment, setPayment] = useState('')
  const [discount, setDiscount] = useState('')
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const schemes = useSchemes(ticket.scheme)
  const url = `/api/v1/loans/${ticket.id}/renewal`
  const quote = useQuote<RenewalQuote>(
    ['loan-renew-quote', ticket.id],
    `${url}/quote`,
    { months: Number(months), discount: discount || 0, ...(payment && { amount: payment }), ...(scheme && { scheme_id: scheme }) },
    open,
  )

  const part = useSubmit(`/api/v1/loans/${ticket.id}/payment`, ticket, onDone, 'Part payment saved. The loan was not renewed.')

  // Start with the loan's own scheme and term. It stays available after the scheme was turned off.
  useEffect(() => {
    if (!open) return
    const own = schemes.find((s) => s.id === ticket.scheme?.id)
    setScheme(own ? String(own.id) : '')
    setMonths(String(Math.min(ticket.valid_months || 1, own?.current_version?.max_term_months ?? 60)))
    setPayment('')
    setDiscount('')
    setErrors({})
    part.setErrors({})
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const q = quote.data
  const cents = (v: string) => Math.round(Number(v) * 100)
  const isPart = !!q && can('pawn.part_payment') && Number(payment) > 0 && !Number(discount)
    && cents(payment) < cents(q.statement.interest) + cents(q.statement.letter_charge)
  const short = !!q && !isPart && !!payment && Number(payment) < Number(q.due)
  const paysAll = !!q && Number(q.new_principal) <= 0
  const amountError = short ? `At least ${formatMoney(q.due)} is needed for the interest and charges.` : paysAll ? 'This pays the whole loan. Use Redeem instead.' : undefined
  const isSilver = q?.is_silver ?? ticket.scheme?.metal === 'silver'
  const maxTerm = schemes.find((s) => String(s.id) === scheme)?.current_version?.max_term_months ?? 1

  const submit = async () => {
    setSaving(true)
    setErrors({})
    try {
      const r = await api.post<{ data: { id: number } & ApprovalNeeded }>(url, {
        scheme_id: Number(scheme), months: Number(months), amount: payment || null, discount: discount || 0,
      })
      if (r.data.data.approval) {
        toast.info('Sent for approval. Nothing is collected until it is approved.')
        void qc.invalidateQueries({ queryKey: ['loan-approvals'] })
        onClose()
        navigate('/pawning/approvals')
        return
      }
      await qc.invalidateQueries({ queryKey: ['tickets'] })
      await qc.invalidateQueries({ queryKey: ['ticket', String(ticket.id)] })
      toast.success('Loan renewed')
      onDone(r.data.data.id)
    } catch (e) {
      const data = (e as { response?: { data?: { errors?: Record<string, string[]> } } }).response?.data
      if (data?.errors) setErrors(Object.fromEntries(Object.entries(data.errors).map(([k, v]) => [k, v[0]])))
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={`Take payment and renew — ${ticket.receipt_no}`}
      description="The customer pays the interest due and, if they wish, part of the loan. This receipt closes and a new one opens for the rest. Less than the interest is saved as a part payment, without renewing."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {isPart ? (
            <Button loading={part.saving} disabled={quote.updating} onClick={() => part.submit({ amount: payment })}>Save part payment & print</Button>
          ) : <Button loading={saving} disabled={!scheme || !q?.new_rate_range || !!amountError || quote.updating} onClick={submit}>{q?.approval_reasons.length ? 'Send for approval' : 'Renew & print'}</Button>}
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <Field label="Amount the customer pays (Rs.)" error={(isPart ? part.errors.amount : errors.amount) ?? amountError} hint="Interest and charges are taken first. The rest reduces the loan. Leave empty to pay only what is due.">
            <Input type="number" min={0} step="any" value={payment} placeholder={q?.due} onChange={(e) => setPayment(e.target.value)} autoFocus className="text-lg font-semibold" />
          </Field>
          {can('pawn.discount') && (
            <Field label="Discount (Rs.)" error={errors.discount}>
              <Input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </Field>
          )}
          {!isPart && <SchemePicker
            schemes={schemes.filter((s) => (s.metal === 'silver') === isSilver)}
            isSilver={isSilver}
            value={scheme}
            error={errors.scheme_id}
            onChange={(id, max) => { setScheme(id); if (Number(months) > max) setMonths(String(max)) }}
          />}
          {!isPart && <Field label="New term (months)" error={errors.months}>
            <Select value={months} onChange={(e) => setMonths(e.target.value)} disabled={!scheme}>
              {Array.from({ length: maxTerm }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>}
        </div>
        <div className="rounded-lg bg-secondary/50 p-4">
          {quote.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(quote.error)}</p> : !q ? <Spinner /> : (
            <>
              <p className="mb-1 text-xs font-semibold text-muted-foreground uppercase">Owed today</p>
              <Owed s={q.statement} />
              {isPart ? <PartPayment s={q.statement} amount={payment} /> : <>
              {Number(q.statement.service_charge) > 0 && <Line label="Service charge" value={formatMoney(q.statement.service_charge)} />}
              {Number(q.stamp_duty) > 0 && <Line label="Stamp duty" value={formatMoney(q.stamp_duty)} />}
              {Number(discount) > 0 && <Line label="Discount" value={`− ${formatMoney(discount)}`} tone="success" />}
              <Line label="Interest and charges to pay" value={formatMoney(q.due)} strong />
              {!amountError && (
                <>
                  <p className="mt-4 mb-1 text-xs font-semibold text-muted-foreground uppercase">This payment</p>
                  <Line label="1. Interest and charges" value={formatMoney(q.due)} />
                  <Line label="2. Taken off the loan" value={formatMoney(q.principal_payment)} tone="success" />
                  <Line label="Collect now" value={formatMoney(q.to_collect)} strong />
                </>
              )}
              {!amountError && <>
              <p className="mt-4 mb-1 text-xs font-semibold text-muted-foreground uppercase">New ticket</p>
              <Line label="Loan" value={formatMoney(q.new_principal)} strong />
              {q.new_rate_range ? (
                <>
                  <Line label="Monthly rate" value={`${Number(q.new_rate_range.rate)}%`} />
                  <Line label="Loan range" value={rangeText(q.new_rate_range)} tone="muted" />
                </>
              ) : scheme && <p className="text-sm text-destructive">Choose a scheme covering the remaining loan.</p>}
              <Line label="Due date" value={q.new_maturity} tone="muted" />
              {q.interest_restarts
                ? <p className="py-1 text-sm font-medium">New interest starts today</p>
                : <Line label="Interest paid to" value={q.statement.interest_covers_to} tone="muted" />}
              {q.max_loan && <Line label="Maximum loan today" value={formatMoney(q.max_loan)} tone="muted" />}
              {q.approval_reasons.map((r) => (
                <p key={r} className="mt-2 flex gap-2 rounded-lg bg-warning/15 p-2 text-sm">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {r}. A second person must approve.
                </p>
              ))}
              </>}
              </>}
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}
