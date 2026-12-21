import { CircleAlert, CircleCheck, Coins, Gem, Landmark, Percent, Scale } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { InfoTip, Input } from '@/components/ui'
import type { Scheme } from '@/lib/types'
import { cn } from '@/lib/utils'
import {
  BandBar, ChargesAndLetters, EffectiveDate, MoreOptions, Section, Term, TextTerm, bandText, chargesSummary, hasChargeError, money, num,
  type Band, type Ctx,
} from './schemeFormParts'
import { TERM_KEYS, type SchemeFormValues } from './schemeTerms'

type Method = Exclude<Scheme['interest_method'], 'started_month'>

const METHODS: { value: Method; title: string; icon: typeof Gem; text: string }[] = [
  { value: 'tiered', title: 'Gold — tiered', icon: Gem, text: 'Low flat rates for early redemption, then a monthly rate. Picked by loan amount (like A, B, C).' },
  { value: 'monthly_penalty', title: 'Gold — monthly + penalty', icon: Scale, text: 'A rate for every started month, plus a penalty once the valid period is over.' },
  { value: 'silver', title: 'Silver', icon: Coins, text: 'One monthly rate. Used for all silver items; the ticket expires after the valid period.' },
]

/* ------------------------------------------------------------------ maths (mirror of InterestCalculator) */

function interestFor(method: Method, f: SchemeFormValues, principal: number, days: number): number {
  const pct = (rate: number) => (principal * rate) / 100
  const monthly = (rate: number) => {
    const md = num(f.period3_days) > 0 ? num(f.period3_days) : 30
    if (days <= md) return pct(rate)
    return pct(rate * Math.floor(days / md) + (rate / md) * (days % md))
  }
  if (method === 'silver') return monthly(num(f.rate1) || 0)
  if (method === 'monthly_penalty') {
    const md = num(f.period3_days) > 0 ? num(f.period3_days) : 30
    let total = pct(num(f.rate2) || 0) * Math.ceil(days / md)
    const valid = num(f.valid_days) || 0
    if (valid > 0 && days > valid) total += pct(num(f.penalty_rate_monthly) || 0) * Math.ceil((days - valid) / md)
    return total
  }
  if (days <= (num(f.period1_days) || 0)) return pct(num(f.rate1) || 0)
  if (days <= (num(f.period2_days) || 0)) return pct(num(f.rate2) || 0)
  return monthly(num(f.rate3) || 0)
}

/** Rows of the interest preview: key days for the chosen kind. */
function previewRows(method: Method, f: SchemeFormValues, principal: number): { label: string; interest: number }[] {
  const days = method === 'tiered'
    ? [num(f.period1_days), num(f.period2_days), 30, 60, 90, 180]
    : [15, 30, 31, 60, 90, 180]
  return [...new Set(days.filter((d) => d > 0))].sort((a, b) => a - b)
    .map((d) => ({ label: `day ${d}`, interest: interestFor(method, f, principal, d) }))
}

/** Gold schemes are picked by loan amount, so their bands may not overlap. */
const usesBands = (method: Scheme['interest_method']) => method === 'tiered' || method === 'monthly_penalty'

/** Problems we can spot before saving (the server checks the same rules). */
function findProblems(method: Method, f: SchemeFormValues, others: Band[]) {
  const p: { field: string; text: ReactNode }[] = []
  const min = num(f.min_amount)
  const max = f.no_limit === '1' ? Infinity : num(f.max_amount)
  if (Number.isFinite(min) && Number.isFinite(max) && max < min) p.push({ field: 'max_amount', text: 'The largest loan is smaller than the smallest loan.' })
  if (usesBands(method) && Number.isFinite(min) && !Number.isNaN(max)) {
    for (const o of others) {
      if (min <= o.max && o.min <= max) {
        p.push({ field: 'min_amount', text: <>Loan band overlaps scheme <b>{o.code}</b> ({bandText(o.min, o.max)}).</> })
      }
    }
  }
  if (method === 'tiered') {
    const [a, b, c] = [num(f.period1_days), num(f.period2_days), num(f.period3_days)]
    if (a > b || b > c) p.push({ field: 'period2_days', text: 'Tier days must go up: first tier ≤ second tier ≤ days in a month.' })
  }
  return p
}

