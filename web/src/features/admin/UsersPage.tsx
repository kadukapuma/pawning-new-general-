import { KeyRound, Pencil, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button, Checkbox, Dialog, Field, Input, PageHeader, Select } from '@/components/ui'
import { DataTable, PersonCell } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { useApiMutation, useApiQuery, useLookups } from '@/lib/hooks'
import { useClientTable, type Column } from '@/lib/table'
import type { AdminUser } from '@/lib/types'

export const roleLabel = (r: string | null) => (r ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

const branchOf = (u: AdminUser) => (u.branch ? `${u.branch.code} · ${u.branch.name}` : '')
const userStatus = (u: AdminUser) => (u.is_active ? 'active' : 'inactive')

export function UsersPage() {
  const users = useApiQuery<AdminUser[]>(['admin-users'], '/api/v1/admin/users')
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null)
  const [resetting, setResetting] = useState<AdminUser | null>(null)

  const columns: Column<AdminUser>[] = [
    { id: 'name', header: 'Name', value: (u) => u.name, cell: (u) => <PersonCell name={u.name} sub={u.username} /> },
    { id: 'username', header: 'Username', value: (u) => u.username, cell: (u) => u.username, className: 'font-mono text-xs', defaultHidden: true },
    { id: 'role', header: 'Role', value: (u) => roleLabel(u.role), cell: (u) => <Badge tone="primary">{roleLabel(u.role)}</Badge> },
    {
      id: 'branch', header: 'Home branch', value: branchOf,
      cell: (u) => <>{branchOf(u)}{u.branch_ids.length > 0 && <span className="text-xs text-muted-foreground" title="Extra branches"> +{u.branch_ids.length}</span>}</>,
    },
    { id: 'phone', header: 'Phone', value: (u) => u.phone, cell: (u) => u.phone, defaultHidden: true },
    { id: 'email', header: 'Email', value: (u) => u.email, cell: (u) => u.email, defaultHidden: true },
    { id: 'last_login_at', header: 'Last sign-in', value: (u) => u.last_login_at, cell: (u) => (u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'never'), className: 'text-xs text-muted-foreground' },
    { id: 'status', header: 'Status', value: userStatus, cell: (u) => <Badge dot tone={u.is_active ? 'success' : 'neutral'}>{userStatus(u)}</Badge> },
    {
      id: 'actions', header: '', className: 'text-right',
      cell: (u) => (
        <>
          <Button size="sm" variant="ghost" onClick={() => setResetting(u)} aria-label="Reset password"><KeyRound className="size-4" /></Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(u)} aria-label="Edit"><Pencil className="size-4" /></Button>
        </>
      ),
    },
  ]
  const table = useClientTable({
    id: 'users', data: users.data, query: users, columns, tab: 'status',
    search: (u) => `${u.username} ${u.name} ${roleLabel(u.role)} ${branchOf(u)}`,
    facets: { status: userStatus, role: (u) => u.role ?? '', branch: (u) => branchOf(u) },
  })
  const choices = (values: string[]) => [...new Set(values.filter(Boolean))].sort()

  return (
    <div>
      <PageHeader
        title="Users"
        description="Each user has one role and a home branch, and may be granted extra branches. Users are deactivated, never deleted."
        actions={<Button onClick={() => setEditing('new')}><Plus className="size-4" /> New user</Button>}
      />
      <DataTable
        table={table}
        columns={columns}
        rowKey={(u) => u.id}
        noun="users"
        searchPlaceholder="Name, username, role…"
        tabs={{ key: 'status', options: [{ value: '', label: 'All users' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] }}
        filters={[
          { key: 'role', label: 'Role', type: 'select', options: choices((users.data ?? []).map((u) => u.role ?? '')).map((r) => ({ value: r, label: roleLabel(r) })) },
          { key: 'branch', label: 'Branch', type: 'select', options: choices((users.data ?? []).map(branchOf)).map((b) => ({ value: b, label: b })) },
        ]}
        rowClassName={(u) => (u.is_active ? undefined : 'opacity-60')}
      />
      <UserDialog user={editing} onClose={() => setEditing(null)} />
      <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />
    </div>
  )
}

