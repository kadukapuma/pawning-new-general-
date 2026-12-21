import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge, Button, PageHeader } from '@/components/ui'
import { DataTable, PersonCell } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { useApiQuery } from '@/lib/hooks'
import { openPrintPreview } from '@/lib/print'
import { useClientTable, type Column } from '@/lib/table'
import type { Money } from '@/lib/types'
import { formatMoney } from '@/lib/utils'
import { ReasonDialog } from './ActionDialogs'
import { DayNotOpenNotice } from './dayOpening'

type Status = 'pending' | 'approved' | 'rejected' | 'completed' | 'expired'
type TicketRef = { id: number; receipt_no: string }
type Approval = {
  id: number
  type: 'loan' | 'renewal'
  status: Status
  customer: { id: number; full_name: string; nic: string }
  ticket: TicketRef | null
  result: TicketRef | null
  amount: Money
  max_loan: Money
  reasons: string[]
  rejection_reason: string | null
  remarks: string | null
  requested_by: string | null
  requested_at: string
  decided_by: string | null
  is_own: boolean
}

const tone: Record<Status, 'warning' | 'success' | 'danger' | 'primary' | 'neutral'> = {
  pending: 'warning', approved: 'success', rejected: 'danger', completed: 'primary', expired: 'neutral',
}

const Receipt = ({ t }: { t: TicketRef }) => (
  <Link className="text-primary hover:underline" to={`/pawning/tickets/${t.id}`}>{t.receipt_no}</Link>
)

