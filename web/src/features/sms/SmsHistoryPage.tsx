import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, PageHeader } from '@/components/ui'
import { DataTable } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { useApiMutation } from '@/lib/hooks'
import { useServerTable, type Column } from '@/lib/table'
import { OffNotice, SmsStatusBadge, useSmsStatus } from './shared'

type Message = {
  id: number
  label: string
  phone: string
  body: string
  segments: number
  status: string
  error: string | null
  customer: { id: number; name: string } | null
  ticket: { id: number; receipt_no: string } | null
  created_by: string | null
  created_at: string
}

const STATUSES = ['queued', 'sending', 'sent', 'failed', 'cancelled']
const INVALIDATE = [['sms', 'messages'], ['sms', 'due']]

export function SmsHistoryPage() {
  const { can } = useAuth()
  const status = useSmsStatus()
  const table = useServerTable<Message>({ id: 'sms-messages', queryKey: ['sms', 'messages'], url: '/api/v1/sms/messages', defaults: { status: '', type: '', from: '', to: '' } })

  const retry = useApiMutation<{ id: number }, { status: string; error: string | null }>({
    url: (b) => `/api/v1/sms/messages/${b.id}/retry`,
    invalidate: INVALIDATE,
    onSuccess: (r) => (r.status === 'sent' ? toast.success('SMS sent') : toast.error(r.error ?? `SMS ${r.status}`)),
  })
  const cancel = useApiMutation<{ id: number }>({ url: (b) => `/api/v1/sms/messages/${b.id}/cancel`, invalidate: INVALIDATE, success: 'Message cancelled' })
  const flush = useApiMutation<Record<string, never>, { sent: number; failed: number; waiting: number }>({
    url: '/api/v1/sms/messages/flush',
    invalidate: INVALIDATE,
    onSuccess: (r) => toast.success(`${r.sent} sent, ${r.failed} failed, ${r.waiting} still waiting`),
  })

  const columns: Column<Message>[] = [
    {
      id: 'created_at', header: 'When', sort: true, value: (m) => new Date(m.created_at).toLocaleString(), className: 'text-xs',
      cell: (m) => <>{new Date(m.created_at).toLocaleString()}{m.created_by && <div className="text-muted-foreground">by {m.created_by}</div>}</>,
    },
    { id: 'customer', header: 'To', value: (m) => m.customer?.name, cell: (m) => m.customer && <Link to={`/customers/${m.customer.id}`} className="font-medium text-primary hover:underline">{m.customer.name}</Link> },
    { id: 'phone', header: 'Mobile', sort: true, value: (m) => m.phone, cell: (m) => m.phone },
    {
      id: 'type', header: 'Type', sort: true, value: (m) => m.label, className: 'text-xs',
      cell: (m) => <>{m.label}{m.ticket && <div><Link to={`/pawning/tickets/${m.ticket.id}`} className="text-primary hover:underline">{m.ticket.receipt_no}</Link></div>}</>,
    },
    { id: 'body', header: 'Message', value: (m) => m.body, cell: (m) => m.body, className: 'min-w-72 text-xs whitespace-normal' },
    { id: 'segments', header: 'Parts', sort: true, align: 'right', value: (m) => m.segments, cell: (m) => m.segments },
    {
      id: 'status', header: 'Status', value: (m) => [m.status, m.error].filter(Boolean).join(': '),
      cell: (m) => <><SmsStatusBadge status={m.status} />{m.error && <div className="mt-1 w-56 text-xs whitespace-normal text-destructive">{m.error}</div>}</>,
    },
    {
      id: 'actions', header: '', className: 'text-right',
      cell: (m) => can('sms.send') && (
        m.status === 'failed' ? <Button size="sm" variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate({ id: m.id })}>Retry</Button>
        : m.status === 'queued' ? <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate({ id: m.id })}>Cancel</Button>
        : null
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="SMS history"
        description="Messages for this branch. “Sent” means Notify.lk accepted the message."
        actions={can('sms.send') && (
          <Button variant="secondary" loading={flush.isPending} disabled={!status.data?.enabled} onClick={() => flush.mutate({})}>Send queued now</Button>
        )}
      />
      {status.data && !status.data.enabled && <OffNotice>SMS is switched off. Waiting messages are not being sent.</OffNotice>}
      <DataTable
        table={table}
        columns={columns}
        rowKey={(m) => m.id}
        noun="messages"
        selectable
        searchPlaceholder="Name, NIC or mobile…"
        tabs={{ key: 'status', options: [{ value: '', label: 'All messages' }, ...STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))] }}
        filters={[
          { key: 'type', label: 'Type', type: 'select', options: (status.data?.types ?? []).map((t) => ({ value: t.type, label: t.label })) },
          { key: 'from', label: 'From', type: 'date' },
          { key: 'to', label: 'To', type: 'date' },
        ]}
      />
    </div>
  )
}