function UserDialog({ user, onClose }: { user: AdminUser | 'new' | null; onClose: () => void }) {
  const { data: lookups } = useLookups()
  const { user: me } = useAuth()
  const isNew = user === 'new'
  const blank = { username: '', name: '', email: '', phone: '', password: '', branch_id: '', role: 'cashier', branch_ids: [] as number[], loan_limit: '', is_active: true }
  const [f, setF] = useState(blank)

  const save = useApiMutation<Record<string, unknown>>({
    method: isNew ? 'post' : 'put',
    url: () => (isNew ? '/api/v1/admin/users' : `/api/v1/admin/users/${(user as AdminUser).id}`),
    invalidate: [['admin-users']],
    success: isNew ? 'User created' : 'User updated',
    onSuccess: onClose,
  })

  useEffect(() => {
    if (!user) return
    setF(
      user === 'new'
        ? { ...blank, branch_id: String(lookups?.branches[0]?.id ?? '') }
        : { ...blank, username: user.username, name: user.name, email: user.email ?? '', phone: user.phone ?? '', branch_id: String(user.branch?.id ?? ''), role: user.role ?? 'cashier', branch_ids: user.branch_ids, loan_limit: user.loan_limit ?? '', is_active: user.is_active },
    )
    save.clearErrors()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  const e = save.fieldErrors
  const roles = (lookups?.roles ?? []).filter((r) => r !== 'super_admin' || me?.roles.includes('super_admin'))
  const submit = () => {
    const body: Record<string, unknown> = {
      name: f.name, email: f.email || null, phone: f.phone || null, branch_id: Number(f.branch_id),
      role: f.role, branch_ids: f.branch_ids.filter((id) => id !== Number(f.branch_id)),
      loan_limit: f.loan_limit || null, is_active: f.is_active,
    }
    if (isNew) Object.assign(body, { username: f.username, password: f.password })
    save.mutate(body)
  }

  return (
    <Dialog
      open={!!user}
      onClose={onClose}
      title={isNew ? 'New user' : `Edit ${(user as AdminUser)?.username}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {isNew && (
          <Field label="Username" required error={e.username} hint="Letters, numbers, - and _">
            <Input value={f.username} onChange={(ev) => setF({ ...f, username: ev.target.value })} autoComplete="off" />
          </Field>
        )}
        <Field label="Full name" required error={e.name}>
          <Input value={f.name} onChange={(ev) => setF({ ...f, name: ev.target.value })} />
        </Field>
        {isNew && (
          <Field label="Password" required error={e.password} hint="At least 10 characters with letters and numbers">
            <Input type="password" value={f.password} onChange={(ev) => setF({ ...f, password: ev.target.value })} autoComplete="new-password" />
          </Field>
        )}
        <Field label="Role" required error={e.role}>
          <Select value={f.role} onChange={(ev) => setF({ ...f, role: ev.target.value })}>
            {roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </Select>
        </Field>
        <Field label="Home branch" required error={e.branch_id}>
          <Select value={f.branch_id} onChange={(ev) => setF({ ...f, branch_id: ev.target.value })}>
            {lookups?.branches.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name}</option>)}
          </Select>
        </Field>
        <Field label="Email" error={e.email}><Input type="email" value={f.email} onChange={(ev) => setF({ ...f, email: ev.target.value })} /></Field>
        <Field label="Phone" error={e.phone}><Input value={f.phone} onChange={(ev) => setF({ ...f, phone: ev.target.value })} /></Field>
        {me?.new_ticket_enabled && (
          <Field label="Loan limit (Rs.)" error={e.loan_limit} hint="New Ticket loans: larger loans need approval. Empty = no personal limit.">
            <Input type="number" min={0} value={f.loan_limit} onChange={(ev) => setF({ ...f, loan_limit: ev.target.value })} />
          </Field>
        )}
        <div className="space-y-1 sm:col-span-2">
          <p className="text-sm font-medium">Also allowed to work in</p>
          <div className="flex flex-wrap gap-4">
            {lookups?.branches.filter((b) => String(b.id) !== f.branch_id).map((b) => (
              <Checkbox
                key={b.id}
                label={`${b.code} · ${b.name}`}
                checked={f.branch_ids.includes(b.id)}
                onChange={(ev) => setF({ ...f, branch_ids: ev.target.checked ? [...f.branch_ids, b.id] : f.branch_ids.filter((x) => x !== b.id) })}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Super admin, head office and auditor can always use every branch.</p>
        </div>
        <Checkbox label="Active (can sign in)" checked={f.is_active} onChange={(ev) => setF({ ...f, is_active: ev.target.checked })} />
      </div>
    </Dialog>
  )
}

function ResetPasswordDialog({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const save = useApiMutation<{ password: string }>({
    method: 'put',
    url: () => `/api/v1/admin/users/${user?.id}/password`,
    success: 'Password changed',
    onSuccess: onClose,
  })
  useEffect(() => { if (user) setPassword('') }, [user])

  return (
    <Dialog
      open={!!user}
      onClose={onClose}
      size="sm"
      title={`Reset password — ${user?.username ?? ''}`}
      description="Give the new password to the user in person."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate({ password })}>Set password</Button></>}
    >
      <Field label="New password" required error={save.fieldErrors.password} hint="At least 10 characters with letters and numbers">
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </Field>
    </Dialog>
  )
}
