import { CalendarDays, ChevronDown, Gem } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { InfoTip, Input } from '@/components/ui'
import { cn, formatMoney } from '@/lib/utils'
import type { SchemeFormValues } from './schemeTerms'

/* Building blocks of the scheme form. */

export type Unit = 'Rs.' | '%' | '% / month' | 'days' | 'months'

export type FieldDef = { label: string; unit: Unit; help: ReactNode; placeholder?: string }

/** Every scheme term with its label, unit and plain-language help. */
const F = {
  min_amount: {
    label: 'Smallest loan',
    unit: 'Rs.',
    help: <>The lowest loan amount this scheme may be used for.</>,
  },
  max_amount: {
    label: 'Largest loan',
    unit: 'Rs.',
    help: <>The highest loan amount this scheme may be used for. Tick <b>No upper limit</b> if there is none.</>,
  },
  max_term_months: {
    label: 'Longest term',
    unit: 'months',
    help: <>The most months a customer can choose when pawning or renewing (1 – 60).</>,
  },
  max_loan_percent: {
    label: 'Maximum loan',
    unit: '%',
    help: <>The most that can be lent, as a percentage of the articles' market value. Example: 75% of Rs. 200,000 = Rs. 150,000. A larger loan is sent for approval.</>,
  },
  rate3: {
    label: 'Monthly rate',
    unit: '% / month',
    help: <>Charged in full for every calendar month that has started. Example: a loan of 10 January redeemed on 15 February pays 2 months.</>,
  },
  service_charge: {
    label: 'Service charge',
    unit: 'Rs.',
    help: <>Fixed amount added when the ticket is redeemed or renewed. Uses the charge in force on that day, so changing it also affects old tickets.</>,
  },
  postage_charge: {
    label: 'Postage per letter',
    unit: 'Rs.',
    help: <>Added to what the customer owes for every arrears letter printed for the ticket.</>,
  },
  stamp_duty: {
    label: 'Stamp duty',
    unit: 'Rs.',
    help: <>Fixed amount added on redemption and renewal. Leave 0 if not charged.</>,
  },
  min_capital_after_part_payment: {
    label: 'Minimum balance after part payment',
    unit: 'Rs.',
    help: <>A part payment cannot bring the loan below this amount. To pay more, the customer must redeem the ticket.</>,
  },
  letter_2_days: {
    label: 'Letter 2 after letter 1',
    unit: 'days',
    help: <>Letter 2 becomes due this many days after letter 1 was actually printed. Printing late pushes the later letters back.</>,
  },
  letter_3_days: {
    label: 'Letter 3 after letter 2',
    unit: 'days',
    help: <>Letter 3 becomes due this many days after letter 2 was printed.</>,
  },
  forfeit_reminder_days: {
    label: 'Forfeit reminder after letter 3',
    unit: 'days',
    help: <>The ticket shows up for forfeit this many days after letter 3, if it is expired and nothing was paid or renewed since.</>,
  },
} satisfies Record<string, FieldDef>

export const num = (v: string | undefined) => (v === undefined || v === '' ? NaN : Number(v))
export const money = (n: number) => formatMoney(n)
export const bandText = (min: number, max: number) => `${money(min)} – ${Number.isFinite(max) ? money(max) : 'no limit'}`

export function Section({ n, icon: Icon, title, text, children }: { n: number; icon: typeof Gem; title: string; text?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-background/60 p-4">
      <header className="mb-3 flex items-start gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/12 text-xs font-bold text-primary">{n}</span>
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Icon className="size-4 text-muted-foreground" aria-hidden />{title}</h3>
          {text && <p className="text-xs text-muted-foreground">{text}</p>}
        </div>
      </header>
      {children}
    </section>
  )
}

export type Ctx = {
  form: SchemeFormValues
  set: (k: string, v: string) => void
  errors: Record<string, string>
  original?: SchemeFormValues | null
}

