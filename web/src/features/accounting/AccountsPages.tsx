import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button, Checkbox, Dialog, Field, Input, PageHeader, Select } from '@/components/ui'
import { DataTable } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { ReasonDialog } from '@/features/pawning/ActionDialogs'
import { api, errorMessage } from '@/lib/api'
import { useApiMutation } from '@/lib/hooks'
import { useClientTable, useServerTable, type Column } from '@/lib/table'
import { cn, formatMoney } from '@/lib/utils'
import { AccountSelect, today } from './shared'

/* ================================================================ Chart of accounts */

type Group = { id: number; code: string; name: string; type: string; parent_id: number | null }
type Acc = { id: number; code: string; name: string; account_group_id: number; type: string; normal_balance: string; is_system: boolean; system_key: string | null; is_active: boolean; is_cash: boolean; is_bank: boolean; opening_balance: string; balance: string }

export function ChartOfAccountsPage() {
  const { can } = useAuth()
  const [editing, setEditing] = useState<Acc | 'new' | null>(null)
  const data = useQuery({
    queryKey: ['chart'],
    queryFn: async () => (await api.get<{ data: { groups: Group[]; accounts: Acc[] } }>('/api/v1/accounting/accounts')).data.data,
  })

  const groups = data.data?.groups ?? []
  // In group order; accounts keep the API's order inside their group.
  const accounts = groups.flatMap((g) => (data.data?.accounts ?? []).filter((a) => a.account_group_id === g.id))
  const groupOf = (a: Acc) => {
    const g = groups.find((x) => x.id === a.account_group_id)
    return g ? `${g.code} · ${g.name}` : ''
  }

  const columns: Column<Acc>[] = [
    { id: 'code', header: 'Code', value: (a) => a.code, cell: (a) => a.code, className: 'font-mono text-xs' },
    {
      id: 'name', header: 'Account', value: (a) => a.name,
      cell: (a) => <span className="inline-flex items-center gap-1.5"><span className="font-medium">{a.name}</span> {a.is_system && <Badge>system</Badge>} {a.is_bank && <Badge tone="primary">bank</Badge>} {a.is_cash && <Badge tone="primary">cash</Badge>}</span>,
    },
    { id: 'group', header: 'Group', value: groupOf, cell: groupOf, defaultHidden: true },
    { id: 'type', header: 'Type', value: (a) => a.type, cell: (a) => a.type, className: 'capitalize' },
    { id: 'balance', header: 'Balance', align: 'right', value: (a) => Number(a.balance), cell: (a) => <span className={cn(Number(a.balance) < 0 && 'text-destructive')}>{formatMoney(a.balance)}</span> },
    { id: 'status', header: 'Status', value: (a) => (a.is_active ? 'active' : 'inactive'), cell: (a) => <Badge dot tone={a.is_active ? 'success' : 'neutral'}>{a.is_active ? 'active' : 'inactive'}</Badge> },
    { id: 'actions', header: '', className: 'text-right', cell: (a) => can('accounts.manage') && <Button size="sm" variant="ghost" onClick={() => setEditing(a)} aria-label="Edit"><Pencil className="size-4" /></Button> },
  ]
  const table = useClientTable({
    id: 'accounts', data: accounts, query: data, columns, tab: 'type',
    search: (a) => `${a.code} ${a.name} ${groupOf(a)}`,
    facets: { type: (a) => a.type, status: (a) => (a.is_active ? 'active' : 'inactive') },
  })

  return (
    <div>
      <PageHeader
        title="Chart of accounts"
        description="Balances for the working branch as of today, shown in each account's normal direction. System accounts are used automatically by pawning, sales and banking."
        actions={can('accounts.manage') && <Button onClick={() => setEditing('new')}><Plus className="size-4" /> New account</Button>}
      />
      <DataTable
        table={table}
        columns={columns}
        rowKey={(a) => a.id}
        noun="accounts"
        searchPlaceholder="Code, account or group…"
        tabs={{ key: 'type', options: [
          { value: '', label: 'All accounts' },
          { value: 'asset', label: 'Assets' },
          { value: 'liability', label: 'Liabilities' },
          { value: 'equity', label: 'Equity' },
          { value: 'income', label: 'Income' },
          { value: 'expense', label: 'Expenses' },
        ] }}
        filters={[{ key: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] }]}
        groupBy={groupOf}
        rowClassName={(a) => (a.is_active ? undefined : 'opacity-60')}
      />
      <AccountDialog account={editing} groups={groups} onClose={() => setEditing(null)} />
    </div>
  )
}

