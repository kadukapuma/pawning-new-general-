import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Banknote, Lock, MessageSquare, Printer, RefreshCw, Undo2, Unlock, Wallet } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge, Button, Card, Input, Spinner, Table, Td, Th } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { earlyRates } from '@/lib/interest'
import { api, errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/utils'
import { ReasonDialog, RedemptionDialog } from './ActionDialogs'
import { DayNotOpenNotice } from './dayOpening'
import { RenewalHistory } from './RenewalHistory'
import { RenewLoanDialog, TakePaymentDialog } from './LoanDialogs'
import { interestLabel, interestTerms, itemStatusLabel, statusTone, txnLabel, type PawnTicket, type Statement } from './types'
import { openPrintPreview } from '@/lib/print'

type DialogName = 'part-payment' | 'renewal' | 'redeem' | 'block' | 'unblock' | 'reverse' | null

const SMS_SLIP_TYPES = ['pawn', 'part_payment', 'renewal', 'redemption']

export function TicketDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { can } = useAuth()
  const qc = useQueryClient()
  const [dialog, setDialog] = useState<DialogName>(null)
  const [asOf, setAsOf] = useState('')

  const ticket = useQuery({
    queryKey: ['ticket', id],
    queryFn: async () => (await api.get<{ data: PawnTicket }>(`/api/v1/pawn-tickets/${id}`)).data.data,
  })
  const projected = useQuery({
    queryKey: ['ticket', id, 'statement', asOf],
    queryFn: async () => (await api.get<{ data: Statement }>(`/api/v1/pawn-tickets/${id}/statement`, { params: { date: asOf } })).data.data,
    enabled: !!asOf,
  })

  // Open an action straight from the menu (?action=...) or print after saving (?print=1).
  useEffect(() => {
    if (!ticket.data) return // keep the parameters until the ticket has loaded
    const action = params.get('action') as DialogName
    if (action && ticket.data.status === 'active') setDialog(action)
    if (params.get('print') === '1') openPrintPreview(`/print/ticket/${ticket.data.id}`, `Pawn ticket ${ticket.data.receipt_no}`)
    if (action || params.get('print')) setParams({}, { replace: true })
  }, [ticket.data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (ticket.isPending) return <div className="grid place-items-center py-20"><Spinner /></div>
  if (ticket.isError || !ticket.data) return <p className="text-destructive">Ticket not found in this branch.</p>
  const t = ticket.data
  const s = asOf && projected.data ? projected.data : t.statement
  const early = !!t.scheme_version && earlyRates(t.scheme_version, t.principal_original).length > 0
  const active = t.status === 'active'
  const canReverse = can('pawn.reverse') && ['active', 'redeemed', 'renewed'].includes(t.status)
  const reversedIds = new Set(t.transactions?.map((x) => x.reversal_of_id))

  const done = (txnId: number) => {
    setDialog(null)
    openPrintPreview(`/print/transaction/${txnId}`, 'Receipt')
  }
  const refresh = () => qc.invalidateQueries({ queryKey: ['ticket', id] })
  const sendSlip = async (txnId: number, txnNo: string) => {
    if (!window.confirm(`Send the SMS slip for ${txnNo} to ${t.customer?.phone1}?`)) return
    try {
      const r = (await api.post<{ data: { status: string; error: string | null } }>(`/api/v1/pawn-transactions/${txnId}/sms`)).data.data
      if (r.status === 'sent') toast.success('SMS slip sent')
      else toast.error(r.error ?? 'The SMS slip was not sent')
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <div className="space-y-5">
      <Link to="/pawning/search" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Tickets
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Ticket {t.receipt_no}</h1>
            <Badge tone={statusTone(t.status)}>{t.status}</Badge>
            <Badge tone="primary">Scheme {t.scheme?.code}</Badge>
            {t.is_opening && <Badge>opening · old {t.legacy_receipt_no}</Badge>}
            {t.is_blocked && <Badge tone="danger">blocked</Badge>}
            {t.is_overdue && <Badge tone="danger">overdue</Badge>}
            {t.arrears_stage !== 'none' && <Badge tone="warning">{t.arrears_stage.replace('_', ' ')}</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            Stock {t.stock_no} · Ticket {t.ticket_no} · Branch {t.branch?.code} · Pawned {t.pawn_date}{t.created_by && ` by ${t.created_by}`}
          </p>
          {t.renewed_from && <p className="text-sm">Renewed from <Link className="text-primary hover:underline" to={`/pawning/tickets/${t.renewed_from.id}`}>receipt {t.renewed_from.receipt_no}</Link></p>}
          {t.renewed_to && <p className="text-sm">Renewed to <Link className="text-primary hover:underline" to={`/pawning/tickets/${t.renewed_to.id}`}>receipt {t.renewed_to.receipt_no}</Link></p>}
          {active && early && !t.is_blocked && <p className="mt-1 text-sm text-muted-foreground">Less than the interest is saved as a part payment. To pay the full interest or part of the loan, use “Take payment and renew”.</p>}
          {t.is_blocked && <p className="mt-1 text-sm text-destructive">Blocked: {t.block_reason}{early && ' · Unblock before renewing or redeeming. Part payments are still allowed.'}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {active && can('pawn.part_payment') && <Button onClick={() => setDialog('part-payment')}><Wallet className="size-4" /> Take payment</Button>}
          {active && can('pawn.renew') && <Button variant="secondary" disabled={t.is_blocked} onClick={() => setDialog('renewal')}><RefreshCw className="size-4" /> Take payment and renew</Button>}
          {active && can('pawn.redeem') && <Button variant="accent" disabled={t.is_blocked} onClick={() => setDialog('redeem')}><Banknote className="size-4" /> Redeem</Button>}
          <Button variant="secondary" onClick={() => openPrintPreview(`/print/ticket/${t.id}`, `Pawn ticket ${t.receipt_no}`)}><Printer className="size-4" /> Print ticket</Button>
          {active && can('pawn.block') && (
            t.is_blocked
              ? <Button variant="ghost" onClick={() => setDialog('unblock')}><Unlock className="size-4" /> Unblock</Button>
              : <Button variant="ghost" onClick={() => setDialog('block')}><Lock className="size-4" /> Block</Button>
          )}
          {canReverse && <Button variant="ghost" className="text-destructive" onClick={() => setDialog('reverse')}><Undo2 className="size-4" /> Reverse last</Button>}
        </div>
      </div>

      {active && <DayNotOpenNotice />}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-1">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{active ? 'Owed' : 'Final position'}</h2>
            {active && <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="h-8 w-40 text-xs" aria-label="Calculate as of date" />}
          </div>
          {active && s ? (
            <dl className="space-y-1 text-sm">
              <Row label="As of">{s.calculation_date} ({s.days} day{s.days === 1 ? '' : 's'})</Row>
              <Row label="Capital">{formatMoney(s.principal)}</Row>
              <Row label={interestLabel(s)}>{formatMoney(s.interest)}</Row>
              {Number(s.interest_part_paid) > 0 && <Row label="Interest already part paid">{formatMoney(s.interest_part_paid)}</Row>}
              <Row label="Service charge">{formatMoney(s.service_charge)}</Row>
              <Row label="Letter postage">{formatMoney(s.letter_charge)}</Row>
              <Row label="Arrears (excl. capital)">{formatMoney(s.arrears_total)}</Row>
              <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>To redeem</dt><dd className="tabular-nums">{formatMoney(s.redemption_total)}</dd></div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">This ticket is {t.status}. Capital now {formatMoney(t.principal_current)}.</p>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-2 text-sm font-semibold">Customer</h2>
          {t.customer && (
            <div className="space-y-1 text-sm">
              <Link to={`/customers/${t.customer.id}`} className="font-medium text-primary hover:underline">
                {[t.customer.title, t.customer.full_name].filter(Boolean).join(' ')}
              </Link>
              <p>NIC {t.customer.nic} · {t.customer.phone1}</p>
              <p className="text-muted-foreground">{t.customer.address}</p>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-2 text-sm font-semibold">Loan</h2>
          <dl className="space-y-1 text-sm">
            <Row label="Original loan">{formatMoney(t.principal_original)}</Row>
            <Row label="Current capital">{formatMoney(t.principal_current)}</Row>
            <Row label="Interest counted from">{t.cycle_start_date}</Row>
            {active && t.statement?.months_due === 0 && <Row label="Interest paid to">{t.statement.interest_covers_to}</Row>}
            <Row label="Maturity">{t.maturity_date} ({t.valid_months} mo)</Row>
            <Row label="Rate">{interestTerms(t) || `${Number(t.monthly_interest_rate)}% / month`}</Row>
            <Row label="Article value">{formatMoney(t.assessed_value)}</Row>
          </dl>
        </Card>
      </div>

      <RenewalHistory steps={t.renewals ?? []} currentId={t.id} />

      <Card>
        <h2 className="px-4 pt-4 text-sm font-semibold">Articles ({t.items?.length}) · {Number(t.net_weight).toFixed(3)} g net</h2>
        <Table className="mt-2">
          <thead><tr><Th>Category</Th><Th>Article</Th><Th>Karat</Th><Th>Condition</Th><Th>Qty</Th><Th className="text-right">Gross g</Th><Th className="text-right">Net g</Th><Th className="text-right">Density</Th><Th className="text-right">Value</Th><Th>Status</Th></tr></thead>
          <tbody>
            {t.items?.map((i) => (
              <tr key={i.id}>
                <Td>{i.category}</Td><Td>{i.article_type ?? i.description}</Td><Td>{i.karat}</Td><Td>{i.condition}</Td><Td>{i.quantity}</Td>
                <Td className="text-right tabular-nums">{Number(i.gross_weight).toFixed(3)}</Td>
                <Td className="text-right tabular-nums">{Number(i.net_weight).toFixed(3)}</Td>
                <Td className="text-right tabular-nums">{i.density_reading != null ? Number(i.density_reading) : <span className="text-muted-foreground">—</span>}</Td>
                <Td className="text-right tabular-nums">{formatMoney(i.assessed_value)}</Td>
                <Td><Badge>{itemStatusLabel(i.status)}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card>
        <h2 className="px-4 pt-4 text-sm font-semibold">Transactions</h2>
        <Table className="mt-2">
          <thead><tr><Th>Date</Th><Th>No.</Th><Th>Type</Th><Th className="text-right">Days</Th><Th className="text-right">Interest</Th><Th className="text-right">Charges</Th><Th className="text-right">Cash in</Th><Th className="text-right">Cash out</Th><Th className="text-right">Capital after</Th><Th>By</Th><Th /></tr></thead>
          <tbody>
            {t.transactions?.map((x) => (
              <tr key={x.id}>
                <Td className="text-xs whitespace-nowrap">{new Date(x.txn_at).toLocaleString()}</Td>
                <Td className="font-mono text-xs">{x.txn_no}</Td>
                <Td>{txnLabel[x.type] ?? x.type}{reversedIds.has(x.id) && <> <Badge tone="warning">reversed</Badge></>}</Td>
                <Td className="text-right">{x.interest_days || ''}</Td>
                <Td className="text-right tabular-nums">{Number(x.interest_paid) ? formatMoney(x.interest_paid) : ''}</Td>
                <Td className="text-right tabular-nums">{Number(x.service_charge) + Number(x.postage_charge) + Number(x.stamp_duty) ? formatMoney(Number(x.service_charge) + Number(x.postage_charge) + Number(x.stamp_duty)) : ''}</Td>
                <Td className="text-right tabular-nums text-success">{Number(x.cash_received) ? formatMoney(x.cash_received) : ''}</Td>
                <Td className="text-right tabular-nums text-destructive">{Number(x.cash_paid) ? formatMoney(x.cash_paid) : ''}</Td>
                <Td className="text-right tabular-nums font-medium">{formatMoney(x.principal_after)}</Td>
                <Td className="text-xs">{x.created_by}</Td>
                <Td className="whitespace-nowrap">
                  {x.type !== 'rounding' && x.type !== 'renewal_in' && (
                    <Button size="sm" variant="ghost" onClick={() => openPrintPreview(`/print/transaction/${x.id}`, 'Receipt')} aria-label="Print receipt"><Printer className="size-3.5" /></Button>
                  )}
                  {can('sms.send') && SMS_SLIP_TYPES.includes(x.type) && (
                    <Button size="sm" variant="ghost" onClick={() => sendSlip(x.id, x.txn_no)} aria-label="Send SMS slip" title="Send SMS slip"><MessageSquare className="size-3.5" /></Button>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {(t.events?.length ?? 0) > 0 && (
        <Card className="p-5">
          <h2 className="mb-2 text-sm font-semibold">History</h2>
          <ol className="space-y-1.5 text-sm">
            {t.events?.map((e, i) => (
              <li key={i} className="flex flex-wrap gap-x-3">
                <span className="w-40 text-xs text-muted-foreground">{new Date(e.at).toLocaleString()}</span>
                <span className="font-medium capitalize">{e.type.replace(/_/g, ' ')}</span>
                <span className="text-muted-foreground">{e.description}{e.user && ` · ${e.user}`}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {canReverse && (
        <ReasonDialog
          open={dialog === 'reverse'}
          onClose={() => setDialog(null)}
          title="Reverse the last transaction"
          description="For a mistake. The last pawn, opening entry, payment, renewal or redemption of this loan is undone and its cash entry is reversed today. Reversing a renewal cancels the new receipt and reopens the old one. Both entries stay in the history."
          confirmLabel="Reverse"
          danger
          onConfirm={async (reason) => {
            try {
              const r = (await api.post<{ data: PawnTicket }>(`/api/v1/loans/${t.id}/reverse`, { reason })).data.data
              toast.success(r.status === 'cancelled' ? 'Loan cancelled' : 'Transaction reversed')
              setDialog(null)
              void qc.invalidateQueries({ queryKey: ['ticket'] })
              void qc.invalidateQueries({ queryKey: ['tickets'] })
              // Undoing a renewal makes the old receipt current again.
              if (r.id !== t.id) navigate(`/pawning/tickets/${r.id}`)
            } catch (e) { toast.error(errorMessage(e)) }
          }}
        />
      )}

      {active && (
        <>
          <TakePaymentDialog ticket={t} open={dialog === 'part-payment'} onClose={() => setDialog(null)} onDone={done} />
          <RenewLoanDialog ticket={t} open={dialog === 'renewal'} onClose={() => setDialog(null)} onDone={done} />
          <RedemptionDialog ticket={t} open={dialog === 'redeem'} onClose={() => setDialog(null)} onDone={done} />
          <ReasonDialog
            open={dialog === 'block' || dialog === 'unblock'}
            onClose={() => setDialog(null)}
            title={dialog === 'block' ? 'Block ticket' : 'Unblock ticket'}
            description={dialog !== 'block' ? 'Allow redemption and renewal again.' : 'A blocked ticket cannot be redeemed or renewed. Part payments are still allowed.'}
            confirmLabel={dialog === 'block' ? 'Block' : 'Unblock'}
            danger={dialog === 'block'}
            onConfirm={async (reason) => {
              try {
                await api.put(`/api/v1/pawn-tickets/${t.id}/block`, { blocked: dialog === 'block', reason })
                toast.success(dialog === 'block' ? 'Ticket blocked' : 'Ticket unblocked')
                setDialog(null)
                refresh()
              } catch (e) { toast.error(errorMessage(e)) }
            }}
          />
        </>
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </div>
  )
}
