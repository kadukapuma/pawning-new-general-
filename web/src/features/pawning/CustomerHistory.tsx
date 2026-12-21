import { Badge, Button, Spinner, Table, Td, Th } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { errorMessage } from '@/lib/api'
import { useApiQuery } from '@/lib/hooks'
import type { Customer } from '@/lib/types'
import { formatMoney } from '@/lib/utils'
import { statusTone, type PawnTicket, type TicketStatus } from './types'

const STATUSES: TicketStatus[] = ['active', 'redeemed', 'renewed', 'forfeited', 'cancelled']

/** The API returns at most this many tickets per customer, active ones first. */
const TICKET_LIMIT = 200

/** Personal details and every past ticket of a customer. Loads the tickets when mounted, so mount it only once expanded. */
export function CustomerHistory({ customer: c }: { customer: Customer }) {
  const { can, user } = useAuth()
  const canView = can('pawn.view')
  const tickets = useApiQuery<PawnTicket[]>(['customers', c.id, 'tickets'], `/api/v1/customers/${c.id}/tickets`, canView)
  const rows = tickets.data ?? []

  const details = [
    ['Address', [c.address_line1, c.address_line2, c.city].filter(Boolean).join(', ')],
    ['Mobile', c.phone1],
    ['Other phone', c.phone2],
    ['Email', c.email],
    ['Date of birth', c.date_of_birth],
    ['Gender', c.gender],
    ['Driving licence', c.driving_license],
    ['Passport', c.passport],
    ['Other ID', c.other_identification],
    ['Registered at', c.branch && `${c.branch.code} ${c.branch.name}`],
    ['Customer since', new Date(c.created_at).toLocaleDateString()],
    ['Notes', c.notes],
  ].filter(([, value]) => value)

  return (
    <div className="space-y-4">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
        {details.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm break-words">{value}</dd>
          </div>
        ))}
      </dl>

      {canView && (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="mr-1 text-sm font-medium">Pawn history (all branches)</h3>
            {STATUSES.map((s) => {
              const count = rows.filter((t) => t.status === s).length
              return count > 0 && <Badge key={s} tone={statusTone(s)}>{count} {s}</Badge>
            })}
          </div>
          {tickets.isPending ? (
            <div className="py-4"><Spinner /></div>
          ) : tickets.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
              {errorMessage(tickets.error)}
              <Button variant="ghost" size="sm" onClick={() => tickets.refetch()}>Try again</Button>
            </div>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tickets yet.</p>
          ) : (
            <>
              <Table className="max-h-80 overflow-y-auto">
                <thead>
                  <tr>
                    <Th>Receipt</Th><Th>Branch</Th><Th>Scheme</Th><Th>Pawned</Th><Th>Maturity</Th>
                    <Th className="text-right">Net weight</Th><Th className="text-right">Loan</Th><Th className="text-right">Capital now</Th><Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.id}>
                      <Td className="font-mono whitespace-nowrap">
                        {/* Only this branch's tickets can be opened; a new tab keeps the pawn being entered. */}
                        {t.branch?.id === user?.current_branch_id ? (
                          <a href={`/pawning/tickets/${t.id}`} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-4 hover:underline">
                            {t.receipt_no}
                          </a>
                        ) : (
                          t.receipt_no
                        )}
                      </Td>
                      <Td>{t.branch?.code}</Td>
                      <Td>{t.scheme?.code}</Td>
                      <Td className="whitespace-nowrap">{t.pawn_date}</Td>
                      <Td className={t.is_overdue ? 'whitespace-nowrap text-destructive' : 'whitespace-nowrap'}>{t.maturity_date}</Td>
                      <Td className="text-right whitespace-nowrap tabular-nums">{t.net_weight} g</Td>
                      <Td className="text-right tabular-nums">{formatMoney(t.principal_original)}</Td>
                      <Td className="text-right tabular-nums">{formatMoney(t.principal_current)}</Td>
                      <Td>
                        <span className="flex gap-1">
                          <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                          {t.is_overdue && <Badge tone="warning">overdue</Badge>}
                          {t.is_blocked && <Badge tone="danger">blocked</Badge>}
                        </span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              {rows.length >= TICKET_LIMIT && (
                <p className="mt-2 text-xs text-muted-foreground">Showing the first {TICKET_LIMIT} tickets, active ones first.</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
