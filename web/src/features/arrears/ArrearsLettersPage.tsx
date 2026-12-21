import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Mail, Printer } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button, Input, PageHeader } from '@/components/ui'
import { DataTable } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { cn, formatMoney } from '@/lib/utils'
import { useClientTable, useRowSelection, type Column } from '@/lib/table'
import { reportSkipped, schemeFilter, ticketColumns, ticketText, type ArrearsRow, type Skipped, type TicketSummary } from './shared'
import { openPrintPreview } from '@/lib/print'

type DueRow = ArrearsRow & { due_date: string; printed: Record<string, string> }
type IssuedRow = { id: number; letter_no: number; issued_at: string; due_date: string; postage_charge: string; reprint_count: number; issued_by: string | null; current_cycle: boolean; ticket: TicketSummary }

const ordinal = ['', '1st', '2nd', '3rd']

const DUE: Column<DueRow>[] = [
  ...ticketColumns<DueRow>((r) => r),
  { id: 'due_date', header: 'Letter due', value: (r) => r.due_date, cell: (r) => r.due_date },
  { id: 'days_overdue', header: 'Days overdue', align: 'right', value: (r) => r.days_overdue, cell: (r) => r.days_overdue },
  { id: 'capital', header: 'Capital', align: 'right', value: (r) => Number(r.principal_current), cell: (r) => formatMoney(r.principal_current) },
  { id: 'arrears', header: 'Arrears', align: 'right', value: (r) => Number(r.arrears), cell: (r) => formatMoney(r.arrears) },
]

const ISSUED: Column<IssuedRow>[] = [
  ...ticketColumns<IssuedRow>((r) => r.ticket),
  { id: 'issued_at', header: 'Printed', value: (r) => r.issued_at, cell: (r) => new Date(r.issued_at).toLocaleString(), className: 'text-xs' },
  { id: 'issued_by', header: 'By', value: (r) => r.issued_by, cell: (r) => r.issued_by },
  { id: 'postage', header: 'Postage', align: 'right', value: (r) => Number(r.postage_charge), cell: (r) => formatMoney(r.postage_charge) },
  { id: 'reprints', header: 'Reprints', value: (r) => r.reprint_count, cell: (r) => <>{r.reprint_count} {!r.current_cycle && <Badge>paid since</Badge>}</> },
]

export function ArrearsLettersPage() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [letter, setLetter] = useState(1)
  const [view, setView] = useState<'due' | 'issued'>('due')
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10))
  const [busy, setBusy] = useState(false)
  const sel = useRowSelection<number>()

  const due = useQuery({
    queryKey: ['letters-due', letter],
    queryFn: async () => (await api.get<{ data: DueRow[] }>('/api/v1/arrears/letters/due', { params: { letter } })).data.data,
    enabled: view === 'due',
  })
  const issued = useQuery({
    queryKey: ['letters-issued', letter, from],
    queryFn: async () => (await api.get<{ data: IssuedRow[] }>('/api/v1/arrears/letters/issued', { params: { letter, from } })).data.data,
    enabled: view === 'issued',
  })

  const switchTo = (l: number, v: 'due' | 'issued') => { setLetter(l); setView(v); sel.clear() }

  const issueSelected = async () => {
    setBusy(true)
    try {
      const r = await api.post<{ data: { letter_ids: number[]; skipped: Skipped[] } }>('/api/v1/arrears/letters/issue', { letter_no: letter, ticket_ids: sel.ids() })
      reportSkipped(r.data.data.skipped)
      if (r.data.data.letter_ids.length) {
        toast.success(`${r.data.data.letter_ids.length} letter(s) issued`)
        openPrintPreview(`/print/letters?ids=${r.data.data.letter_ids.join(',')}`, 'Arrears letters')
      }
      sel.clear()
      qc.invalidateQueries({ queryKey: ['letters-due'] })
      qc.invalidateQueries({ queryKey: ['letters-issued'] })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const dueTable = useClientTable({ id: 'letters-due', data: due.data, query: due, columns: DUE, search: ticketText, facets: { scheme: (r) => r.scheme ?? '' } })
  const issuedTable = useClientTable({ id: 'letters-issued', data: issued.data, query: issued, columns: ISSUED, search: (r) => ticketText(r.ticket), facets: { scheme: (r) => r.ticket.scheme ?? '' } })

  return (
    <div>
      <PageHeader
        title="Arrears letters"
        description="Letter 1 is due on the maturity date; letters 2 and 3 a set number of days after the previous letter was printed. Postage is added to the ticket once per letter."
        actions={
          view === 'due' ? (
            can('arrears.issue_letters') && (
              <Button disabled={sel.selected.size === 0} loading={busy} onClick={issueSelected}>
                <Mail className="size-4" /> Issue & print {sel.selected.size || ''} {ordinal[letter]} letter{sel.selected.size === 1 ? '' : 's'}
              </Button>
            )
          ) : (
            <Button variant="secondary" disabled={sel.selected.size === 0} onClick={() => openPrintPreview(`/print/letters?ids=${sel.ids().join(',')}&reprint=1`, 'Arrears letters (reprint)')}>
              <Printer className="size-4" /> Reprint selected
            </Button>
          )
        }
      />

      <div className="mb-3 flex flex-wrap gap-2">
        {[1, 2, 3].map((l) => (
          <div key={l} className="flex overflow-hidden rounded-lg border">
            <button className={cn('px-3 py-1.5 text-sm', view === 'due' && letter === l ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary')} onClick={() => switchTo(l, 'due')}>
              {ordinal[l]} letter due
            </button>
            <button className={cn('border-l px-3 py-1.5 text-sm', view === 'issued' && letter === l ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary')} onClick={() => switchTo(l, 'issued')}>
              printed
            </button>
          </div>
        ))}
        {view === 'issued' && <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" aria-label="Printed since" />}
      </div>

      {view === 'due' ? (
        <DataTable
          key={`due-${letter}`}
          table={dueTable}
          columns={DUE}
          rowKey={(r) => r.id}
          noun="letters"
          empty={`No ${ordinal[letter]} letters due today`}
          searchPlaceholder="Receipt, NIC, name or mobile…"
          filters={[schemeFilter(due.data ?? [])]}
          selection={sel}
          onRowClick={(r) => sel.toggle(r.id)}
          exportName={`letter-${letter}-due`}
        />
      ) : (
        <DataTable
          key={`issued-${letter}`}
          table={issuedTable}
          columns={ISSUED}
          rowKey={(r) => r.id}
          noun="letters"
          empty="No letters printed in this period"
          searchPlaceholder="Receipt, NIC, name or mobile…"
          filters={[schemeFilter((issued.data ?? []).map((r) => r.ticket))]}
          selection={sel}
          onRowClick={(r) => sel.toggle(r.id)}
          rowClassName={(r) => (r.current_cycle ? undefined : 'opacity-60')}
          exportName={`letter-${letter}-printed`}
        />
      )}
    </div>
  )
}
