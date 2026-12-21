import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Card, Table, Td, Th } from '@/components/ui'
import { cn, formatMoney } from '@/lib/utils'
import type { RenewalStep } from './types'

/** Every receipt of this loan, oldest first. Closed at first; the heading says how often it was renewed. */
export function RenewalHistory({ steps, currentId }: { steps: RenewalStep[]; currentId: number }) {
  const [open, setOpen] = useState(false)
  if (steps.length === 0) return null
  const times = steps.length - 1
  return (
    <Card>
      <button type="button" aria-expanded={open} aria-controls="renewal-history" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left">
        <span>
          <span className="block text-sm font-semibold">Renewal history</span>
          <span className="block text-sm text-muted-foreground">
            Renewed {times === 1 ? 'once' : `${times} times`} since {steps[0].pawn_date} · first loan {formatMoney(steps[0].principal)}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-primary">
          {open ? 'Hide' : 'Show'} <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
        </span>
      </button>
      {open && (
        <div id="renewal-history">
          <Table>
            <thead>
              <tr>
                <Th>Receipt</Th><Th>Given on</Th><Th className="text-right">Loan</Th><Th className="text-right">Monthly rate</Th><Th>Renewed on</Th>
                <Th className="text-right">Interest paid</Th><Th className="text-right">Charges</Th><Th className="text-right">Discount</Th>
                <Th className="text-right">Loan repaid</Th><Th className="text-right">Collected</Th><Th>By</Th>
              </tr>
            </thead>
            <tbody>
              {steps.map((s) => {
                const r = s.renewal
                const amount = (v?: string) => <Td className="text-right whitespace-nowrap tabular-nums">{v === undefined ? '—' : formatMoney(v)}</Td>
                return (
                  <tr key={s.id} className={cn(s.id === currentId && 'bg-primary/8')}>
                    <Td className="whitespace-nowrap">
                      {s.id === currentId
                        ? <><b>{s.receipt_no}</b> <span className="text-xs text-muted-foreground">this ticket</span></>
                        : <Link className="font-medium text-primary hover:underline" to={`/pawning/tickets/${s.id}`}>{s.receipt_no}</Link>}
                    </Td>
                    <Td className="whitespace-nowrap">{s.pawn_date}</Td>
                    {amount(s.principal)}
                    <Td className="text-right tabular-nums">{Number(s.monthly_interest_rate)}%</Td>
                    <Td className="whitespace-nowrap">{r ? r.date : <Badge>{s.status}</Badge>}</Td>
                    {amount(r?.interest)}
                    {amount(r?.charges)}
                    {amount(r?.discount)}
                    {amount(r?.principal_paid)}
                    {amount(r?.cash_received)}
                    <Td>{r?.created_by ?? '—'}</Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  )
}
