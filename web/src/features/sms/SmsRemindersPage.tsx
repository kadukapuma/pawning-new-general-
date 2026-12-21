import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, PageHeader, Spinner } from '@/components/ui'
import { DataTable, PersonCell } from '@/components/ui/DataTable'
import { useApiMutation, useApiQuery } from '@/lib/hooks'
import { useClientTable, useRowSelection, type Column } from '@/lib/table'
import { OffNotice, SmsStatusBadge, useSmsStatus, type Mode } from './shared'

type Item = {
  key: string
  customer: { id: number; name: string; phone: string }
  ticket: { id: number; receipt_no: string; maturity_date: string } | null
  text: string | null
  status: string | null
  problem: string | null
}

const canSend = (i: Item) => !i.problem && (i.status === null || i.status === 'failed' || i.status === 'cancelled')

export function SmsRemindersPage() {
  const status = useSmsStatus()
  const [type, setType] = useState('birthday')

  if (status.isPending) return <Spinner />
  const types = status.data?.types.filter((t) => t.is_reminder) ?? []

  return (
    <div>
      <PageHeader title="SMS reminders" description="Customers due a message today in this branch." />
      {status.data && !status.data.enabled && <OffNotice>SMS is switched off, so nothing can be sent. An administrator can turn it on in SMS settings.</OffNotice>}
      <div role="tablist" aria-label="Reminder type" className="mb-3 flex flex-wrap gap-2">
        {types.map((t) => (
          <Button key={t.type} role="tab" aria-selected={type === t.type} size="sm" variant={type === t.type ? 'primary' : 'secondary'} onClick={() => setType(t.type)}>
            {t.label}
          </Button>
        ))}
      </div>
      <DueList key={type} type={type} enabled={status.data?.enabled ?? false} />
    </div>
  )
}

const stateOf = (i: Item) => (i.problem ? 'problem' : (i.status ?? 'not sent'))

const COLUMNS: Column<Item>[] = [
  { id: 'customer', header: 'Customer', value: (i) => i.customer.name, cell: (i) => <Link to={`/customers/${i.customer.id}`} className="hover:underline"><PersonCell name={i.customer.name} sub={i.customer.phone} /></Link> },
  { id: 'phone', header: 'Mobile', value: (i) => i.customer.phone, cell: (i) => i.customer.phone, defaultHidden: true },
  {
    id: 'ticket', header: 'Ticket', value: (i) => i.ticket?.receipt_no,
    cell: (i) => i.ticket && <><Link to={`/pawning/tickets/${i.ticket.id}`} className="text-primary hover:underline">{i.ticket.receipt_no}</Link><div className="text-xs text-muted-foreground">due {i.ticket.maturity_date}</div></>,
  },
  { id: 'text', header: 'Message', sort: false, value: (i) => i.text, cell: (i) => i.text ?? '—', className: 'min-w-72 text-xs whitespace-normal' },
  {
    id: 'status', header: 'Status', value: (i) => i.problem ?? stateOf(i),
    cell: (i) => i.problem ? <span className="text-xs text-destructive">{i.problem}</span> : i.status ? <SmsStatusBadge status={i.status} /> : <span className="text-xs text-muted-foreground">not sent</span>,
  },
]

function DueList({ type, enabled }: { type: string; enabled: boolean }) {
  const due = useApiQuery<{ mode: Mode; items: Item[] }>(['sms', 'due', type], `/api/v1/sms/due/${type}`)
  const picked = useRowSelection<string>()
  const send = useApiMutation<{ keys: string[] }, { queued: number; skipped: number }>({
    url: `/api/v1/sms/due/${type}`,
    invalidate: [['sms', 'due'], ['sms', 'messages']],
    onSuccess: (r) => {
      picked.clear()
      toast.success(`${r.queued} message(s) being sent${r.skipped ? `, ${r.skipped} skipped` : ''}`)
    },
  })

  const items = due.data?.items
  const table = useClientTable({
    id: 'sms-due', data: items, query: due, columns: COLUMNS,
    search: (i) => `${i.customer.name} ${i.customer.phone} ${i.ticket?.receipt_no ?? ''}`,
    facets: { state: stateOf },
  })
  const mode = due.data?.mode
  // Only what can still be sent: a ticked row may have been sent since.
  const selected = (items ?? []).filter((i) => canSend(i) && picked.has(i.key))
  const states = [...new Set((items ?? []).map(stateOf))].sort()

  return (
    <>
      {mode === 'off' && <OffNotice>This message type is switched off.</OffNotice>}
      {mode === 'auto' && <p className="mb-3 text-sm text-muted-foreground">This type is sent automatically each day. You can also send from here.</p>}
      <DataTable
        table={table}
        columns={COLUMNS}
        rowKey={(i) => i.key}
        noun="customers"
        empty="Nobody is due this message today"
        searchPlaceholder="Name, mobile or receipt…"
        filters={[{ key: 'state', label: 'Status', type: 'select', options: states.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })) }]}
        selection={picked}
        canSelect={canSend}
        exportName={`sms-due-${type}`}
        toolbar={
          <Button
            className="h-9 rounded-xl px-4"
            loading={send.isPending}
            disabled={!enabled || !mode || mode === 'off' || selected.length === 0}
            onClick={() => window.confirm(`Send ${selected.length} SMS?`) && send.mutate({ keys: selected.map((i) => i.key) })}
          >
            Send {selected.length || ''} selected
          </Button>
        }
      />
    </>
  )
}
