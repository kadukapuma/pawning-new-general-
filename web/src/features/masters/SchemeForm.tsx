import { CircleCheck, Landmark, Percent } from 'lucide-react'
import type { Dispatch, SetStateAction } from 'react'
import { Input, Select } from '@/components/ui'
import { useLookups } from '@/lib/hooks'
import type { Scheme } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ChargesAndLetters, EffectiveDate, MoreOptions, Section, Term, TextTerm, bandText, chargesSummary, hasChargeError, money, num, type Ctx } from './schemeFormParts'
import type { SchemeFormValues } from './schemeTerms'

/** Tick boxes for the branches that may use a New Ticket scheme. */
export function BranchPicker({ value, onChange, error }: { value: number[]; onChange: (ids: number[]) => void; error?: string }) {
  const { data } = useLookups()
  return (
    <fieldset className="text-sm">
      <legend className="mb-1 font-medium">Used in these branches<span className="text-destructive"> *</span></legend>
      <div className="flex flex-wrap gap-2">
        {data?.branches.map((b) => {
          const on = value.includes(b.id)
          return (
            <label key={b.id} className={cn('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2', on ? 'border-primary bg-primary/8' : 'hover:bg-secondary')}>
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={on}
                onChange={() => onChange(on ? value.filter((id) => id !== b.id) : [...value, b.id])}
              />
              {b.name}
            </label>
          )
        })}
      </div>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </fieldset>
  )
}

/** Schemes staff choose themselves: one monthly rate, a maximum loan and the branches. */
export function NewTicketSchemeForm({ mode, form, setForm, errors, self, original, branchIds, setBranchIds }: {
  mode: 'create' | 'change'
  form: SchemeFormValues
  setForm: Dispatch<SetStateAction<SchemeFormValues>>
  errors: Record<string, string>
  self?: Scheme | null
  original?: SchemeFormValues | null
  /** Only when creating; later the branches have their own dialog. */
  branchIds?: number[]
  setBranchIds?: (ids: number[]) => void
}) {
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const ctx: Ctx = { form, set, errors, original, warn: new Set() }
  const create = mode === 'create'

  const min = num(form.min_amount) || 0
  const max = form.no_limit === '1' || !form.max_amount ? Infinity : num(form.max_amount)
  const limits = min > 0 || Number.isFinite(max) ? `Loans ${bandText(min, max)}` : 'Any loan amount'

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        {create ? (
          <Section n={1} icon={Landmark} title="Name and branches">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px_140px]">
              <TextTerm label="Name" required help="The name staff see when they choose the scheme." error={errors.name}>
                <Input id="term-name" value={form.name ?? ''} maxLength={60} placeholder="Gold monthly" onChange={(e) => set('name', e.target.value)} />
              </TextTerm>
              <TextTerm label="Code" required help="Short code printed on tickets and used in reports. Letters, numbers, - and _ only. Cannot be changed later." error={errors.code}>
                <Input id="term-code" value={form.code ?? ''} maxLength={20} placeholder="N1" className="uppercase" onChange={(e) => set('code', e.target.value.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase())} />
              </TextTerm>
              <TextTerm label="Metal" required help="Gold and silver need separate schemes. Cannot be changed later." error={errors.metal}>
                <Select id="term-metal" value={form.metal ?? 'gold'} onChange={(e) => set('metal', e.target.value)}>
                  <option value="gold">Gold</option>
                  <option value="silver">Silver</option>
                </Select>
              </TextTerm>
            </div>
            <div className="mt-4">
              <BranchPicker value={branchIds ?? []} onChange={(ids) => setBranchIds?.(ids)} error={errors.branch_ids} />
            </div>
          </Section>
        ) : (
          <div className="flex flex-wrap items-end gap-4 rounded-xl border bg-background/60 p-4">
            <EffectiveDate ctx={ctx} hint="Today or earlier, not before the current version." />
            <p className="max-w-md text-xs text-muted-foreground">
              Saving creates a new version from this date. Tickets already issued keep their interest rate; service charge and postage follow the version in force on the day.
            </p>
          </div>
        )}

        <Section n={create ? 2 : 1} icon={Percent} title="Interest and loan" text="Every month that has started is charged in full.">
          <div className="grid gap-3 sm:grid-cols-3">
            <Term ctx={ctx} apiKey="rate3" name="started_month_rate" />
            <Term ctx={ctx} apiKey="max_loan_percent" label="Maximum loan" />
            <Term ctx={ctx} apiKey="max_term_months" />
          </div>
        </Section>

        <MoreOptions summary={`${limits} · ${chargesSummary(form)}`} hasError={hasChargeError(errors) || !!errors.min_amount || !!errors.max_amount || (create && !!errors.effective_from)}>
          <div>
            <h4 className="mb-2 text-sm font-semibold">Loan amounts <span className="font-normal text-muted-foreground">this scheme may be used for</span></h4>
            <div className="grid gap-3 sm:grid-cols-3">
              <Term ctx={ctx} apiKey="min_amount" required={false} />
              <div className="space-y-1">
                <Term ctx={ctx} apiKey="max_amount" required={false} disabled={form.no_limit === '1'} />
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={form.no_limit === '1'} onChange={(e) => set('no_limit', e.target.checked ? '1' : '0')} />
                  No upper limit
                </label>
              </div>
              {create && <EffectiveDate ctx={ctx} />}
            </div>
          </div>
          <ChargesAndLetters ctx={ctx} />
        </MoreOptions>
      </div>

      <Example code={form.code || self?.code || ''} name={form.name || self?.name || 'New scheme'} rate={num(form.rate3)} percent={num(form.max_loan_percent)} />
    </div>
  )
}

