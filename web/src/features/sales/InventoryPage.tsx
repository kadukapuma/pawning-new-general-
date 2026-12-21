import { useQueryClient } from '@tanstack/react-query'
import { Pencil, ShoppingCart } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge, Button, Card, Dialog, Field, Input, PageHeader } from '@/components/ui'
import { DataTable } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { useLookups } from '@/lib/hooks'
import { useServerTable, type Column, type TableMeta } from '@/lib/table'
import { formatMoney } from '@/lib/utils'

export type StockItem = {
  id: number
  item_code: string
  barcode: string
  status: 'in_stock' | 'sold'
  category: string | null
  article_type: string | null
  karat: string | null
  description: string | null
  quantity: number
  gross_weight: string
  net_weight: string
  cost_price: string
  sale_price: string
  received_at: string | null
  sold_at: string | null
  receipt_no: string | null
}

type StockMeta = TableMeta & { totals: { items: number; cost: string; sale: string; weight: string } }

export function InventoryPage() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const { data: lookups } = useLookups()
  const [pricing, setPricing] = useState<StockItem | null>(null)
  const table = useServerTable<StockItem>({ id: 'inventory', queryKey: ['inventory'], url: '/api/v1/inventory', defaults: { status: 'in_stock', category_id: '' } })
  const t = (table.meta as StockMeta | undefined)?.totals

  const article = (i: StockItem) => `${i.article_type ?? i.category ?? ''}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`
  const columns: Column<StockItem>[] = [
    { id: 'item_code', header: 'Code', sort: true, value: (i) => i.item_code, cell: (i) => i.item_code, className: 'font-mono text-xs' },
    { id: 'barcode', header: 'Barcode', value: (i) => i.barcode, cell: (i) => i.barcode, className: 'font-mono text-xs', defaultHidden: true },
    { id: 'article', header: 'Article', value: article, cell: article, className: 'font-medium' },
    { id: 'category', header: 'Category', value: (i) => i.category, cell: (i) => i.category, defaultHidden: true },
    { id: 'karat', header: 'Karat', value: (i) => i.karat, cell: (i) => i.karat },
    { id: 'net_weight', header: 'Net g', sort: true, align: 'right', value: (i) => Number(i.net_weight), cell: (i) => Number(i.net_weight).toFixed(3) },
    { id: 'gross_weight', header: 'Gross g', align: 'right', value: (i) => Number(i.gross_weight), cell: (i) => Number(i.gross_weight).toFixed(3), defaultHidden: true },
    { id: 'receipt_no', header: 'From ticket', value: (i) => i.receipt_no, cell: (i) => i.receipt_no, className: 'font-mono text-xs' },
    { id: 'received_at', header: 'Received', sort: true, value: (i) => i.received_at?.slice(0, 10), cell: (i) => i.received_at?.slice(0, 10), defaultHidden: true },
    { id: 'cost_price', header: 'Cost', sort: true, align: 'right', value: (i) => Number(i.cost_price), cell: (i) => formatMoney(i.cost_price) },
    { id: 'sale_price', header: 'Sale price', sort: true, align: 'right', value: (i) => Number(i.sale_price), cell: (i) => formatMoney(i.sale_price), className: 'font-medium' },
    { id: 'status', header: 'Status', value: (i) => i.status.replace('_', ' '), cell: (i) => <Badge dot tone={i.status === 'in_stock' ? 'success' : 'neutral'}>{i.status.replace('_', ' ')}</Badge> },
    {
      id: 'actions', header: '', className: 'text-right',
      cell: (i) => i.status === 'in_stock' && can('sales.void') && <Button size="sm" variant="ghost" onClick={() => setPricing(i)} aria-label="Change price"><Pencil className="size-4" /></Button>,
    },
  ]

  return (
    <div>
      <PageHeader
        title="Sale stock"
        description="Forfeited articles available for sale. Cost = forfeited capital; sale price = karat sale rate at transfer (managers can re-price)."
        actions={can('sales.create') && <Button onClick={() => navigate('/sales/new')}><ShoppingCart className="size-4" /> New sale</Button>}
      />

      {t && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Card className="p-4"><p className="text-xs text-muted-foreground">Items</p><p className="text-lg font-semibold">{t.items}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Net weight</p><p className="text-lg font-semibold">{Number(t.weight).toFixed(3)} g</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Cost</p><p className="text-lg font-semibold">{formatMoney(t.cost)}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Sale value</p><p className="text-lg font-semibold">{formatMoney(t.sale)}</p></Card>
        </div>
      )}

      <DataTable
        table={table}
        columns={columns}
        rowKey={(i) => i.id}
        noun="items"
        selectable
        searchPlaceholder="Item code, barcode or description…"
        tabs={{ key: 'status', options: [{ value: 'in_stock', label: 'In stock' }, { value: 'sold', label: 'Sold' }] }}
        filters={[{ key: 'category_id', label: 'Category', type: 'select', options: (lookups?.article_categories ?? []).map((c) => ({ value: String(c.id), label: c.name })) }]}
      />
      <PriceDialog item={pricing} onClose={() => setPricing(null)} />
    </div>
  )
}

function PriceDialog({ item, onClose }: { item: StockItem | null; onClose: () => void }) {
  const qc = useQueryClient()
  const [price, setPrice] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    try {
      await api.put(`/api/v1/inventory/${item!.id}/price`, { sale_price: price })
      toast.success('Price updated')
      qc.invalidateQueries({ queryKey: ['inventory'] })
      onClose()
    } catch (e) { toast.error(errorMessage(e)) } finally { setSaving(false) }
  }
  return (
    <Dialog
      open={!!item}
      onClose={onClose}
      size="sm"
      title={`Sale price — ${item?.item_code ?? ''}`}
      description={item ? `Cost ${formatMoney(item.cost_price)}. Current price ${formatMoney(item.sale_price)}.` : undefined}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={!Number(price)} onClick={save}>Save</Button></>}
    >
      <Field label="New sale price (Rs.)">
        <Input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} autoFocus />
      </Field>
      {item && Number(price) > 0 && Number(price) < Number(item.cost_price) && <p className="mt-2 text-sm text-destructive">Below cost — this sale will make a loss.</p>}
    </Dialog>
  )
}
