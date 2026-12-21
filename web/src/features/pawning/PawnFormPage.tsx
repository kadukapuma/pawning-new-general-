import { Check, Circle, Gem, Plus, Scale, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, Card, InfoTip, Input, PageHeader, Select, Spinner, Textarea } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { useDebounced, useLookups } from '@/lib/hooks'
import { rateText } from '@/lib/interest'
import type { Customer } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'
import { CustomerPicker } from './CustomerPicker'
import { DayNotOpenNotice } from './dayOpening'
import { LoanDetails, longDate } from './LoanDetails'
import { selectScheme } from './schemeSelection'
import { SchemePicker, useSchemes } from './schemePicker'
import type { ApprovalNeeded, LoanQuote, PawnTicket } from './types'

type Row = {
  key: number
  category_id: string
  article_type_id: string
  karat_id: string
  condition_id: string
  description: string
  quantity: string
  gross_weight: string
  net_weight: string
  density_reading: string
}

let rowKey = 1
const newRow = (): Row => ({
  key: rowKey++, category_id: '', article_type_id: '', karat_id: '', condition_id: '', description: '',
  quantity: '1', gross_weight: '', net_weight: '', density_reading: '',
})

const rowComplete = (r: Row) => r.category_id && r.karat_id && Number(r.gross_weight) > 0 && Number(r.net_weight) > 0

function toItem(r: Row) {
  return {
    category_id: Number(r.category_id),
    article_type_id: r.article_type_id ? Number(r.article_type_id) : null,
    karat_id: Number(r.karat_id),
    condition_id: r.condition_id ? Number(r.condition_id) : null,
    description: r.description || null,
    quantity: Number(r.quantity) || 1,
    gross_weight: r.gross_weight,
    net_weight: r.net_weight,
    density_reading: r.density_reading === '' ? null : r.density_reading,
  }
}

/* ================================================================ layout bits */

/** Numbered form section; the number turns into a tick once the step is complete. */
function Step({ n, title, done, action, children }: { n: number; title: string; done?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-3">
        <span
          className={cn(
            'grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold',
            done ? 'bg-primary text-primary-foreground' : 'border border-border bg-popover text-muted-foreground',
          )}
        >
          {done ? <Check className="size-3.5" /> : n}
        </span>
        <h2 className="text-[15px] font-medium tracking-tight">{title}</h2>
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  )
}

/** Compact label + control used inside article cards. */
function Mini({ label, required, error, tip, className, children }: { label: string; required?: boolean; error?: string; tip?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn('min-w-0 space-y-1', className)}>
      <span className="flex items-center gap-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
        {required && <span className="text-destructive">*</span>}
        {tip}
      </span>
      {children}
      {error && <span className="block text-xs text-destructive">{error}</span>}
    </div>
  )
}

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right tabular-nums">{children}</span>
    </div>
  )
}

/* ================================================================ page */

/**
 * New pawn (mode "new") or opening ticket carried over from the old system
 * (mode "opening"). All money is calculated by the API; this screen only
 * shows the quote and sends the inputs.
 */
