import { CircleCheck, Pencil } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Checkbox, PageHeader, Spinner, Table, Td, Th } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useApiMutation, useLookups } from '@/lib/hooks'
import { formatMoney } from '@/lib/utils'
import { useDayOpening } from './dayOpening'

/** New Ticket loans: a manager confirms the rates and opens the day before any loan work. */
export function OpenDayPage() {
  const { can, user, currentBranch } = useAuth()
  const navigate = useNavigate()
  const day = useDayOpening()
  const { data: lookups } = useLookups()
  const [confirmed, setConfirmed] = useState(false)
  const open = useApiMutation<Record<string, never>>({ url: '/api/v1/day-opening', invalidate: [['day-opening']], success: 'Day opened' })

  if (!user?.has_new_loans) {
    return (
      <div>
        <PageHeader title="Open day" />
        <p className="text-sm text-muted-foreground">Only New Ticket loans need an open day, and this branch has none.</p>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Open day"
        description={`Check today's rates for ${currentBranch?.name ?? 'this branch'}, then open the day. New Ticket loans, payments and renewals wait until this is done. Same Ticket loans are not affected.`}
        actions={
          can('karat_rates.manage') && (
            <Button variant="secondary" onClick={() => navigate('/masters/karats')}><Pencil className="size-4" /> Change rates</Button>
          )
        }
      />
      {day.isPending ? (
        <Spinner />
      ) : day.isError ? (
        <p className="text-sm text-destructive">Could not check if the day is open. Reload the page to try again.</p>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card>
            <h2 className="px-4 pt-4 text-sm font-semibold">Rates in force (per 8 g)</h2>
            <Table className="mt-2">
              <thead><tr><Th>Grade</Th><Th className="text-right">Market rate</Th><Th className="text-right">Pawn rate</Th><Th>Last changed</Th></tr></thead>
              <tbody>
                {lookups?.karats.map((k) => (
                  <tr key={k.id}>
                    <Td className="font-medium">{k.name}</Td>
                    <Td className="text-right tabular-nums">{k.current_rate ? formatMoney(k.current_rate.market_rate_per_8g) : '—'}</Td>
                    <Td className="text-right tabular-nums">{k.current_rate ? formatMoney(k.current_rate.pawn_rate_per_8g) : '—'}</Td>
                    <Td className="text-xs text-muted-foreground">{k.current_rate ? new Date(k.current_rate.effective_from).toLocaleString() : 'no rate'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="px-4 py-3 text-xs text-muted-foreground">The maximum loan is a percentage of the market value. Rates are the same for every branch.</p>
          </Card>

          <Card className="space-y-4 p-5">
            <div>
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Business date</p>
              <p className="text-2xl font-light tabular-nums">{day.data.business_date}</p>
            </div>
            {day.data.is_open ? (
              <p className="flex items-start gap-2 text-sm">
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>
                  The day is open{day.data.opened_at && ` since ${new Date(day.data.opened_at).toLocaleTimeString()}`}
                  {day.data.opened_by && ` (${day.data.opened_by})`}.
                </span>
              </p>
            ) : can('day_opening.open') ? (
              <>
                <Checkbox label="I checked today's rates" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                {open.fieldErrors.day && <p className="text-sm text-destructive">{open.fieldErrors.day}</p>}
                <Button className="w-full" disabled={!confirmed} loading={open.isPending} onClick={() => open.mutate({})}>Open day</Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">The day is not open yet. Ask a manager to open it.</p>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
