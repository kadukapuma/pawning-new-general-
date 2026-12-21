import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { PersonCell } from '@/components/ui/DataTable'
import type { Column } from '@/lib/table'

export type TicketSummary = {
  id: number
  receipt_no: string
  stock_no: string
  scheme: string | null
  maturity_date: string
  principal_current: string
  customer: { name: string | null; nic: string | null; phone: string | null }
}

export type ArrearsRow = TicketSummary & { interest: string; arrears: string; total: string; days_overdue: number }

export type Skipped = { ticket_id: number; receipt_no: string | null; reason: string }

/** The columns every arrears list starts with. */
export function ticketColumns<T>(ticket: (row: T) => TicketSummary): Column<T>[] {
  return [
    {
      id: 'receipt_no', header: 'Receipt', value: (r) => ticket(r).receipt_no,
      cell: (r) => <Link to={`/pawning/tickets/${ticket(r).id}`} className="font-mono text-primary hover:underline">{ticket(r).receipt_no}</Link>,
    },
    {
      id: 'customer', header: 'Customer', value: (r) => ticket(r).customer.name,
      cell: (r) => <PersonCell name={ticket(r).customer.name} sub={`${ticket(r).customer.nic ?? ''} · ${ticket(r).customer.phone ?? ''}`} />,
    },
    { id: 'nic', header: 'NIC', value: (r) => ticket(r).customer.nic, cell: (r) => ticket(r).customer.nic, defaultHidden: true },
    { id: 'phone', header: 'Mobile', value: (r) => ticket(r).customer.phone, cell: (r) => ticket(r).customer.phone, defaultHidden: true },
    { id: 'scheme', header: 'Scheme', value: (r) => ticket(r).scheme, cell: (r) => ticket(r).scheme },
    { id: 'maturity_date', header: 'Maturity', value: (r) => ticket(r).maturity_date, cell: (r) => ticket(r).maturity_date },
  ]
}

export const ticketText = (t: TicketSummary) => `${t.receipt_no} ${t.stock_no} ${t.customer.name ?? ''} ${t.customer.nic ?? ''} ${t.customer.phone ?? ''}`

/** Scheme filter listing only the schemes in the rows. */
export function schemeFilter(tickets: TicketSummary[]) {
  const codes = [...new Set(tickets.map((t) => t.scheme ?? '').filter(Boolean))].sort()
  return { key: 'scheme', label: 'Scheme', type: 'select' as const, options: codes.map((c) => ({ value: c, label: c })) }
}

export function reportSkipped(skipped: Skipped[]) {
  if (skipped.length === 0) return
  toast.warning(`${skipped.length} ticket(s) skipped`, {
    description: skipped.slice(0, 5).map((s) => `${s.receipt_no ?? s.ticket_id}: ${s.reason}`).join('\n'),
    duration: 10000,
  })
}
