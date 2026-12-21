import { CalendarClock, Coins, Percent, RefreshCw, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Badge, Button, Card, Table, Td, Th } from '@/components/ui'
import type { LoanType } from '@/features/auth/AuthProvider'
import { cn, formatMoney } from '@/lib/utils'
import { LOAN_TYPES, type LoanPreview } from './types'

/** "2027-02-10" → "10 Feb 2027" */
export const longDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

const percent = (v: string | number) => `${Number(Number(v).toFixed(4))}%`
const FIRST_ROWS = 6
/** Less padding on phones so every column fits. */
const TIGHT = 'max-sm:[&_td]:px-1 max-sm:[&_th]:px-1'
/** Amount without "Rs.", for columns that say it in the heading. */
const plain = (v: string) => formatMoney(v).replace('Rs. ', '')

function Part({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section className="border-t border-[var(--glass-edge)] p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Icon className="size-4 text-primary" aria-hidden />{title}</h3>
      {children}
    </section>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{children}</dd>
    </div>
  )
}

/** Everything to explain to the customer before the loan is given. All amounts come from the API. */
export function LoanDetails({ type, preview: p, stale }: { type: LoanType; preview: LoanPreview; stale: boolean }) {
  const [all, setAll] = useState(false)
  const rows = all ? p.schedule : p.schedule.filter((r, i) => i < FIRST_ROWS || r.is_due_date)
  const hidden = p.schedule.length - rows.length
  const due = p.schedule.find((r) => r.is_due_date)
  const charges = Number(p.service_charge) + Number(p.stamp_duty)
  const [letter2, letter3, forfeit] = p.letters

  return (
    <Card className={cn('overflow-hidden transition-opacity', stale && 'opacity-50')}>
      <div className="p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge tone="primary">{p.scheme.code}</Badge>
          <span className="font-semibold">{p.scheme.name}</span>
          <span className="text-sm text-muted-foreground">{LOAN_TYPES[type].name}</span>
        </div>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Fact label="Cash to customer">{formatMoney(p.amount)}</Fact>
          <Fact label="Interest starts">{longDate(p.start_date)}</Fact>
          <Fact label="Due date">{longDate(p.due_date)}</Fact>
          {due && <Fact label="To redeem on due date">{formatMoney(due.total)}</Fact>}
        </dl>
      </div>

      <Part icon={Percent} title="Interest rates">
        <Table className={TIGHT}>
          <thead><tr><Th>When</Th><Th className="text-right">Rate</Th><Th className="text-right">On this loan</Th></tr></thead>
          <tbody>
            {p.rates.map((r) => (
              <tr key={r.when}>
                <Td>{r.when}</Td>
                <Td className="text-right whitespace-nowrap tabular-nums">{percent(r.rate)} <span className="text-xs text-muted-foreground">{r.unit}</span></Td>
                <Td className="text-right font-medium whitespace-nowrap tabular-nums">{formatMoney(r.amount)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="mt-2 text-xs text-muted-foreground">Today is day 1.{p.rates.some((r) => r.unit === 'once') && ' A rate marked “once” is all the interest if the customer redeems in those days.'} These rates stay the same until {type === 'new' ? 'the ticket is renewed' : 'a renewal or part payment'}, even if the scheme changes.</p>
      </Part>

      <Part icon={CalendarClock} title="What the customer pays to redeem">
        <Table className={TIGHT}>
          <thead>
            <tr>
              <Th>Date</Th><Th className="text-right">Interest<span className="hidden sm:inline"> (Rs.)</span></Th>
              {charges > 0 && <Th className="hidden text-right sm:table-cell">Charges (Rs.)</Th>}
              <Th className="text-right">Total<span className="hidden sm:inline"> (Rs.)</span></Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date} className={cn(r.is_due_date && 'bg-primary/8')}>
                <Td>
                  <span className="whitespace-nowrap">{r.fixed ? 'Up to' : 'On'} {longDate(r.date)}</span>
                  <div className="text-xs text-muted-foreground">
                    {r.months ? `${r.months} month${r.months === 1 ? '' : 's'}` : `day ${r.days}`}{r.is_due_date && ' · due date'}
                  </div>
                </Td>
                <Td className="text-right whitespace-nowrap tabular-nums">
                  {plain(r.interest)}
                  <div className="text-xs text-muted-foreground">{percent(((Number(r.interest) / Number(p.amount)) * 100).toFixed(2))}</div>
                </Td>
                {charges > 0 && <Td className="hidden text-right whitespace-nowrap tabular-nums sm:table-cell">{plain(r.charges)}</Td>}
                <Td className="text-right font-semibold whitespace-nowrap tabular-nums">
                  {plain(r.total)}
                  {charges > 0 && <div className="text-xs font-normal text-muted-foreground sm:hidden">incl. {plain(r.charges)}</div>}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        {(hidden > 0 || all) && p.schedule.length > FIRST_ROWS + 1 && (
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAll(!all)}>{all ? 'Show fewer dates' : `Show all dates (${hidden} more)`}</Button>
        )}
        {charges > 0 && <p className="mt-2 text-xs text-muted-foreground sm:hidden">The total includes charges of {formatMoney(charges)}.</p>}
        {p.schedule.some((r) => !r.fixed) && <p className="mt-2 text-xs text-muted-foreground">Between the dates marked “On”, interest grows every day.</p>}
      </Part>

      <Part icon={Coins} title="Charges">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Fact label="Service charge">{formatMoney(p.service_charge)}</Fact>
          <Fact label="Stamp duty">{formatMoney(p.stamp_duty)}</Fact>
          <Fact label="Postage, each letter">{formatMoney(p.postage_charge)}</Fact>
          <Fact label="Loan left after part payment">at least {formatMoney(p.min_capital_after_part_payment)}</Fact>
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">
          Service charge and stamp duty are collected when redeeming or renewing, at the amounts in force on that day. Postage is added only if a reminder letter is printed.
        </p>
      </Part>

      <Part icon={RefreshCw} title="Renewal and late payment">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>{LOAN_TYPES[type].text}</li>
          <li>{type === 'new' ? 'A part payment must cover all interest due. The due date stays the same.' : 'On renewal, interest and charges are added to the loan. After a part payment, the ticket gets a new due date.'}</li>
          <li>
            If not settled: letter 1 on {longDate(p.due_date)}, letter 2 after {letter2} more days, letter 3 after {letter3} more days. The articles can be forfeited {forfeit} days after letter 3.
          </li>
        </ul>
      </Part>
    </Card>
  )
}
