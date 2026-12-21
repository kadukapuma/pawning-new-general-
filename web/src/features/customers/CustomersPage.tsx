import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Button, PageHeader } from '@/components/ui'
import { DataTable, PersonCell } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { useLookups } from '@/lib/hooks'
import { useServerTable, type Column } from '@/lib/table'
import type { Customer, CustomerStatus } from '@/lib/types'
import { CustomerFormDialog } from './CustomerFormDialog'

export const statusTone = (s: CustomerStatus) => (s === 'active' ? 'success' : s === 'blacklisted' ? 'danger' : 'neutral')

const fullName = (c: Customer) => [c.title, c.full_name].filter(Boolean).join(' ')

const COLUMNS: Column<Customer>[] = [
  { id: 'name', header: 'Name', sort: true, value: fullName, cell: (c) => <PersonCell name={fullName(c)} /> },
  { id: 'code', header: 'Code', sort: true, value: (c) => c.code, cell: (c) => c.code, className: 'font-mono text-xs' },
  { id: 'nic', header: 'NIC', sort: true, value: (c) => c.nic, cell: (c) => c.nic, className: 'font-mono text-xs' },
  { id: 'phone', header: 'Mobile', sort: true, value: (c) => c.phone1, cell: (c) => c.phone1 },
  { id: 'phone2', header: 'Other phone', value: (c) => c.phone2, cell: (c) => c.phone2, defaultHidden: true },
  { id: 'email', header: 'Email', value: (c) => c.email, cell: (c) => c.email, defaultHidden: true },
  { id: 'address', header: 'Address', value: (c) => [c.address_line1, c.address_line2].filter(Boolean).join(', '), cell: (c) => [c.address_line1, c.address_line2].filter(Boolean).join(', '), defaultHidden: true },
  { id: 'city', header: 'City', sort: true, value: (c) => c.city, cell: (c) => c.city },
  { id: 'branch', header: 'Branch', value: (c) => c.branch?.name, cell: (c) => c.branch?.name },
  { id: 'created_at', header: 'Registered', sort: true, value: (c) => c.created_at?.slice(0, 10), cell: (c) => c.created_at?.slice(0, 10), defaultHidden: true },
  { id: 'status', header: 'Status', sort: true, value: (c) => c.status, cell: (c) => <Badge dot tone={statusTone(c.status)}>{c.status}</Badge> },
]

export function CustomersPage() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const { data: lookups } = useLookups()
  const [creating, setCreating] = useState(false)
  const table = useServerTable<Customer>({ id: 'customers', queryKey: ['customers'], url: '/api/v1/customers', defaults: { status: '', branch_id: '' } })
  const q = table.q.trim()

  return (
    <div>
      <PageHeader
        title="Customers"
        description="One record per person across all branches. Search by NIC, name, code or phone."
        actions={
          can('customers.manage') && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New customer
            </Button>
          )
        }
      />

      <DataTable
        table={table}
        columns={COLUMNS}
        rowKey={(c) => c.id}
        noun="customers"
        selectable
        autoFocusSearch
        searchPlaceholder="NIC, name, code or phone…"
        tabs={{ key: 'status', options: [
          { value: '', label: 'All customers' },
          { value: 'active', label: 'Active' },
          { value: 'inactive', label: 'Inactive' },
          { value: 'blacklisted', label: 'Blacklisted' },
        ] }}
        filters={[{ key: 'branch_id', label: 'Branch', type: 'select', options: (lookups?.branches ?? []).map((b) => ({ value: String(b.id), label: `${b.code} · ${b.name}` })) }]}
        onRowClick={(c) => navigate(`/customers/${c.id}`)}
      />

      <CustomerFormDialog
        open={creating}
        onClose={() => setCreating(false)}
        initialNic={/^[0-9]{9,12}[vVxX]?$/.test(q) ? q.toUpperCase() : undefined}
        onSaved={(c) => navigate(`/customers/${c.id}`)}
      />
    </div>
  )
}
