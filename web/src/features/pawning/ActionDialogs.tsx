import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button, Dialog, Field, Input, Spinner, Textarea } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { useDebounced } from '@/lib/hooks'
import { cn, formatMoney } from '@/lib/utils'
import { interestLabel, type PawnTicket, type Statement } from './types'

type Common = { ticket: PawnTicket; open: boolean; onClose: () => void; onDone: (txnId: number) => void }

export function Line({ label, value, strong, tone }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: 'muted' | 'danger' | 'success' }) {
  return (
    <div className={cn('flex justify-between gap-4 py-1 text-sm', strong && 'border-t pt-2 text-base font-semibold')}>
      <span className={tone === 'muted' ? 'text-muted-foreground' : ''}>{label}</span>
      <span className={cn('tabular-nums', tone === 'danger' && 'text-destructive', tone === 'success' && 'text-success')}>{value}</span>
    </div>
  )
}

function StatementLines({ s }: { s: Statement }) {
  return (
    <>
      <Line label="Capital" value={formatMoney(s.principal)} />
      <Line
        label={interestLabel(s)}
        value={formatMoney(s.interest)}
      />
      {Number(s.interest_part_paid) > 0 && <Line label="Interest already part paid" value={formatMoney(s.interest_part_paid)} tone="muted" />}
      {Number(s.service_charge) > 0 && <Line label="Service charge" value={formatMoney(s.service_charge)} />}
      {Number(s.letter_charge) > 0 && <Line label="Letter postage" value={formatMoney(s.letter_charge)} />}
    </>
  )
}

/** Submit helper shared by the loan dialogs. */
export function useSubmit(url: string, ticket: PawnTicket, onDone: (id: number) => void, success: string) {
  const qc = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const submit = async (body: Record<string, unknown>) => {
    setSaving(true)
    setErrors({})
    try {
      const r = await api.post<{ data: { id: number } }>(url, body)
      await qc.invalidateQueries({ queryKey: ['tickets'] })
      await qc.invalidateQueries({ queryKey: ['ticket', String(ticket.id)] })
      toast.success(success)
      onDone(r.data.data.id)
    } catch (e) {
      const data = (e as { response?: { data?: { errors?: Record<string, string[]> } } }).response?.data
      if (data?.errors) setErrors(Object.fromEntries(Object.entries(data.errors).map(([k, v]) => [k, v[0]])))
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return { saving, errors, submit, setErrors }
}

/** Live totals for a loan dialog. The last totals stay on screen while new ones load; do not save while `updating`. */
export function useQuote<T>(key: unknown[], url: string, params: Record<string, string | number>, enabled: boolean) {
  // Debounce the text: a new params object on every render would restart the timer forever.
  const input = JSON.stringify(params)
  const debounced = useDebounced(input, 350)
  const query = useQuery({
    queryKey: [...key, debounced],
    queryFn: async () => (await api.get<{ data: T }>(url, { params: JSON.parse(debounced) })).data.data,
    enabled,
    retry: false,
    // Never carry totals over from another ticket.
    placeholderData: (last, lastQuery) => (lastQuery?.queryKey[1] === key[1] ? last : undefined),
  })
  return { ...query, updating: query.isFetching || input !== debounced }
}

/* ================================================================ Redemption */

type RedemptionQuote = {
  statement: Statement
  totals: { principal: string; interest: string; service_charge: string; letter_charge: string; stamp_duty: string; discount: string; payable: string }
}

export function RedemptionDialog({ ticket, open, onClose, onDone }: Common) {
  const url = `/api/v1/loans/${ticket.id}/redemption`
  const { can } = useAuth()
  const [discount, setDiscount] = useState('')
  const [cash, setCash] = useState('')
  const quote = useQuote<RedemptionQuote>(['rd-quote', ticket.id], `${url}/quote`, { discount: discount || 0 }, open)
  const { saving, errors, submit, setErrors } = useSubmit(url, ticket, onDone, 'Ticket redeemed')
  useEffect(() => { if (open) { setDiscount(''); setCash(''); setErrors({}) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const q = quote.data
  const diff = q && cash ? Number(cash) - Number(q.totals.payable) : 0
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={`Redeem — ${ticket.receipt_no}`}
      description="Closes the ticket and releases all articles to the customer."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="accent" loading={saving} disabled={!q || quote.updating} onClick={() => submit({ discount: discount || 0, cash_received: cash || null })}>Redeem & print</Button></>}
    >
      <div className="space-y-4">
        {quote.isError ? <p role="alert" className="text-sm text-destructive">{errorMessage(quote.error)}</p> : !q ? <Spinner /> : (
          <div className="rounded-lg bg-secondary/50 p-4">
            <StatementLines s={q.statement} />
            {Number(q.totals.stamp_duty) > 0 && <Line label="Stamp duty" value={formatMoney(q.totals.stamp_duty)} />}
            {Number(q.totals.discount) > 0 && <Line label="Discount" value={`− ${formatMoney(q.totals.discount)}`} tone="success" />}
            <Line label="Payable" value={formatMoney(q.totals.payable)} strong />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {can('pawn.discount') && (
            <Field label="Discount (Rs.)" error={errors.discount}>
              <Input type="number" min={0} value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </Field>
          )}
          <Field label="Cash received (Rs.)" error={errors.cash_received} hint="Leave empty if exactly the payable amount. Up to Rs. 5 difference is booked as rounding.">
            <Input type="number" min={0} value={cash} onChange={(e) => setCash(e.target.value)} placeholder={q?.totals.payable} />
          </Field>
        </div>
        {cash && diff !== 0 && (
          <p className={cn('text-sm', Math.abs(diff) < 5 ? 'text-muted-foreground' : 'text-destructive')}>
            Rounding {diff > 0 ? '+' : '−'}{formatMoney(Math.abs(diff))}{Math.abs(diff) >= 5 && ' — too large'}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/* ================================================================ Block / reverse */

export function ReasonDialog({
  open, onClose, title, description, confirmLabel, danger, onConfirm,
}: {
  open: boolean
  onClose: () => void
  title: string
  description: string
  confirmLabel: string
  danger?: boolean
  onConfirm: (reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) setReason('') }, [open])

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Back</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={saving}
            disabled={!reason.trim()}
            onClick={async () => { setSaving(true); try { await onConfirm(reason.trim()) } finally { setSaving(false) } }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Field label="Reason" required>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </Field>
    </Dialog>
  )
}