export function PawnFormPage({ mode }: { mode: 'new' | 'opening' }) {
  const opening = mode === 'opening'
  const { can } = useAuth()
  const schemes = useSchemes()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { data: lookups } = useLookups()
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [rows, setRows] = useState<Row[]>([newRow()])
  const [amount, setAmount] = useState('')
  const [chosenMonths, setMonths] = useState('')
  const [pawnDate, setPawnDate] = useState('')
  const [legacyNo, setLegacyNo] = useState('')
  const [remarks, setRemarks] = useState('')
  const [chosenScheme, setSchemeId] = useState('')
  const [monthsPaid, setMonthsPaid] = useState('')
  const [result, setResult] = useState<{ input: string; quote: LoanQuote } | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [quoting, setQuoting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const complete = rows.filter(rowComplete)
  const isSilver = complete.some((r) =>
    lookups?.karats.find((k) => k.id === Number(r.karat_id))?.metal === 'silver'
    || lookups?.article_categories.find((c) => c.id === Number(r.category_id))?.metal === 'silver',
  )
  const { eligible, automatic, selected } = selectScheme(complete.length ? schemes : [], isSilver, amount, chosenScheme, opening)
  const schemeId = selected ? String(selected.id) : ''
  const version = selected?.current_version
  const maxTerm = version?.max_term_months ?? 0
  const months = opening ? chosenMonths : maxTerm ? String(Math.min(Number(chosenMonths) || maxTerm, maxTerm)) : ''
  const quoteNow = JSON.stringify({
    items: complete.map(toItem), amount: amount || null, ...(!opening && { months: months ? Number(months) : null }),
    scheme_id: schemeId ? Number(schemeId) : null,
  })
  const quoteInput = useDebounced(quoteNow, 400)
  const quote = result?.input === quoteNow ? result.quote : null

  useEffect(() => {
    const body = JSON.parse(quoteInput) as { items: unknown[]; amount: string | null }
    if (body.items.length === 0) {
      setResult(null)
      setQuoting(false)
      setQuoteError(null)
      return
    }
    let cancelled = false
    setQuoting(true)
    api
      .post<{ data: LoanQuote }>('/api/v1/loans/quote', body)
      .then((r) => {
        if (cancelled) return
        setResult({ input: quoteInput, quote: r.data.data })
        setQuoteError(null)
      })
      .catch((e) => !cancelled && setQuoteError(errorMessage(e)))
      .finally(() => !cancelled && setQuoting(false))
    return () => {
      cancelled = true
    }
  }, [quoteInput])

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const typesFor = (categoryId: string) => (lookups?.article_types ?? []).filter((t) => String(t.category_id) === categoryId)

  // Above the maximum or the staff limit is allowed, but a second person must approve. Opening tickets were lent long ago.
  const approvalReasons = opening ? [] : (quote?.approval_reasons ?? [])
  const maxLoan = quote?.max_loan
  const articlesDone = complete.length === rows.length
  const loanDone = !!schemeId && Number(amount) > 0 && Number(months) > 0 && (!opening || (!!pawnDate && !!legacyNo))
  // Opening tickets started in the past, so a preview from today would be wrong.
  const preview = opening ? null : (quote?.preview ?? null)
  const previewDue = preview?.schedule.find((r) => r.is_due_date)
  const canSubmit = customer && articlesDone && loanDone && !quoting && !quoteError && quote?.is_silver === isSilver && !!quote.rate_range && (opening || !!preview)

  const submit = async () => {
    setSaving(true)
    setErrors({})
    try {
      const body = opening
        ? { customer_id: customer!.id, items: rows.map(toItem), principal: amount, scheme_id: Number(schemeId), months: Number(months), pawn_date: pawnDate, interest_months_paid: monthsPaid === '' ? 0 : Number(monthsPaid), legacy_receipt_no: legacyNo, remarks: remarks || null }
        : { customer_id: customer!.id, items: rows.map(toItem), amount, scheme_id: Number(schemeId), months: Number(months), remarks: remarks || null }
      const url = opening ? '/api/v1/pawn-tickets/opening' : '/api/v1/loans'
      const r = await api.post<{ data: PawnTicket & ApprovalNeeded }>(url, body)
      if (r.data.data.approval) {
        toast.info('Sent for approval. No money is paid until it is approved.')
        navigate('/pawning/approvals')
        return
      }
      toast.success(`Ticket ${r.data.data.receipt_no} saved`)
      navigate(`/pawning/tickets/${r.data.data.id}${opening ? '' : '?print=1'}`)
    } catch (e) {
      const data = (e as { response?: { data?: { errors?: Record<string, string[]> } } }).response?.data
      if (data?.errors) setErrors(Object.fromEntries(Object.entries(data.errors).map(([k, v]) => [k, v[0]])))
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  // An old loan may have had a longer term than the scheme allows now.
  const monthOptions = Array.from({ length: opening ? Math.max(12, maxTerm) : maxTerm }, (_, i) => i + 1)

  // Share of the market value being lent (display only; the API enforces the limit).
  const ltv = Number(quote?.market_value) > 0 && Number(amount) > 0 ? (Number(amount) / Number(quote?.market_value)) * 100 : 0

  const checklist: { label: string; ok: boolean }[] = [
    { label: 'Customer selected', ok: !!customer },
    { label: 'All articles complete', ok: articlesDone },
    { label: 'Scheme chosen', ok: !!schemeId },
    { label: opening ? 'Outstanding capital entered' : 'Loan amount entered', ok: Number(amount) > 0 },
    { label: 'Term chosen', ok: Number(months) > 0 },
    ...(opening ? [{ label: 'Pawn date & old receipt no.', ok: !!pawnDate && !!legacyNo }] : []),
  ]

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader
        title={opening ? 'Opening ticket' : 'New pawn'}
        description={
          opening
            ? 'Enter a loan that was given before this system (paper / old system). The ledger records it against the head-office account, not today\'s cash.'
            : 'Values use today\'s market rates. Enter the loan amount to match a scheme and its rate. Loans above the maximum need approval.'
        }
      />
      <DayNotOpenNotice />
      {lookups && schemes.length === 0 && (
        <p role="alert" className="mb-5 rounded-xl bg-warning/15 px-4 py-3 text-sm">
          This branch needs a loan rate before it can give loans.{' '}
          {can('schemes.manage') ? <Link to="/masters/loan-rates" className="font-medium underline">Set up loan rates</Link> : 'Ask a manager to set one up in Masters → Loan Rates.'}
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* ---------------------------------------------------------------- form */}
        <div className="min-w-0 space-y-7">
          <Step n={1} title="Customer" done={!!customer}>
            <CustomerPicker value={customer} onChange={setCustomer} initialCustomerId={params.get('customer')} />
            {errors.customer_id && <p className="text-sm text-destructive">{errors.customer_id}</p>}
          </Step>

          <Step
            n={2}
            title={`Articles${rows.length > 1 ? ` (${rows.length})` : ''}`}
            done={articlesDone}
            action={
              <Button size="sm" variant="secondary" onClick={() => setRows((r) => [...r, newRow()])}>
                <Plus className="size-4" /> Add article
              </Button>
            }
          >
            <div className="space-y-3">
              {rows.map((r, idx) => {
                const qIdx = complete.indexOf(r)
                const quoted = qIdx >= 0 ? quote?.items[qIdx] : undefined
                const value = quoted?.market_value
                const err = (f: string) => errors[`items.${idx}.${f}`]
                const netOverGross = Number(r.net_weight) > 0 && Number(r.gross_weight) > 0 && Number(r.net_weight) > Number(r.gross_weight)
                const isDone = !!rowComplete(r)
                return (
                  <Card key={r.key} className="p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <span className={cn('grid size-6 place-items-center rounded-md text-[11px] font-semibold', isDone ? 'bg-primary/15 text-primary' : 'bg-secondary text-muted-foreground')}>
                        {idx + 1}
                      </span>
                      <span className="min-w-0 truncate text-sm font-medium">
                        {lookups?.article_categories.find((c) => String(c.id) === r.category_id)?.name ?? 'New article'}
                        {r.article_type_id && (
                          <span className="font-normal text-muted-foreground"> · {typesFor(r.category_id).find((t) => String(t.id) === r.article_type_id)?.name}</span>
                        )}
                      </span>
                      <span className="ml-auto text-sm whitespace-nowrap tabular-nums">
                        {value ? (
                          <span className="rounded-full bg-primary/10 px-2.5 py-1 font-medium text-primary">{formatMoney(value)}</span>
                        ) : (
                          <span className="text-xs text-muted-foreground">{isDone ? 'Valuing…' : 'Not valued yet'}</span>
                        )}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="size-8 px-0 text-muted-foreground hover:text-destructive"
                        onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : rs))}
                        aria-label="Remove article"
                        title="Remove article"
                        disabled={rows.length === 1}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                      <Mini label="Category" required error={err('category_id')}>
                        <Select value={r.category_id} onChange={(e) => update(r.key, { category_id: e.target.value, article_type_id: '' })} aria-invalid={!!err('category_id')}>
                          <option value="">Select…</option>
                          {lookups?.article_categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Select>
                      </Mini>
                      <Mini label="Article">
                        <Select value={r.article_type_id} onChange={(e) => update(r.key, { article_type_id: e.target.value })} disabled={!r.category_id}>
                          <option value="">—</option>
                          {typesFor(r.category_id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </Select>
                      </Mini>
                      <Mini label="Karat" required error={err('karat_id')}>
                        <Select value={r.karat_id} onChange={(e) => update(r.key, { karat_id: e.target.value })} aria-invalid={!!err('karat_id')}>
                          <option value="">Select…</option>
                          {lookups?.karats.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                        </Select>
                      </Mini>
                      <Mini label="Condition">
                        <Select value={r.condition_id} onChange={(e) => update(r.key, { condition_id: e.target.value })}>
                          <option value="">—</option>
                          {lookups?.article_conditions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Select>
                      </Mini>

                      <Mini label="Qty">
                        <Input type="number" min={1} value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value })} />
                      </Mini>
                      <Mini label="Gross (g)" required>
                        <Input type="number" min={0} step="0.001" inputMode="decimal" value={r.gross_weight} onChange={(e) => update(r.key, { gross_weight: e.target.value })} />
                      </Mini>
                      <Mini label="Net (g)" required error={err('net_weight') ?? (netOverGross ? 'More than gross weight.' : undefined)}>
                        <Input type="number" min={0} step="0.001" inputMode="decimal" value={r.net_weight} onChange={(e) => update(r.key, { net_weight: e.target.value })} aria-invalid={!!err('net_weight') || netOverGross} />
                      </Mini>
                      <Mini
                        label="Density"
                        error={err('density_reading')}
                        tip={
                          <InfoTip label="Density meter reading">
                            The reading shown on the density meter when this item is tested. Optional — it is saved on the ticket for the record and does not change the value.
                          </InfoTip>
                        }
                      >
                        <Input
                          type="number"
                          min={0}
                          step="0.001"
                          inputMode="decimal"
                          placeholder="Optional"
                          aria-label="Density meter reading"
                          value={r.density_reading}
                          onChange={(e) => update(r.key, { density_reading: e.target.value })}
                          aria-invalid={!!err('density_reading')}
                        />
                      </Mini>
                    </div>
                  </Card>
                )
              })}
            </div>
            {quoteError && <p className="text-sm text-destructive">{quoteError}</p>}
          </Step>

          <Step n={3} title="Loan" done={loanDone}>
            <Card className="space-y-5 p-5">
              <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                {/* Amount */}
                <div className="space-y-1.5">
                  <label htmlFor="loan-amount" className="text-sm font-medium">
                    {opening ? 'Outstanding capital' : 'Loan amount'} <span className="text-destructive">*</span>
                  </label>
                  <div className="flex h-14 items-center rounded-xl border bg-popover/80 px-4 transition focus-within:border-ring focus-within:ring-4 focus-within:ring-ring/15">
                    <span className="mr-2 text-sm text-muted-foreground">Rs.</span>
                    <input
                      id="loan-amount"
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      aria-invalid={!!(errors.amount || errors.principal)}
                      placeholder="0"
                      className="w-full min-w-0 bg-transparent text-2xl font-light tabular-nums outline-none"
                    />
                  </div>
                  {errors.amount || errors.principal ? (
                    <p className="text-xs text-destructive">{errors.amount || errors.principal}</p>
                  ) : opening ? (
                    <p className="text-xs text-muted-foreground">What the customer still owes, without interest.</p>
                  ) : maxLoan ? (
                    <button type="button" onClick={() => setAmount(String(Math.floor(Number(maxLoan))))} className="text-xs font-medium text-primary hover:underline">
                      Use maximum · {formatMoney(maxLoan)}
                    </button>
                  ) : (
                    <p className="text-xs text-muted-foreground">{!complete.length ? 'Add an article to see how much can be lent.' : schemeId ? 'Checking the loan amount…' : 'Choose a matching scheme to see the maximum.'}</p>
                  )}
                </div>

                {/* Term */}
                <div className="space-y-1.5">
                  <span className="text-sm font-medium">
                    Term (months) <span className="text-destructive">*</span>
                  </span>
                  <Select value={months} onChange={(e) => setMonths(e.target.value)} disabled={!opening && maxTerm === 0} className="h-14 rounded-xl">
                    <option value="">{opening || maxTerm > 0 ? 'Select…' : 'Choose a scheme first'}</option>
                    {monthOptions.map((m) => <option key={m} value={m}>{m} month{m > 1 ? 's' : ''}</option>)}
                  </Select>
                  {errors.months && <p className="text-xs text-destructive">{errors.months}</p>}
                </div>
              </div>

              {complete.length > 0 ? (
                <SchemePicker
                  schemes={eligible}
                  isSilver={isSilver}
                  automatic={automatic}
                  value={schemeId}
                  error={errors.scheme_id || (schemeId && quote && Number(amount) > 0 && !quote.rate_range ? 'This scheme does not cover the entered amount.' : undefined)}
                  onChange={setSchemeId}
                />
              ) : (
                <p className="text-sm text-muted-foreground">Complete an article to see matching schemes.</p>
              )}

              {opening && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <Mini label="Original pawn date" required error={errors.pawn_date}>
                    <Input type="date" value={pawnDate} onChange={(e) => setPawnDate(e.target.value)} max={new Date().toISOString().slice(0, 10)} />
                  </Mini>
                  <Mini label="Old receipt number" required error={errors.legacy_receipt_no}>
                    <Input value={legacyNo} onChange={(e) => setLegacyNo(e.target.value)} />
                  </Mini>
                  <Mini
                    label="Months of interest already paid"
                    error={errors.interest_months_paid}
                    tip={<InfoTip label="Months of interest already paid">Counted from the original pawn date. Interest is charged for every month that has started since then, minus these months. Enter 0 if no interest was paid.</InfoTip>}
                  >
                    <Input type="number" min={0} step={1} inputMode="numeric" placeholder="0" aria-label="Months of interest already paid" value={monthsPaid} onChange={(e) => setMonthsPaid(e.target.value)} aria-invalid={!!errors.interest_months_paid} />
                  </Mini>
                </div>
              )}

              <Mini label="Remarks" error={errors.remarks}>
                <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} className="min-h-16" placeholder="Optional note printed on the ticket record" />
              </Mini>
            </Card>
          </Step>

          {!opening && (
            <Step n={4} title="Loan details" done={!!preview}>
              {preview && Number(amount) > 0 && Number(months) > 0 ? (
                <LoanDetails preview={preview} stale={quoting || quoteNow !== quoteInput} />
              ) : (
                <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">Enter the articles, loan amount and term to see the interest, dates and amounts to pay.</p>
              )}
            </Step>
          )}
        </div>

        {/* ---------------------------------------------------------------- summary */}
        <aside className="lg:sticky lg:top-20">
          <Card className="overflow-hidden">
            <div className="border-b border-[var(--glass-edge)] p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{maxLoan && !opening ? 'Maximum loan' : 'Market value'}</span>
                {quoting && <Spinner className="size-3.5" />}
              </div>
              {quote ? (
                <>
                  <p className="mt-1 text-3xl font-light tracking-tight tabular-nums">{formatMoney(maxLoan && !opening ? maxLoan : quote.market_value)}</p>
                  {!opening && <p className="text-xs text-muted-foreground">{maxLoan ? `${Number(quote.max_loan_percent)}% of market value` : 'Choose a scheme to see the maximum loan'}</p>}
                </>
              ) : (
                <div className="mt-2 flex items-center gap-3 text-sm text-muted-foreground">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary">
                    <Gem className="size-4" />
                  </span>
                  Complete an article to see its value.
                </div>
              )}
            </div>

            {quote && (
              <div className="space-y-2.5 border-b border-[var(--glass-edge)] p-5">
                <SummaryRow label="Market value">{formatMoney(quote.market_value)}</SummaryRow>
                <SummaryRow label="Net weight">
                  <span className="inline-flex items-center gap-1.5">
                    <Scale className="size-3.5 text-muted-foreground" />
                    {Number(quote.net_weight).toFixed(3)} g
                  </span>
                </SummaryRow>
                {preview && previewDue && Number(amount) > 0 && (
                  <>
                    <SummaryRow label="Due date">{longDate(preview.due_date)}</SummaryRow>
                    <SummaryRow label="Interest to due date">{formatMoney(previewDue.interest)}</SummaryRow>
                    <SummaryRow label="To redeem on due date"><b className="font-medium">{formatMoney(previewDue.total)}</b></SummaryRow>
                  </>
                )}
                {quote.monthly_rate && version && <SummaryRow label="Interest">{rateText(version, quote.monthly_rate, amount)}</SummaryRow>}
              </div>
            )}

            <div className="space-y-4 p-5">
              <div>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-muted-foreground">{opening ? 'Capital' : 'Loan'}</span>
                  <span className={"text-xl font-medium tabular-nums"}>{Number(amount) > 0 ? formatMoney(amount) : '—'}</span>
                </div>
                {Number(months) > 0 && <p className="text-right text-xs text-muted-foreground">for {months} month{Number(months) > 1 ? 's' : ''}</p>}
                {quote && Number(amount) > 0 && (
                  <div className="mt-3">
                    <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                      <div className={cn('h-full rounded-full transition-all', ltv > 90 ? 'bg-warning' : 'bg-primary')} style={{ width: `${Math.min(100, ltv)}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">{ltv.toFixed(0)}% of market value</p>
                  </div>
                )}
              </div>

              {!canSubmit && (
                <ul className="space-y-1.5 text-xs">
                  {checklist.map((c) => (
                    <li key={c.label} className={cn('flex items-center gap-2', c.ok ? 'text-muted-foreground line-through decoration-muted-foreground/40' : 'text-foreground')}>
                      {c.ok ? <Check className="size-3.5 text-primary" /> : <Circle className="size-3.5 text-muted-foreground" />}
                      {c.label}
                    </li>
                  ))}
                </ul>
              )}

              {approvalReasons.length > 0 && (
                <div className="rounded-xl bg-warning/15 p-3 text-sm">
                  {approvalReasons.map((r) => <p key={r}>{r}.</p>)}
                  <p className="text-muted-foreground">A second person must approve before the money is paid.</p>
                </div>
              )}

              <Button variant="primary" className="h-12 w-full text-[15px]" disabled={!canSubmit} loading={saving} onClick={submit}>
                {opening ? 'Save opening ticket' : approvalReasons.length > 0 ? 'Send for approval' : 'Save pawn & print'}
              </Button>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  )
}