/** What the numbers on the form mean for a Rs. 100,000 loan. */
function Example({ code, name, rate, percent }: { code: string; name: string; rate: number; percent: number }) {
  const interest = (months: number) => (rate > 0 ? money(1000 * rate * months) : '—')
  return (
    <aside className="space-y-3 lg:sticky lg:top-0 lg:self-start">
      <div className="rounded-xl border bg-card p-4">
        <div className="flex items-center gap-2">
          <span className="grid h-9 min-w-9 place-items-center rounded-lg bg-accent px-1.5 text-sm font-bold text-accent-foreground">{code || '?'}</span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="text-xs text-muted-foreground">New Ticket Renewal</p>
          </div>
        </div>
      </div>
      <div className="rounded-xl border bg-card p-4 text-sm" aria-live="polite">
        <h4 className="font-semibold">Example: loan of {money(100000)}</h4>
        <dl className="mt-2 divide-y text-xs tabular-nums">
          {[1, 2, 3].map((m) => (
            <div key={m} className="flex justify-between py-1.5"><dt>Interest in month {m}</dt><dd className="font-medium">{interest(m)}</dd></div>
          ))}
          <div className="flex justify-between gap-2 py-1.5"><dt>Most you can lend on gold worth {money(200000)}</dt><dd className="font-medium whitespace-nowrap">{percent > 0 ? money(2000 * percent) : '—'}</dd></div>
        </dl>
        {rate > 0 && (
          <div className="mt-3 rounded-lg bg-secondary/60 p-3 text-xs">
            <p className="font-semibold">Renewal in month 2</p>
            <ul className="mt-1 space-y-1">
              {[
                `Customer pays ${money(2000 * rate + 20000)}: interest ${interest(2)} and ${money(20000)} of the loan.`,
                'This ticket closes.',
                `A new ticket opens for ${money(80000)}.`,
              ].map((t) => <li key={t} className="flex gap-1.5"><CircleCheck className="mt-0.5 size-3 shrink-0 text-success" aria-hidden />{t}</li>)}
            </ul>
          </div>
        )}
      </div>
    </aside>
  )
}