/** New Ticket loans above a limit. One person asks, another approves, then the cashier completes. */
export function LoanApprovalsPage() {
  const { can, user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const list = useApiQuery<Approval[]>(['loan-approvals', user?.current_branch_id], '/api/v1/loan-approvals')
  const [busy, setBusy] = useState<number | null>(null)
  const [rejecting, setRejecting] = useState<Approval | null>(null)

  /** Returns the API's data, or null after showing the error. */
  async function post<T>(a: Approval, action: 'approve' | 'reject' | 'complete', body: object, success: string): Promise<T | null> {
    setBusy(a.id)
    try {
      const r = await api.post<{ data: T }>(`/api/v1/loan-approvals/${a.id}/${action}`, body)
      toast.success(success)
      return r.data.data
    } catch (e) {
      toast.error(errorMessage(e))
      return null
    } finally {
      setBusy(null)
      void qc.invalidateQueries({ queryKey: ['loan-approvals'] })
    }
  }

  const complete = async (a: Approval) => {
    const loan = a.type === 'loan'
    const question = loan
      ? `Pay ${formatMoney(a.amount)} to ${a.customer.full_name}?`
      : `Finish the renewal of receipt ${a.ticket?.receipt_no}? Collect the payment from ${a.customer.full_name} first.`
    if (!window.confirm(question)) return
    const r = await post<{ transaction_id: number; ticket_id: number }>(a, 'complete', {}, loan ? 'Loan issued' : 'Loan renewed')
    if (!r) return
    void qc.invalidateQueries({ queryKey: ['tickets'] })
    if (a.ticket) void qc.invalidateQueries({ queryKey: ['ticket', String(a.ticket.id)] })
    if (!loan) openPrintPreview(`/print/transaction/${r.transaction_id}`, 'Receipt')
    navigate(`/pawning/tickets/${r.ticket_id}${loan ? '?print=1' : ''}`)
  }

  const columns: Column<Approval>[] = [
    {
      id: 'requested_at', header: 'Requested', value: (a) => a.requested_at, className: 'text-xs',
      cell: (a) => <>{new Date(a.requested_at).toLocaleString()}<div className="text-muted-foreground">by {a.requested_by}</div></>,
    },
    { id: 'customer', header: 'Customer', value: (a) => a.customer.full_name, cell: (a) => <PersonCell name={a.customer.full_name} sub={a.customer.nic} /> },
    {
      id: 'for', header: 'For', value: (a) => (a.type === 'loan' ? 'New pawn' : `Renewal of ${a.ticket?.receipt_no ?? ''}`),
      cell: (a) => (
        <>
          {a.type === 'loan' ? 'New pawn' : <>Renewal{a.ticket && <> of <Receipt t={a.ticket} /></>}</>}
          {a.result && <div className="text-xs">Receipt <Receipt t={a.result} /></div>}
          {a.remarks && <div className="max-w-56 text-xs whitespace-normal text-muted-foreground">{a.remarks}</div>}
        </>
      ),
    },
    { id: 'amount', header: 'Loan', align: 'right', value: (a) => Number(a.amount), cell: (a) => formatMoney(a.amount), className: 'font-medium' },
    { id: 'max_loan', header: 'Maximum', align: 'right', value: (a) => Number(a.max_loan), cell: (a) => formatMoney(a.max_loan) },
    { id: 'reasons', header: 'Why', sort: false, value: (a) => a.reasons.join('; '), cell: (a) => a.reasons.map((r) => <div key={r}>{r}</div>), className: 'min-w-48 text-xs whitespace-normal' },
    {
      id: 'status', header: 'Status', value: (a) => a.status,
      cell: (a) => (
        <>
          <Badge dot tone={tone[a.status]}>{a.status}</Badge>
          {a.decided_by && <div className="mt-1 text-xs text-muted-foreground">by {a.decided_by}</div>}
          {a.rejection_reason && <div className="max-w-56 text-xs whitespace-normal text-destructive">{a.rejection_reason}</div>}
        </>
      ),
    },
    {
      id: 'actions', header: '', className: 'text-right',
      cell: (a) => (
        <>
          {a.status === 'pending' && can('pawn.approve') && (
            <span className="inline-flex gap-1">
              {!a.is_own && <Button size="sm" loading={busy === a.id} onClick={() => post(a, 'approve', {}, 'Approved')}>Approve</Button>}
              <Button size="sm" variant="ghost" disabled={busy === a.id} onClick={() => setRejecting(a)}>Reject</Button>
            </span>
          )}
          {a.status === 'pending' && a.is_own && <div className="text-xs text-muted-foreground">Waiting for another person</div>}
          {a.status === 'approved' && can(a.type === 'loan' ? 'pawn.create' : 'pawn.renew') && (
            <Button size="sm" variant="accent" loading={busy === a.id} onClick={() => complete(a)}>
              {a.type === 'loan' ? 'Pay out' : 'Complete renewal'}
            </Button>
          )}
        </>
      ),
    },
  ]
  const table = useClientTable({
    id: 'loan-approvals', data: list.data, query: list, columns, tab: 'status',
    search: (a) => `${a.customer.full_name} ${a.customer.nic} ${a.ticket?.receipt_no ?? ''} ${a.result?.receipt_no ?? ''} ${a.requested_by ?? ''}`,
    facets: { status: (a) => a.status, type: (a) => a.type },
  })

  return (
    <div>
      <PageHeader
        title="Loan approvals"
        description="Loans above the maximum or a staff limit. A second person approves, then the cashier completes. A request is valid only on the day it is made."
      />
      <DayNotOpenNotice />
      <DataTable
        table={table}
        columns={columns}
        rowKey={(a) => a.id}
        noun="requests"
        emptyHint="Loans above a limit appear here."
        searchPlaceholder="Customer, NIC or receipt…"
        tabs={{ key: 'status', options: [
          { value: '', label: 'All requests' },
          { value: 'pending', label: 'Pending' },
          { value: 'approved', label: 'Approved' },
          { value: 'completed', label: 'Completed' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'expired', label: 'Expired' },
        ] }}
        filters={[{ key: 'type', label: 'Type', type: 'select', options: [{ value: 'loan', label: 'New pawn' }, { value: 'renewal', label: 'Renewal' }] }]}
      />
      <ReasonDialog
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title="Reject request"
        description={rejecting ? `${formatMoney(rejecting.amount)} for ${rejecting.customer.full_name}` : ''}
        confirmLabel="Reject"
        danger
        onConfirm={async (reason) => {
          if (rejecting && (await post(rejecting, 'reject', { reason }, 'Request rejected'))) setRejecting(null)
        }}
      />
    </div>
  )
}