/** Schemes picked from the loan amount (A, B, C) and silver. */
export function SameTicketSchemeForm({
  mode,
  form,
  setForm,
  errors,
  schemes,
  self,
  original,
}: {
  mode: 'create' | 'change'
  form: SchemeFormValues
  setForm: React.Dispatch<React.SetStateAction<SchemeFormValues>>
  errors: Record<string, string>
  schemes: Scheme[]
  self?: Scheme | null
  original?: SchemeFormValues | null
}) {
  const method = (form.interest_method ?? self?.interest_method ?? 'tiered') as Method
  const [example, setExample] = useState('')
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }))

  const others: Band[] = useMemo(
    () =>
      schemes
        .filter((s) => s.id !== self?.id && s.is_active && s.metal === 'gold' && usesBands(s.interest_method) && s.current_version)
        .map((s) => ({
          code: s.code,
          min: Number(s.current_version!.min_amount),
          max: s.current_version!.max_amount === null ? Infinity : Number(s.current_version!.max_amount),
        }))
        .sort((a, b) => a.min - b.min),
    [schemes, self],
  )
  const problems = findProblems(method, form, others)
  const ctx: Ctx = { form, set, errors, original, warn: new Set(problems.map((p) => p.field)) }

  const min = num(form.min_amount)
  const max = form.no_limit === '1' ? Infinity : num(form.max_amount)
  const examplePrincipal = num(example) > 0 ? num(example) : suggestExample(min, max)

  const code = form.code?.toUpperCase() ?? self?.code ?? ''
  const changedCount = original ? TERM_KEYS.filter((k) => original[k] !== undefined && Number(original[k]) !== Number(form[k] ?? '')).length + (original.no_limit !== form.no_limit ? 1 : 0) : 0

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        {mode === 'create' && (
          <Section n={1} icon={Landmark} title="What kind of scheme?" text="This cannot be changed later.">
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Interest method">
              {METHODS.map((m) => {
                const on = method === m.value
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set('interest_method', m.value)}
                    className={cn(
                      'rounded-lg border p-3 text-left transition',
                      on ? 'border-primary bg-primary/8 ring-1 ring-primary' : 'hover:bg-secondary',
                    )}
                  >
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <m.icon className={cn('size-4', on ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
                      {m.title}
                      {on && <CircleCheck className="ml-auto size-4 text-primary" aria-hidden />}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{m.text}</p>
                  </button>
                )
              })}
            </div>
            {errors.interest_method && <p className="mt-1 text-xs text-destructive">{errors.interest_method}</p>}

            <div className="mt-4 grid gap-3 sm:grid-cols-[120px_minmax(0,1fr)_170px]">
              <TextTerm label="Code" required help="Short code printed on tickets and used in reports, e.g. A, B, D. Letters, numbers, - and _ only. Cannot be changed later." error={errors.code}>
                <Input id="term-code" value={form.code ?? ''} maxLength={20} placeholder="D" className="uppercase" onChange={(e) => set('code', e.target.value.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase())} />
              </TextTerm>
              <TextTerm label="Name" required help="The name staff see when choosing or reading tickets, e.g. “Type D – monthly”." error={errors.name}>
                <Input id="term-name" value={form.name ?? ''} maxLength={60} placeholder={code ? `Type ${code}` : 'Type D'} onChange={(e) => set('name', e.target.value)} />
              </TextTerm>
              <EffectiveDate ctx={ctx} />
            </div>
          </Section>
        )}

        {mode === 'change' && (
          <div className="flex flex-wrap items-end gap-4 rounded-xl border bg-background/60 p-4">
            <EffectiveDate ctx={ctx} hint="Today or earlier, not before the current version." />
            <p className="max-w-md text-xs text-muted-foreground">
              Saving creates a new version from this date. Tickets already issued keep their interest terms; service charge and postage follow the version in force on the day.
            </p>
          </div>
        )}

        <Section
          n={mode === 'create' ? 2 : 1}
          icon={Coins}
          title={method === 'silver' ? 'Term' : 'Loan amount & term'}
          text={SIZE_INTRO[method]}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {method !== 'silver' && (
              <>
                <Term ctx={ctx} apiKey="min_amount" />
                <div className="space-y-1">
                  <Term ctx={ctx} apiKey="max_amount" required={false} disabled={form.no_limit === '1'} />
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={form.no_limit === '1'} onChange={(e) => set('no_limit', e.target.checked ? '1' : '0')} />
                    No upper limit
                  </label>
                </div>
              </>
            )}
            <Term ctx={ctx} apiKey="max_term_months" />
            {(method === 'silver' || method === 'monthly_penalty') && <Term ctx={ctx} apiKey="valid_days" />}
          </div>
          {usesBands(method) && <BandBar others={others} min={min} max={max} code={code} />}
        </Section>

        <Section n={mode === 'create' ? 3 : 2} icon={Percent} title="Interest" text={INTEREST_INTRO[method]}>
          {method === 'tiered' && (
            <div className="space-y-3">
              <TierRow step="1" text="Redeemed early — flat rate, charged once">
                <Term ctx={ctx} apiKey="period1_days" />
                <Term ctx={ctx} apiKey="rate1" />
              </TierRow>
              <TierRow step="2" text="Redeemed a bit later — flat rate, charged once">
                <Term ctx={ctx} apiKey="period2_days" />
                <Term ctx={ctx} apiKey="rate2" />
              </TierRow>
              <TierRow step="3" text="After that — monthly rate">
                <Term ctx={ctx} apiKey="rate3" />
                <Term ctx={ctx} apiKey="period3_days" />
              </TierRow>
            </div>
          )}
          {method === 'silver' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Term ctx={ctx} apiKey="rate1" name="silver_rate" />
              <Term ctx={ctx} apiKey="period3_days" />
            </div>
          )}
          {method === 'monthly_penalty' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Term ctx={ctx} apiKey="rate2" name="monthly_rate" />
              <Term ctx={ctx} apiKey="penalty_rate_monthly" />
              <Term ctx={ctx} apiKey="period3_days" />
            </div>
          )}
        </Section>

        <MoreOptions summary={chargesSummary(form)} hasError={hasChargeError(errors)}>
          <ChargesAndLetters ctx={ctx} />
        </MoreOptions>
      </div>

      {/* Live summary */}
      <aside className="space-y-3 lg:sticky lg:top-0 lg:self-start">
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-lg bg-accent text-sm font-bold text-accent-foreground">{code || '?'}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{form.name || self?.name || 'New scheme'}</p>
              <p className="text-xs text-muted-foreground">{METHODS.find((m) => m.value === method)?.title}</p>
            </div>
          </div>
          {method !== 'silver' && (
            <p className="mt-3 text-xs text-muted-foreground">
              Loans <span className="font-medium text-foreground tabular-nums">{Number.isFinite(min) ? bandText(min, max) : '—'}</span>
            </p>
          )}
          {mode === 'change' && (
            <p className="mt-2 text-xs">
              {changedCount ? <span className="font-medium text-primary">{changedCount} value{changedCount === 1 ? '' : 's'} changed</span> : <span className="text-muted-foreground">No changes yet</span>}
            </p>
          )}
        </div>

        <div className="rounded-xl border bg-card p-4">
          <div className="mb-2 flex items-center gap-1">
            <h4 className="text-sm font-semibold">Interest preview</h4>
            <InfoTip label="Interest preview">An estimate using the rates on this form, before service charge, postage and stamp duty. The ticket screens show the exact amount.</InfoTip>
          </div>
          <label className="mb-2 block text-xs text-muted-foreground" htmlFor="example-loan">For a loan of</label>
          <div className="relative mb-3">
            <span className="pointer-events-none absolute inset-y-0 left-3 grid place-items-center text-xs text-muted-foreground">Rs.</span>
            <Input id="example-loan" type="number" min={1} className="pl-10 tabular-nums" value={example} placeholder={String(examplePrincipal)} onChange={(e) => setExample(e.target.value)} />
          </div>
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="text-muted-foreground"><th className="pb-1 text-left font-medium">Redeemed on</th><th className="pb-1 text-right font-medium">Interest</th></tr>
            </thead>
            <tbody>
              {previewRows(method, form, examplePrincipal).map((r) => (
                <tr key={r.label} className="border-t">
                  <td className="py-1.5">{r.label}</td>
                  <td className="py-1.5 text-right font-medium">{money(r.interest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={cn('rounded-xl border p-4 text-xs', problems.length ? 'border-destructive/40 bg-destructive/5' : 'bg-card')} aria-live="polite">
          {problems.length ? (
            <ul className="space-y-2">
              {problems.map((p, i) => (
                <li key={i} className="flex gap-2 text-destructive"><CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />{p.text}</li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground"><CircleCheck className="size-3.5 text-success" aria-hidden />No problems found so far.</p>
          )}
          {method !== 'silver' && problems.some((p) => p.field === 'min_amount') && <FreeRangeHint others={others} />}
        </div>
      </aside>
    </div>
  )
}

const SIZE_INTRO: Record<Method, string> = {
  tiered: 'Which loan amounts go to this scheme, and for how long.',
  monthly_penalty: 'Which loan amounts go to this scheme, and for how long.',
  silver: 'Silver items always use the silver scheme, whatever the amount.',
}

const INTEREST_INTRO: Record<Method, string> = {
  tiered: 'Customers who redeem early pay a small flat rate; after that the monthly rate applies.',
  silver: 'One monthly rate. The first month is charged in full, then per day.',
  monthly_penalty: 'The monthly rate for every started month, plus the penalty rate after the valid period.',
}

function suggestExample(min: number, max: number) {
  if (Number.isFinite(min) && Number.isFinite(max) && max > min) return Math.round((min + max) / 2 / 1000) * 1000 || 10000
  if (Number.isFinite(min) && min > 0) return Math.round((min * 1.5) / 1000) * 1000
  return 100000
}

function FreeRangeHint({ others }: { others: Band[] }) {
  const gaps: [number, number][] = []
  let cursor = 0
  for (const o of others) {
    if (o.min > cursor) gaps.push([cursor, o.min - 0.01])
    cursor = Math.max(cursor, Number.isFinite(o.max) ? o.max + 0.01 : Infinity)
  }
  if (Number.isFinite(cursor)) gaps.push([cursor, Infinity])
  return (
    <p className="mt-3 border-t pt-3 text-muted-foreground">
      {gaps.length
        ? <>Free amounts: {gaps.map(([a, b]) => bandText(a, b)).join(', ')}.</>
        : <>Every loan amount is already covered. To add a band, first use <b>Change terms</b> on the top scheme to give it a largest loan.</>}
    </p>
  )
}

function TierRow({ step, text, children }: { step: string; text: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        <span className="mr-1.5 rounded bg-secondary px-1.5 py-0.5 font-semibold text-foreground">Tier {step}</span>{text}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </div>
  )
}
