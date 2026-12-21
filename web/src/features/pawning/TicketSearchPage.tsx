import { useNavigate, useSearchParams } from 'react-router-dom'
import { Badge, PageHeader } from '@/components/ui'
import { DataTable, PersonCell } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { useLookups } from '@/lib/hooks'
import { useServerTable, type Column } from '@/lib/table'
import { formatMoney } from '@/lib/utils'
import { LOAN_TYPES, statusTone, type PawnTicket } from './types'

type Action = 'part-payment' | 'renewal' | 'redeem'

const TITLES: Record<Action | 'search' | 'blocked', [string, string]> = {
  search: ['Ticket search', 'Find a ticket by receipt, ticket, stock or old receipt number, or by customer NIC / name.'],
  'part-payment': ['Part payment', 'Find the ticket to take a part payment on.'],
  renewal: ['Renewal', 'Find the ticket to renew.'],
  redeem: ['Redemption', 'Find the ticket to redeem.'],
  blocked: ['Blocked tickets', 'Blocked tickets cannot be redeemed or renewed until unblocked.'],
}

const stage = (t: PawnTicket) => (t.arrears_stage === 'none' ? '' : t.arrears_stage.replace('_', ' '))

const COLUMNS: Column<PawnTicket>[] = [
  {
    id: 'receipt_no', header: 'Receipt', sort: true, value: (t) => t.receipt_no, className: 'font-mono',
    cell: (t) => <>{t.receipt_no}{t.legacy_receipt_no && <div className="text-xs text-muted-foreground">old {t.legacy_receipt_no}</div>}</>,
  },
  { id: 'customer', header: 'Customer', sort: true, value: (t) => t.customer?.full_name, cell: (t) => <PersonCell name={t.customer?.full_name} sub={t.customer?.nic} /> },
  { id: 'nic', header: 'NIC', value: (t) => t.customer?.nic, cell: (t) => t.customer?.nic, className: 'font-mono text-xs', defaultHidden: true },
  { id: 'stock_no', header: 'Stock', sort: true, value: (t) => t.stock_no, cell: (t) => t.stock_no, className: 'font-mono text-xs' },
  {
    id: 'scheme', header: 'Scheme', value: (t) => t.scheme?.code,
    cell: (t) => <><Badge tone="primary">{t.scheme?.code}</Badge><div className="mt-0.5 text-xs text-muted-foreground">{LOAN_TYPES[t.loan_process].short}</div></>,
  },
  { id: 'pawn_date', header: 'Pawned', sort: true, value: (t) => t.pawn_date, cell: (t) => t.pawn_date },
  { id: 'maturity_date', header: 'Maturity', sort: true, value: (t) => t.maturity_date, cell: (t) => <span className={t.is_overdue ? 'font-medium text-destructive' : ''}>{t.maturity_date}</span> },
  { id: 'principal', header: 'Capital', sort: true, align: 'right', value: (t) => Number(t.principal_current), cell: (t) => formatMoney(t.principal_current) },
  {
    id: 'status', header: 'Status', sort: true, value: (t) => [t.status, t.is_blocked && 'blocked', stage(t)].filter(Boolean).join(', '),
    cell: (t) => (
      <div className="flex gap-1">
        <Badge dot tone={statusTone(t.status)}>{t.status}</Badge>
        {t.is_blocked && <Badge tone="danger">blocked</Badge>}
        {stage(t) && <Badge tone="warning">{stage(t)}</Badge>}
      </div>
    ),
  },
]

export function TicketSearchPage({ mode = 'search' }: { mode?: Action | 'search' | 'blocked' }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { data: lookups } = useLookups()
  const { user } = useAuth()
  const showNewTicket = !!user && (user.new_ticket_enabled || user.has_new_loans)
  const schemes = (lookups?.schemes ?? []).filter((s) => showNewTicket || s.interest_method !== 'started_month')
  const table = useServerTable<PawnTicket>({
    id: 'tickets',
    queryKey: ['tickets'],
    url: '/api/v1/pawn-tickets',
    params: { blocked: mode === 'blocked' ? 1 : undefined, status: mode === 'search' ? undefined : 'active' },
    defaults: { ...(mode === 'search' ? { status: '' } : {}), overdue: '', scheme_id: '' },
    initialQ: params.get('q') ?? '',
    initialFilters: params.get('overdue') === '1' ? { overdue: '1' } : undefined,
  })

  const open = (t: PawnTicket) =>
    navigate(`/pawning/tickets/${t.id}${mode !== 'search' && mode !== 'blocked' ? `?action=${mode}` : ''}`)

  const [title, description] = TITLES[mode]

  return (
    <div>
      <PageHeader title={title} description={description} />
      <DataTable
        table={table}
        columns={COLUMNS}
        rowKey={(t) => t.id}
        noun="tickets"
        selectable
        autoFocusSearch
        searchPlaceholder="Receipt, ticket, stock no, NIC or name…"
        // Typing or scanning a full number and pressing Enter opens the ticket.
        onSearchEnter={() => table.settled && table.rows.length === 1 && open(table.rows[0])}
        tabs={mode === 'search' ? { key: 'status', options: [
          { value: '', label: 'All tickets' },
          { value: 'active', label: 'Active' },
          { value: 'redeemed', label: 'Redeemed' },
          { value: 'renewed', label: 'Renewed' },
          { value: 'forfeited', label: 'Forfeited' },
          { value: 'cancelled', label: 'Cancelled' },
        ] } : undefined}
        filters={[
          { key: 'scheme_id', label: 'Scheme', type: 'select', options: schemes.map((s) => ({ value: String(s.id), label: `${s.code} · ${s.name}` })) },
          ...(mode === 'blocked' ? [] : [{ key: 'overdue', label: 'Overdue only', type: 'toggle' as const }]),
        ]}
        onRowClick={open}
      />
    </div>
  )
}
