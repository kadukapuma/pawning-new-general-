import { Plus, Trash2 } from 'lucide-react'
import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Button, Checkbox, Field, Input } from '@/components/ui'
import { rangeText } from '@/lib/interest'
import { formatMoney } from '@/lib/utils'
import { addType, changeType, earlyCells, exampleRows, problems, removeType, type LoanRateValues, type LoanType } from './schemeTerms'

type NumberFieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: string
  required?: boolean
  placeholder?: string
  step?: number
}

function NumberField({ label, value, onChange, error, hint, required, placeholder, step }: NumberFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} required={required}>
      <Input type="number" inputMode="decimal" min={0} step={step ?? 'any'} placeholder={placeholder}
        value={value} aria-invalid={!!error} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

function Block({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="border-t pt-4 first:border-t-0 first:pt-0">
      <h3 className="font-semibold">{title}</h3>
      {text && <p className="text-sm text-muted-foreground">{text}</p>}
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  )
}

/** Everything about a loan's price and limits on one screen, with a worked example beside it. */
export function LoanRateForm({ form, setForm, errors }: {
  form: LoanRateValues
  setForm: Dispatch<SetStateAction<LoanRateValues>>
  errors: Record<string, string>
}) {
  const setTypes = (change: (types: LoanType[]) => LoanType[]) => setForm((f) => ({ ...f, types: change(f.types) }))
  const bind = (key: Exclude<keyof LoanRateValues, 'types'>) => ({
    value: form[key], error: errors[key], onChange: (value: string) => setForm((f) => ({ ...f, [key]: value })),
  })

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0 space-y-5">
        <Block title="Interest by loan amount" text="Each month that has started is charged in full. The rate applies to the whole loan.">
          {form.types.map((type, i) => (
            <TypeBox key={i} index={i} type={type} last={i === form.types.length - 1}
              title={type.from === '' ? 'New loan type' : `Loans ${rangeText({ from: type.from, to: type.to || null, rate: type.rate })}`}
              error={(key) => errors[`types.${i}.${key}`]}
              set={(change) => setTypes((types) => changeType(types, i, change))}
              onRemove={form.types.length > 1 ? () => setTypes((types) => removeType(types, i)) : undefined} />
          ))}
          <Button type="button" size="sm" variant="secondary" onClick={() => setTypes(addType)}>
            <Plus className="size-4" /> Add another loan type
          </Button>
          {form.types.some((t) => t.early) && (
            <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm">
              Loans given with an early rate cannot use Take payment. Staff renew them instead, and interest starts again from the renewal day.
            </p>
          )}
        </Block>

        <Block title="Loan limits">
          <div className="grid gap-3 sm:grid-cols-2">
            <NumberField label="Maximum loan (%)" hint="Share of the market value. Larger loans need approval." required {...bind('max_loan_percent')} />
            <NumberField label="Longest term (months)" step={1} required {...bind('max_term_months')} />
          </div>
        </Block>

        <Block title="Charges" text="Service charge and stamp duty are added when a loan is redeemed or renewed. New amounts also apply to existing loans.">
          <div className="grid gap-3 sm:grid-cols-3">
            <NumberField label="Service charge (Rs.)" {...bind('service_charge')} />
            <NumberField label="Stamp duty (Rs.)" {...bind('stamp_duty')} />
            <NumberField label="Smallest balance (Rs.)" hint="A part payment must leave at least this much." {...bind('min_capital_after_part_payment')} />
          </div>
        </Block>
      </div>
      <Example form={form} />
    </div>
  )
}

type TypeProps = { type: LoanType; set: (change: Partial<LoanType>) => void; error: (key: string) => string | undefined }