function AccountDialog({ account, groups, onClose }: { account: Acc | 'new' | null; groups: Group[]; onClose: () => void }) {
  const isNew = account === 'new'
  const [f, setF] = useState({ code: '', name: '', account_group_id: '', opening_balance: '', is_active: true })
  const save = useApiMutation<Record<string, unknown>>({
    method: isNew ? 'post' : 'put',
    url: () => (isNew ? '/api/v1/accounting/accounts' : `/api/v1/accounting/accounts/${(account as Acc).id}`),
    invalidate: [['chart'], ['account-options']],
    success: 'Account saved',
    onSuccess: onClose,
  })
  const [last, setLast] = useState<unknown>(null)
  if (account !== last) {
    setLast(account)
    if (account) setF(isNew ? { code: '', name: '', account_group_id: '', opening_balance: '', is_active: true }
      : { code: account.code, name: account.name, account_group_id: String(account.account_group_id), opening_balance: account.opening_balance, is_active: account.is_active })
  }
  const e = save.fieldErrors

  return (
    <Dialog
      open={!!account}
      onClose={onClose}
      size="sm"
      title={isNew ? 'New account' : `Edit ${(account as Acc | null)?.code ?? ''}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate(isNew ? f : { name: f.name, is_active: f.is_active, opening_balance: f.opening_balance || 0 })}>Save</Button></>}
    >
      <div className="space-y-4">
        {isNew && (
          <>
            <Field label="Group" required error={e.account_group_id}>
              <Select value={f.account_group_id} onChange={(x) => setF({ ...f, account_group_id: x.target.value })}>
                <option value="">Select…</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name} ({g.type})</option>)}
              </Select>
            </Field>
            <Field label="Code" required error={e.code}><Input value={f.code} onChange={(x) => setF({ ...f, code: x.target.value })} /></Field>
          </>
        )}
        <Field label="Name" required error={e.name}><Input value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} /></Field>
        <Field label="Opening balance (company-wide)" error={e.opening_balance}><Input type="number" value={f.opening_balance} onChange={(x) => setF({ ...f, opening_balance: x.target.value })} /></Field>
        {account && account !== 'new' && !account.is_system && <Checkbox label="Active" checked={f.is_active} onChange={(x) => setF({ ...f, is_active: x.target.checked })} />}
      </div>
    </Dialog>
  )
}

/* ================================================================ Journals */

type JournalLine = { id: number; debit: string; credit: string; description: string | null; account: { code: string; name: string } }
type Journal = { id: number; entry_no: string; entry_date: string; narration: string; status: string; source_type: string | null; reversal_of_id: number | null; poster?: { name: string } | null; lines: JournalLine[] }

const journalTotal = (j: Journal) => j.lines.reduce((s, l) => s + Number(l.debit), 0)
const journalSource = (j: Journal) => j.source_type?.replace(/_/g, ' ') ?? 'manual'

function JournalLines({ lines }: { lines: JournalLine[] }) {
  return (
    <table className="w-full text-xs">
      <tbody>
        {lines.map((l) => (
          <tr key={l.id}>
            <td className="py-0.5 pr-4 font-mono">{l.account.code}</td>
            <td className={cn('pr-4', Number(l.credit) > 0 && 'pl-6')}>{l.account.name}</td>
            <td className="pr-4 text-muted-foreground">{l.description}</td>
            <td className="w-28 text-right tabular-nums">{Number(l.debit) > 0 ? formatMoney(l.debit) : ''}</td>
            <td className="w-28 text-right tabular-nums">{Number(l.credit) > 0 ? formatMoney(l.credit) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function JournalsPage() {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [reversing, setReversing] = useState<Journal | null>(null)

  const table = useServerTable<Journal>({ id: 'journals', queryKey: ['journals'], url: '/api/v1/accounting/journals', defaults: { manual: '', from: '', to: '' } })

  const columns: Column<Journal>[] = [
    { id: 'entry_no', header: 'Entry', sort: true, value: (j) => j.entry_no, cell: (j) => j.entry_no, className: 'font-mono text-xs' },
    { id: 'entry_date', header: 'Date', sort: true, value: (j) => j.entry_date.slice(0, 10), cell: (j) => j.entry_date.slice(0, 10) },
    { id: 'narration', header: 'Narration', sort: true, value: (j) => j.narration, cell: (j) => j.narration, className: 'min-w-64 whitespace-normal' },
    { id: 'source', header: 'Source', value: journalSource, cell: journalSource, className: 'text-xs capitalize' },
    { id: 'amount', header: 'Amount', align: 'right', value: journalTotal, cell: (j) => formatMoney(journalTotal(j)), className: 'font-medium' },
    { id: 'status', header: 'Status', value: (j) => j.status, cell: (j) => <Badge dot tone={j.status === 'reversed' ? 'danger' : 'success'}>{j.status}</Badge> },
    { id: 'poster', header: 'By', value: (j) => j.poster?.name, cell: (j) => j.poster?.name, className: 'text-xs' },
    {
      id: 'actions', header: '', className: 'text-right',
      cell: (j) => !j.source_type && j.status === 'posted' && !j.reversal_of_id && can('journals.manage') && (
        <Button size="sm" variant="ghost" onClick={() => setReversing(j)} aria-label="Reverse"><Ban className="size-4" /></Button>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Journal entries"
        description="Every money movement as a balanced double entry. Pawning, sales, vouchers and banking post here automatically; manual journals are for corrections and opening balances."
        actions={can('journals.manage') && <Button onClick={() => setCreating(true)}><Plus className="size-4" /> Manual journal</Button>}
      />
      <DataTable
        table={table}
        columns={columns}
        rowKey={(j) => j.id}
        noun="entries"
        searchPlaceholder="Entry no or narration…"
        filters={[
          { key: 'from', label: 'From', type: 'date' },
          { key: 'to', label: 'To', type: 'date' },
          { key: 'manual', label: 'Manual only', type: 'toggle' },
        ]}
        expand={(j) => <JournalLines lines={j.lines} />}
      />
      <JournalDialog open={creating} onClose={() => setCreating(false)} />
      <ReasonDialog
        open={!!reversing}
        onClose={() => setReversing(null)}
        title={`Reverse ${reversing?.entry_no ?? ''}`}
        description="Posts a mirror entry; the original stays visible as reversed."
        confirmLabel="Reverse"
        danger
        onConfirm={async (reason) => {
          try {
            await api.post(`/api/v1/accounting/journals/${reversing!.id}/reverse`, { reason })
            toast.success('Journal reversed')
            setReversing(null)
            qc.invalidateQueries({ queryKey: ['journals'] })
          } catch (e) { toast.error(errorMessage(e)) }
        }}
      />
    </div>
  )
}

type Line = { key: number; account_id: string; debit: string; credit: string; description: string }
let k = 1
const blankLine = (): Line => ({ key: k++, account_id: '', debit: '', credit: '', description: '' })

function JournalDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [date, setDate] = useState(today())
  const [narration, setNarration] = useState('')
  const [lines, setLines] = useState<Line[]>([blankLine(), blankLine()])
  const save = useApiMutation<Record<string, unknown>>({
    url: '/api/v1/accounting/journals',
    invalidate: [['journals'], ['chart']],
    success: 'Journal posted',
    onSuccess: () => { setLines([blankLine(), blankLine()]); setNarration(''); onClose() },
  })
  const dr = lines.reduce((s, l) => s + Number(l.debit || 0), 0)
  const cr = lines.reduce((s, l) => s + Number(l.credit || 0), 0)
  const set = (key: number, p: Partial<Line>) => setLines((x) => x.map((l) => (l.key === key ? { ...l, ...p } : l)))

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title="Manual journal"
      description="Debits must equal credits."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={dr <= 0 || Math.abs(dr - cr) > 0.001 || !narration} onClick={() => save.mutate({ entry_date: date, narration, lines: lines.filter((l) => l.account_id) })}>Post journal</Button></>}
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
          <Field label="Date" error={save.fieldErrors.entry_date}><Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Narration" required error={save.fieldErrors.narration}><Input value={narration} onChange={(e) => setNarration(e.target.value)} /></Field>
        </div>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-1">Account</th><th>Description</th><th className="w-32">Debit</th><th className="w-32">Credit</th><th /></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key}>
                <td className="p-1"><AccountSelect value={l.account_id} onChange={(v) => set(l.key, { account_id: v })} /></td>
                <td className="p-1"><Input value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} /></td>
                <td className="p-1"><Input type="number" min={0} value={l.debit} onChange={(e) => set(l.key, { debit: e.target.value, credit: '' })} /></td>
                <td className="p-1"><Input type="number" min={0} value={l.credit} onChange={(e) => set(l.key, { credit: e.target.value, debit: '' })} /></td>
                <td className="p-1"><Button size="sm" variant="ghost" disabled={lines.length <= 2} onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} aria-label="Remove line"><Trash2 className="size-4" /></Button></td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className="p-1"><Button size="sm" variant="secondary" onClick={() => setLines((x) => [...x, blankLine()])}><Plus className="size-4" /> Line</Button></td>
              <td className="p-1 text-right text-xs text-muted-foreground">Totals</td>
              <td className="p-1 tabular-nums">{formatMoney(dr)}</td>
              <td className="p-1 tabular-nums">{formatMoney(cr)}</td><td />
            </tr>
          </tbody>
        </table>
        {Math.abs(dr - cr) > 0.001 && <p className="text-sm text-destructive">Difference {formatMoney(Math.abs(dr - cr))}</p>}
        {save.fieldErrors.lines && <p className="text-sm text-destructive">{save.fieldErrors.lines}</p>}
      </div>
    </Dialog>
  )
}
