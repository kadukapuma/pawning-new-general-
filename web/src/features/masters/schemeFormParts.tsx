import type { ReactNode } from 'react'
import { InfoTip, Input } from '@/components/ui'
import { cn } from '@/lib/utils'

/* Fields of the letter setup page. */

type FieldDef = { label: string; unit: 'Rs.' | 'days'; help: ReactNode }

const F = {
  postage_charge: {
    label: 'Postage per letter',
    unit: 'Rs.',
    help: <>Added to what the customer owes for every arrears letter printed for the ticket.</>,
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
    label: 'Forfeit list after letter 3',
    unit: 'days',
    help: <>The ticket shows up for forfeit this many days after letter 3, if it is expired and nothing was paid or renewed since.</>,
  },
} satisfies Record<string, FieldDef>

type Ctx = {
  prefix: string
  form: Record<keyof typeof F, string>
  set: (k: keyof typeof F, v: string) => void
  errors: Record<string, string>
}

/** Number input with its unit, a help tooltip and error text. */
function Term({ ctx, apiKey }: { ctx: Ctx; apiKey: keyof typeof F }) {
  const d: FieldDef = F[apiKey]
  const id = `${ctx.prefix}-${apiKey}`
  const err = ctx.errors[apiKey]
  const rupees = d.unit === 'Rs.'
  return (
    <div className="space-y-1 text-sm">
      <div className="flex items-center gap-1">
        <label htmlFor={id} className="font-medium">{d.label}<span className="text-destructive"> *</span></label>
        <InfoTip label={d.label}>{d.help}</InfoTip>
      </div>
      <div className="relative">
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          required
          max={rupees ? undefined : 3650}
          step={rupees ? 0.01 : 1}
          value={ctx.form[apiKey]}
          placeholder="0"
          onChange={(e) => ctx.set(apiKey, e.target.value)}
          aria-invalid={!!err}
          className={cn('tabular-nums', rupees ? 'pl-10' : 'pr-20')}
        />
        <span className={cn('pointer-events-none absolute inset-y-0 grid place-items-center text-xs text-muted-foreground', rupees ? 'left-3' : 'right-3')}>{d.unit}</span>
      </div>
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  )
}

/** Later reminders count from the previous letter's actual print date. */
export function LetterTimeline({ ctx }: { ctx: Ctx }) {
  return (
    <div className="space-y-4">
      <div className="grid items-center gap-4 sm:grid-cols-2">
        <div className="text-sm">
          <p className="font-medium">Letter 1</p>
          <p className="text-muted-foreground">Due on the loan expiry date.</p>
        </div>
        <Term ctx={ctx} apiKey="postage_charge" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Term ctx={ctx} apiKey="letter_2_days" />
        <Term ctx={ctx} apiKey="letter_3_days" />
        <Term ctx={ctx} apiKey="forfeit_reminder_days" />
      </div>
    </div>
  )
}
