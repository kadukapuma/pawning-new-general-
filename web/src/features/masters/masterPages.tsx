import { useLookups } from '@/lib/hooks'
import type { ArticleCategory, ArticleCondition, ArticleType, BranchRef } from '@/lib/types'
import { SimpleMasterPage } from './SimpleMasterPage'

const metalOptions = [
  { value: 'gold', label: 'Gold' },
  { value: 'silver', label: 'Silver' },
  { value: 'other', label: 'Other' },
]

export function CategoriesPage() {
  return (
    <SimpleMasterPage<ArticleCategory>
      title="Item categories"
      description="Earring, chain, bangle… A SILVER category puts a pawn on the Silver scheme."
      endpoint="/api/v1/article-categories"
      queryKey="article-categories"
      permission="masters.manage"
      searchText={(r) => r.name}
      filters={[{ key: 'metal', label: 'Metal', options: metalOptions, value: (r) => r.metal }]}
      columns={[
        { label: 'Name', value: (r) => r.name, className: 'font-medium' },
        { label: 'Metal', value: (r) => r.metal, className: 'capitalize' },
        { label: 'Item types', value: (r) => r.types_count ?? 0, align: 'right' },
      ]}
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'metal', label: 'Metal', type: 'select', options: metalOptions },
        { name: 'is_active', label: 'Active', type: 'checkbox' },
      ]}
    />
  )
}

export function ArticleTypesPage() {
  const { data: lookups } = useLookups()
  const categoryOptions = (lookups?.article_categories ?? []).map((c) => ({ value: String(c.id), label: c.name }))

  return (
    <SimpleMasterPage<ArticleType>
      title="Item setup"
      description="Specific items within a category. Codes are assigned automatically."
      endpoint="/api/v1/article-types"
      queryKey="article-types"
      permission="masters.manage"
      searchText={(r) => `${r.code} ${r.name} ${r.sub_category ?? ''} ${r.category?.name ?? ''}`}
      columns={[
        { label: 'Code', value: (r) => r.code, className: 'font-mono text-xs' },
        { label: 'Name', value: (r) => r.name, className: 'font-medium' },
        { label: 'Category', value: (r) => r.category?.name },
        { label: 'Sub category', value: (r) => r.sub_category, render: (r) => r.sub_category || <span className="text-muted-foreground">—</span> },
      ]}
      filters={[{ key: 'category', label: 'Category', options: categoryOptions, value: (r) => String(r.category_id) }]}
      fields={[
        { name: 'category_id', label: 'Category', type: 'select', options: categoryOptions, required: true },
        { name: 'name', label: 'Name', required: true },
        { name: 'sub_category', label: 'Sub category', hint: 'Optional, e.g. Ladies, Gents, Kids.' },
        { name: 'is_active', label: 'Active', type: 'checkbox' },
      ]}
    />
  )
}

export function ConditionsPage() {
  return (
    <SimpleMasterPage<ArticleCondition>
      title="Item conditions"
      description="Condition recorded for each item when it is pawned."
      endpoint="/api/v1/article-conditions"
      queryKey="article-conditions"
      permission="masters.manage"
      searchText={(r) => r.name}
      columns={[{ label: 'Name', value: (r) => r.name, className: 'font-medium' }]}
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'is_active', label: 'Active', type: 'checkbox' },
      ]}
    />
  )
}

type AdminBranch = BranchRef & { address: string | null; phone: string | null; phone2: string | null; opened_on: string | null; is_active: boolean; users_count: number }

export function BranchesPage() {
  return (
    <SimpleMasterPage<AdminBranch>
      title="Branches"
      description="The 3-digit code is permanent — it is printed on documents and used in customer codes. New branches get their own document numbering."
      endpoint="/api/v1/admin/branches"
      queryKey="admin-branches"
      permission="branches.manage"
      searchText={(r) => `${r.code} ${r.name}`}
      columns={[
        { label: 'Code', value: (r) => r.code, className: 'font-mono' },
        { label: 'Name', value: (r) => r.name, className: 'font-medium' },
        { label: 'Address', value: (r) => r.address },
        { label: 'Phone', value: (r) => r.phone },
        { label: 'Users', value: (r) => r.users_count, align: 'right' },
      ]}
      fields={[
        { name: 'code', label: 'Code (3 digits)', required: true, createOnly: true },
        { name: 'name', label: 'Name', required: true },
        { name: 'address', label: 'Address' },
        { name: 'phone', label: 'Phone' },
        { name: 'phone2', label: 'Other phone' },
        { name: 'is_active', label: 'Active', type: 'checkbox' },
      ]}
    />
  )
}