/** One loan type: where it starts, its monthly rate and its own early rate. */
function TypeBox({ index, last, type, title, set, error, onRemove }: TypeProps & { index: number; last: boolean; title: string; onRemove?: () => void }) {
  return (
    <fieldset aria-label={`Loan type ${index + 1}`} className="min-w-0 space-y-3 rounded-xl border bg-background/60 p-4">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{title}</h4>
        {onRemove && (
          <Button type="button" size="sm" variant="ghost" className="px-2" aria-label={`Remove loan type ${index + 1}`} onClick={onRemove}>
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberField label="Loans from (Rs.)" value={type.from} error={error('from')} onChange={(from) => set({ from })} />
        <NumberField label="Loans up to (Rs.)" hint={last ? 'Leave empty for no limit.' : undefined} placeholder={last ? 'No limit' : undefined}
          value={type.to} error={error('to')} onChange={(to) => set({ to })} />
        <NumberField label="Monthly rate (%)" required value={type.rate} error={error('rate')} onChange={(rate) => set({ rate })} />
      </div>
      <Checkbox label="Lower rate for customers who come early" checked={type.early} onChange={(e) => set({ early: e.target.checked })} />
      {type.early && <EarlyRate type={type} set={set} error={error} />}
    </fieldset>
  )
}

function EarlyRate({ type, set, error }: TypeProps) {
  const cells = earlyCells(type)
  const update = (i: number, key: 'rate' | 'days', value: string) =>
    set({ early_cells: cells.map((c, j) => (j === i ? { ...c, [key]: value } : c)) })
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        {!type.early_varies && (
          <>
            <NumberField label="Early rate (%)" required value={type.early_rate} error={error('early_rate')} onChange={(early_rate) => set({ early_rate })} />
            <NumberField label="Days allowed" hint="1 to 27 days after the loan date or monthly date." step={1} required value={type.early_days} error={error('early_days')} onChange={(early_days) => set({ early_days })} />
          </>
        )}
        <NumberField label="Number of months" hint="Counted from the first month." step={1} required value={type.early_months} error={error('early_months')} onChange={(early_months) => set({ early_months })} />
      </div>
      <Checkbox label="Different for each month" checked={type.early_varies}
        onChange={(e) => set({ early_varies: e.target.checked, early_cells: e.target.checked ? cells : [] })} />
      {type.early_varies && (
        <div>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr><th className="pb-1 font-medium">Loan month</th><th className="pb-1 font-medium">Early rate (%)</th><th className="pb-1 font-medium">Days allowed</th></tr>
              </thead>
              <tbody>
                {cells.map((cell, i) => (
                  <tr key={i} className="align-top">
                    <td className="py-1 pr-2 leading-10">Month {i + 1}</td>
                    {(['rate', 'days'] as const).map((key) => {
                      const text = error(`early.${i + 1}.${key}`)
                      return (
                        <td key={key} className="py-1 pr-2">
                          <Input type="number" inputMode="decimal" min={0} step={key === 'days' ? 1 : 'any'} placeholder={key === 'rate' ? 'Full rate' : ''}
                            aria-label={`${key === 'rate' ? 'Early rate' : 'Days allowed'}, month ${i + 1}`} aria-invalid={!!text}
                            value={cell[key]} onChange={(e) => update(i, key, e.target.value)} />
                          {text && <span className="mt-1 block text-xs text-destructive">{text}</span>}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Leave a month empty to charge the full rate.</p>
        </div>
      )}
      {error('early_cells') && <p className="text-xs text-destructive">{error('early_cells')}</p>}
    </>
  )
}

function Example({ form }: { form: LoanRateValues }) {
  const [typed, setTyped] = useState('')
  const min = Number(form.types[0].from)
  const max = Number(form.types[form.types.length - 1].to || Infinity)
  const amount = typed === '' ? Math.min(max, Math.max(min, 10000)) : Number(typed)
  // The maximum loan and term do not change the interest.
  const ready = Object.keys(problems(form)).every((k) => k === 'max_loan_percent' || k === 'max_term_months')
  const inRange = amount > 0 && amount >= min && amount <= max
  return (
    <aside className="h-fit rounded-xl border bg-card p-4 text-sm lg:sticky lg:top-0" aria-live="polite">
      <h3 className="font-semibold">Example</h3>
      <Field label="Loan of (Rs.)" className="mt-2">
        <Input type="number" min={0} step="any" value={typed} placeholder={String(amount)} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      {!ready ? <p className="mt-3 text-muted-foreground">Fill in the rates to see the interest.</p>
        : !inRange ? <p className="mt-3 text-destructive">This amount is outside the loan limits.</p> : (
          <div className="mt-3 divide-y">
            {exampleRows(form, amount).map((r) => (
              <div key={r.month} className="py-2">
                <p className="font-medium">Month {r.month}</p>
                <dl>
                  {r.early && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Early ({r.early.days} days)</dt><dd className="tabular-nums">{formatMoney(r.early.interest)}</dd></div>}
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{r.early ? 'After that' : 'Any day'}</dt><dd className="tabular-nums">{formatMoney(r.full)}</dd></div>
                </dl>
              </div>
            ))}
          </div>
        )}
      <p className="mt-2 text-xs text-muted-foreground">Total interest if nothing was paid before. Charges are not included.</p>
    </aside>
  )
}
