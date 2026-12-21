import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { Download, FileBarChart, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, Card, EmptyState, Input, PageHeader, Table, Td, Th } from '@/components/ui'
import { DataTable } from '@/components/ui/DataTable'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { useClientTable, type CellValue, type Column as TableColumn } from '@/lib/table'
import { cn, formatMoney } from '@/lib/utils'
import { printCurrentPage } from '@/lib/print'

type Column = { key: string; label: string; type: 'text' | 'date' | 'money' | 'weight' | 'int' }
type Report = { report: string; title: string; from: string; to: string; columns: Column[]; rows: Record<string, unknown>[]; totals: Record<string, string | number> }

const today = () => new Date().toISOString().slice(0, 10)
const monthStart = () => today().slice(0, 8) + '01'

function fmt(v: unknown, type: Column['type']) {
  if (v === null || v === undefined || v === '') return ''
  if (type === 'money') return formatMoney(String(v)).replace('Rs. ', '')
  if (type === 'weight') return Number(v).toFixed(3)
  if (type === 'date') return String(v).slice(0, 10)
  return String(v)
}

const isNumber = (c: Column) => c.type === 'money' || c.type === 'weight' || c.type === 'int'

type Row = Record<string, unknown> & { _row: number }

function ReportTable({ report, query }: { report: string; query: UseQueryResult<Report> }) {
  const r = query.data
  const rows = useMemo(() => r?.rows.map((row, i): Row => ({ ...row, _row: i })), [r])
  const columns = (r?.columns ?? []).map((c): TableColumn<Row> => ({
    id: c.key,
    header: c.label,
    align: isNumber(c) ? 'right' : undefined,
    value: (row) => (isNumber(c) && row[c.key] !== null && row[c.key] !== '' ? Number(row[c.key]) : (row[c.key] as CellValue)),
    cell: (row) => fmt(row[c.key], c.type),
  }))
  const table = useClientTable<Row>({
    id: `report-${report}`, data: rows, query, columns,
    search: (row) => (r?.columns ?? []).map((c) => fmt(row[c.key], c.type)).join(' '),
  })
  const total = (key: string, first: boolean) => {
    const c = r!.columns.find((x) => x.key === key)!
    return first ? `Report total (${r!.totals.count})` : r!.totals[key] !== undefined ? fmt(r!.totals[key], c.type) : ''
  }

  return (
    <>
      <div className="print:hidden">
        <DataTable
          table={table}
          columns={columns}
          rowKey={(row) => row._row}
          noun="rows"
          empty="No records for this period"
          searchPlaceholder="Search this report…"
          // The Excel button above exports the whole report.
          exportName={false}
          foot={(visible) => (
            <tr className="bg-secondary/50 font-semibold">
              {visible.map((c, i) => <Td key={c.id} className={cn('whitespace-nowrap', c.align === 'right' && 'text-right tabular-nums')}>{total(c.id, i === 0)}</Td>)}
            </tr>
          )}
        />
      </div>
      {/* Paper gets every row, not just the page on screen. */}
      {r && (
        <div data-print-only className="hidden print:block">
          <Card>
            {/* Small type, so wide reports fit the page. */}
            <Table className="[&_td]:px-1.5 [&_td]:py-1 [&_td]:text-[10px] [&_th]:px-1.5 [&_th]:py-1 [&_th]:text-[10px] [&_th]:whitespace-normal">
              <thead><tr>{columns.map((c) => <Th key={c.id} className={cn(c.align === 'right' && 'text-right')}>{c.header}</Th>)}</tr></thead>
              <tbody>
                {rows?.map((row) => <tr key={row._row}>{columns.map((c) => <Td key={c.id} className={cn(c.align === 'right' && 'text-right tabular-nums')}>{c.cell(row)}</Td>)}</tr>)}
                <tr className="bg-secondary/50 font-semibold">{columns.map((c, i) => <Td key={c.id} className={cn(c.align === 'right' && 'text-right tabular-nums')}>{total(c.id, i === 0)}</Td>)}</tr>
              </tbody>
            </Table>
          </Card>
        </div>
      )}
    </>
  )
}

export function ReportsPage() {
  const { report } = useParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [all, setAll] = useState(false)
  const [downloading, setDownloading] = useState(false)

  const list = useQuery({ queryKey: ['reports'], queryFn: async () => (await api.get<{ data: { key: string; title: string }[] }>('/api/v1/reports')).data.data })
  const params = { from, to, branch: all ? 'all' : undefined }
  const data = useQuery({
    queryKey: ['report', report, from, to, all],
    enabled: !!report,
    queryFn: async () => (await api.get<{ data: Report }>(`/api/v1/reports/${report}`, { params })).data.data,
  })

  const download = async () => {
    setDownloading(true)
    try {
      const res = await api.get(`/api/v1/reports/${report}`, { params: { ...params, format: 'csv' }, responseType: 'blob' })
      const url = URL.createObjectURL(res.data as Blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${report}_${from}_${to}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) { toast.error(errorMessage(e)) } finally { setDownloading(false) }
  }

  const r = data.data
  return (
    <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
      <div className="print:hidden">
        <h1 className="mb-3 text-2xl font-semibold tracking-tight">Reports</h1>
        <nav className="space-y-0.5">
          {list.data?.map((x) => (
            <button key={x.key} onClick={() => navigate(`/reports/${x.key}`)}
              className={cn('flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-secondary', report === x.key && 'bg-primary/10 font-medium text-primary')}>
              <FileBarChart className="size-4 shrink-0" /> {x.title}
            </button>
          ))}
        </nav>
      </div>

      <div className="min-w-0">
        {!report ? (
          <Card><EmptyState title="Choose a report">Pick a report on the left. Every report can be exported to Excel (CSV) or printed / saved as PDF.</EmptyState></Card>
        ) : (
          <>
            <PageHeader
              title={r?.title ?? '…'}
              description={report === 'portfolio' || report === 'top_customers' ? 'As of today. The date range filters by pawn date.' : `From ${from} to ${to}`}
              actions={
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" aria-label="From" />
                  <Input type="date" value={to} max={today()} onChange={(e) => setTo(e.target.value)} className="w-40" aria-label="To" />
                  {can('reports.all_branches') && (
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={all} onChange={(e) => setAll(e.target.checked)} /> All branches</label>
                  )}
                  <Button variant="secondary" loading={downloading} disabled={!r} onClick={download}><Download className="size-4" /> Excel</Button>
                  <Button variant="secondary" disabled={!r} onClick={() => printCurrentPage('Report')}><Printer className="size-4" /> Print / PDF</Button>
                </div>
              }
            />
            <ReportTable key={report} report={report} query={data} />
          </>
        )}
      </div>
    </div>
  )
}
