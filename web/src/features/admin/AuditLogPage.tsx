import { Badge, PageHeader } from '@/components/ui'
import { DataTable } from '@/components/ui/DataTable'
import { useServerTable, type Column } from '@/lib/table'
import type { AuditLog } from '@/lib/types'

const TYPES = ['customer', 'user', 'branch', 'company', 'karat', 'pawn_scheme', 'article_category', 'article_type', 'article_condition', 'bank', 'bank_branch', 'account', 'sms_setting', 'sms_rule', 'sms_template']
const EVENTS = ['created', 'updated', 'deleted', 'login', 'logout', 'status_changed', 'role_changed', 'password_reset']

const eventTone = (e: string) =>
  e === 'created' ? 'success' : e === 'deleted' ? 'danger' : e.includes('login') || e.includes('logout') ? 'neutral' : 'primary'

const words = (s: string) => s.replace(/_/g, ' ')
const options = (list: string[]) => list.map((value) => ({ value, label: words(value) }))
const who = (l: AuditLog) => (l.user ? `${l.user.name} (${l.user.username})` : 'system')

const COLUMNS: Column<AuditLog>[] = [
  { id: 'created_at', header: 'When', sort: true, value: (l) => new Date(l.created_at).toLocaleString(), cell: (l) => new Date(l.created_at).toLocaleString(), className: 'text-xs' },
  { id: 'user', header: 'User', value: who, cell: (l) => (l.user ? who(l) : <span className="text-muted-foreground">system</span>) },
  { id: 'event', header: 'Event', sort: true, value: (l) => words(l.event), cell: (l) => <Badge tone={eventTone(l.event)}>{words(l.event)}</Badge> },
  { id: 'record', header: 'Record', value: (l) => `${words(l.auditable_type)} #${l.auditable_id}`, cell: (l) => `${words(l.auditable_type)} #${l.auditable_id}` },
  { id: 'ip_address', header: 'IP', sort: true, value: (l) => l.ip_address, cell: (l) => l.ip_address, className: 'font-mono text-xs' },
]

export function AuditLogPage() {
  const table = useServerTable<AuditLog>({ id: 'audit-logs', queryKey: ['audit-logs'], url: '/api/v1/admin/audit-logs', defaults: { type: '', event: '', from: '', to: '' } })

  return (
    <div>
      <PageHeader title="Audit log" description="Who changed what, and when. Passwords are never recorded." />
      <DataTable
        table={table}
        columns={COLUMNS}
        rowKey={(l) => l.id}
        noun="entries"
        searchPlaceholder="User name or username…"
        filters={[
          { key: 'type', label: 'Record', type: 'select', options: options(TYPES) },
          { key: 'event', label: 'Event', type: 'select', options: options(EVENTS) },
          { key: 'from', label: 'From', type: 'date' },
          { key: 'to', label: 'To', type: 'date' },
        ]}
        expand={(l) => (l.old_values || l.new_values ? <Diff before={l.old_values} after={l.new_values} /> : null)}
      />
    </div>
  )
}

function Diff({ before, after }: { before: Record<string, unknown> | null; after: Record<string, unknown> | null }) {
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]))
  const show = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  return (
    <table className="text-xs">
      <thead>
        <tr className="text-muted-foreground"><th className="pr-6 text-left">Field</th><th className="pr-6 text-left">Before</th><th className="text-left">After</th></tr>
      </thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <td className="pr-6 font-mono">{k}</td>
            <td className="pr-6 text-destructive">{before ? show(before[k]) : ''}</td>
            <td className="text-success">{after ? show(after[k]) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
