import { Pencil, Plus } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Badge, Button, Checkbox, Dialog, Field, Input, PageHeader, Select } from '@/components/ui'
import { DataTable, type Option } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { useApiMutation, useApiQuery } from '@/lib/hooks'
import { useClientTable, type CellValue, type Column } from '@/lib/table'

export type FieldDef = {
  name: string
  label: string
  type?: 'text' | 'select' | 'checkbox'
  options?: { value: string; label: string }[]
  required?: boolean
  /** Shown only when creating (e.g. a permanent code). */
  createOnly?: boolean
  hint?: string
}

/** `value` is the plain value for sorting and export; `render` is only needed when it should look different. */
export type ColumnDef<T> = { label: string; value: (row: T) => CellValue; render?: (row: T) => ReactNode; align?: 'right'; className?: string }

export type MasterFilter<T> = { key: string; label: string; options: Option[]; value: (row: T) => string }

const statusOf = (r: { is_active?: boolean }) => (r.is_active === false ? 'inactive' : 'active')

/**
 * List + add/edit dialog for small master tables (categories, conditions,
 * branches, ...). Rows are never deleted — use the Active checkbox.
 */
export function SimpleMasterPage<T extends { id: number; is_active?: boolean }>({
  title,
  description,
  endpoint,
  queryKey,
  permission,
  columns,
  fields,
  filters = [],
  searchText,
  extraInvalidate = [['lookups']],
}: {
  title: string
  description?: string
  endpoint: string
  queryKey: string
  permission: string
  columns: ColumnDef<T>[]
  fields: FieldDef[]
  filters?: MasterFilter<T>[]
  searchText: (row: T) => string
  extraInvalidate?: string[][]
}) {
  const { can } = useAuth()
  const list = useApiQuery<T[]>([queryKey], endpoint)
  const [editing, setEditing] = useState<T | 'new' | null>(null)

  const tableColumns: Column<T>[] = [
    ...columns.map((c): Column<T> => ({ id: c.label, header: c.label, value: c.value, cell: c.render ?? c.value, align: c.align, className: c.className })),
    { id: 'status', header: 'Status', value: statusOf, cell: (r) => <Badge dot tone={r.is_active === false ? 'neutral' : 'success'}>{statusOf(r)}</Badge> },
    { id: 'actions', header: '', className: 'text-right', cell: (r) => can(permission) && <Button size="sm" variant="ghost" onClick={() => setEditing(r)} aria-label="Edit"><Pencil className="size-4" /></Button> },
  ]
  const table = useClientTable<T>({
    id: queryKey, data: list.data, query: list, columns: tableColumns, search: searchText, tab: 'status',
    facets: { status: statusOf, ...Object.fromEntries(filters.map((f) => [f.key, f.value])) },
  })

  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={can(permission) && <Button onClick={() => setEditing('new')}><Plus className="size-4" /> Add</Button>}
      />
      <DataTable
        table={table}
        columns={tableColumns}
        rowKey={(r) => r.id}
        empty="Nothing here yet"
        tabs={{ key: 'status', options: [{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] }}
        filters={filters.map((f) => ({ key: f.key, label: f.label, type: 'select', options: f.options }))}
        rowClassName={(r) => (r.is_active === false ? 'opacity-60' : undefined)}
      />

      <EditDialog
        row={editing}
        onClose={() => setEditing(null)}
        endpoint={endpoint}
        fields={fields}
        invalidate={[[queryKey], ...extraInvalidate]}
        title={title}
      />
    </div>
  )
}

function EditDialog<T extends { id: number }>({
  row,
  onClose,
  endpoint,
  fields,
  invalidate,
  title,
}: {
  row: T | 'new' | null
  onClose: () => void
  endpoint: string
  fields: FieldDef[]
  invalidate: string[][]
  title: string
}) {
  const isNew = row === 'new'
  const [form, setForm] = useState<Record<string, string | boolean>>({})
  const save = useApiMutation<Record<string, unknown>>({
    method: isNew ? 'post' : 'put',
    url: () => (isNew ? endpoint : `${endpoint}/${(row as T).id}`),
    invalidate,
    success: 'Saved',
    onSuccess: onClose,
  })

  useEffect(() => {
    if (!row) return
    const f: Record<string, string | boolean> = {}
    fields.forEach((d) => {
      const v = isNew ? undefined : (row as Record<string, unknown>)[d.name]
      f[d.name] = d.type === 'checkbox' ? (v ?? true) as boolean : v == null ? (d.options?.[0]?.value ?? '') : String(v)
    })
    setForm(f)
    save.clearErrors()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row])

  const visible = fields.filter((f) => !(f.createOnly && !isNew))
  const submit = () =>
    save.mutate(Object.fromEntries(visible.map((f) => [f.name, form[f.name] === '' ? null : form[f.name]])))

  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      size="sm"
      title={isNew ? `Add — ${title}` : `Edit — ${title}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save</Button></>}
    >
      <div className="space-y-4">
        {visible.map((f) =>
          f.type === 'checkbox' ? (
            <Checkbox
              key={f.name}
              label={f.label}
              checked={!!form[f.name]}
              onChange={(e) => setForm((x) => ({ ...x, [f.name]: e.target.checked }))}
            />
          ) : (
            <Field key={f.name} label={f.label} required={f.required} hint={f.hint} error={save.fieldErrors[f.name]}>
              {f.type === 'select' ? (
                <Select value={String(form[f.name] ?? '')} onChange={(e) => setForm((x) => ({ ...x, [f.name]: e.target.value }))}>
                  {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              ) : (
                <Input
                  value={String(form[f.name] ?? '')}
                  onChange={(e) => setForm((x) => ({ ...x, [f.name]: e.target.value }))}
                  aria-invalid={!!save.fieldErrors[f.name]}
                />
              )}
            </Field>
          ),
        )}
      </div>
    </Dialog>
  )
}