/** Number input with its unit, a help tooltip, error text and a "was …" marker in change mode. */
export function Term({ ctx, label, apiKey, required = true, className, disabled }: {
  ctx: Ctx
  /** Shorter visible label; the tooltip still shows the full name. */
  label?: string
  apiKey: keyof typeof F
  required?: boolean
  className?: string
  disabled?: boolean
}) {
  const d: FieldDef = F[apiKey]
  const id = `term-${apiKey}`
  const value = ctx.form[apiKey] ?? ''
  const before = ctx.original?.[apiKey]
  const changed = ctx.original != null && before !== undefined && Number(before) !== Number(value) && !(before === '' && value === '')
  const err = ctx.errors[apiKey]
  const prefix = d.unit === 'Rs.'

  return (
    <div className={cn('space-y-1 text-sm', className)}>
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="font-medium">{label ?? d.label}{required && <span className="text-destructive"> *</span>}</label>
        <InfoTip label={d.label}>{d.help}</InfoTip>
      </div>
      <div className="relative">
        {prefix && <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-xs text-muted-foreground">Rs.</span>}
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          disabled={disabled}
          value={value}
          placeholder={d.placeholder ?? '0'}
          onChange={(e) => ctx.set(apiKey, e.target.value)}
          aria-invalid={!!err}
          className={cn('tabular-nums', prefix ? 'pl-10' : '', !prefix && 'pr-20', changed && 'border-primary bg-primary/5')}
        />
        {!prefix && <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-xs text-muted-foreground">{d.unit}</span>}
      </div>
      {err ? (
        <p className="text-xs text-destructive">{err}</p>
      ) : changed ? (
        <p className="text-xs text-primary">was {d.unit === 'Rs.' ? money(Number(before)) : `${Number(before)} ${d.unit}`}</p>
      ) : null}
    </div>
  )
}

/** Arrears letters as a timeline: expiry → letter 1 → 2 → 3 → forfeit. */
export function LetterTimeline({ ctx }: { ctx: Ctx }) {
  const steps: [string, 'letter_2_days' | 'letter_3_days' | 'forfeit_reminder_days' | null][] = [
    ['Expiry date', null],
    ['Letter 1', null],
    ['Letter 2', 'letter_2_days'],
    ['Letter 3', 'letter_3_days'],
    ['Forfeit list', 'forfeit_reminder_days'],
  ]
  return (
    <ol className="grid gap-3 sm:grid-cols-5">
      {steps.map(([title, key], i) => (
        <li key={title} className="relative">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span className={cn('size-2.5 rounded-full', i === 0 ? 'bg-muted-foreground' : 'bg-primary')} />
            {title}
          </div>
          <div className="mt-1.5 pl-4">
            {key ? (
              <Term ctx={ctx} apiKey={key} label="Days after previous" />
            ) : (
              <p className="pt-1 text-xs text-muted-foreground">{i === 0 ? 'Term ends' : 'Due on the expiry date'}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function TextTerm({ label, help, required, error, children }: { label: string; help: string; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1 text-sm">
      <div className="flex items-center gap-1">
        <label htmlFor={`term-${label.toLowerCase()}`} className="font-medium">{label}{required && <span className="text-destructive"> *</span>}</label>
        <InfoTip label={label}>{help}</InfoTip>
      </div>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

export function EffectiveDate({ ctx, hint }: { ctx: Ctx; hint?: string }) {
  const [maxDate] = useState(() => new Date().toISOString().slice(0, 10))
  return (
    <div className="space-y-1 text-sm">
      <div className="flex items-center gap-1">
        <label htmlFor="term-effective" className="flex items-center gap-1 font-medium"><CalendarDays className="size-3.5 text-muted-foreground" aria-hidden />Starts on</label>
        <InfoTip label="Starts on">The date these terms apply from. Today or an earlier date — future dates are not allowed; make the change on the day it applies.</InfoTip>
      </div>
      <Input id="term-effective" type="date" max={maxDate} value={ctx.form.effective_from ?? ''} onChange={(e) => ctx.set('effective_from', e.target.value)} aria-invalid={!!ctx.errors.effective_from} />
      {ctx.errors.effective_from ? <p className="text-xs text-destructive">{ctx.errors.effective_from}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

/** Rarely changed terms, closed at first with their values in one line. Opens by itself when one of them has an error. */
export function MoreOptions({ summary, hasError, children }: { summary: ReactNode; hasError: boolean; children: ReactNode }) {
  const [wanted, setWanted] = useState(false)
  const open = wanted || hasError
  return (
    <section className="rounded-xl border bg-background/60">
      <button type="button" aria-expanded={open} onClick={() => setWanted(!open)} className="flex w-full items-start gap-3 rounded-xl p-4 text-left hover:bg-secondary/50">
        <ChevronDown className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
        <span className="min-w-0">
          <span className="block text-sm font-semibold">More options</span>
          <span className="block text-xs text-muted-foreground">{summary}</span>
        </span>
      </button>
      {open && <div className="space-y-5 border-t p-4">{children}</div>}
    </section>
  )
}

const rs = (v: string | undefined) => `Rs. ${Number(v || 0).toLocaleString()}`

/** One-line text of the charges and letter days on the form. */
export const chargesSummary = (f: SchemeFormValues) =>
  `Service charge ${rs(f.service_charge)} · postage ${rs(f.postage_charge)} · stamp duty ${rs(f.stamp_duty)} · letters after ${f.letter_2_days || 0} / ${f.letter_3_days || 0} days, forfeit list after ${f.forfeit_reminder_days || 0}`

const CHARGE_KEYS = ['service_charge', 'postage_charge', 'stamp_duty', 'min_capital_after_part_payment', 'letter_2_days', 'letter_3_days', 'forfeit_reminder_days']
export const hasChargeError = (errors: Record<string, string>) => CHARGE_KEYS.some((k) => errors[k])

export function ChargesAndLetters({ ctx }: { ctx: Ctx }) {
  return (
    <>
      <div>
        <h4 className="mb-2 text-sm font-semibold">Charges <span className="font-normal text-muted-foreground">added on top of interest</span></h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Term ctx={ctx} apiKey="service_charge" />
          <Term ctx={ctx} apiKey="postage_charge" />
          <Term ctx={ctx} apiKey="stamp_duty" />
          <Term ctx={ctx} apiKey="min_capital_after_part_payment" />
        </div>
      </div>
      <div>
        <h4 className="mb-2 text-sm font-semibold">Reminder letters <span className="font-normal text-muted-foreground">for overdue tickets</span></h4>
        <LetterTimeline ctx={ctx} />
      </div>
    </>
  )
}
