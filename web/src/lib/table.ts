import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from './api'
import { useDebounced } from './hooks'
import type { Paginated } from './types'

/*
 * State behind <DataTable>: search, filters, sorting and paging.
 *  - useServerTable: lists the API pages, filters and sorts (customers, tickets…);
 *  - useClientTable: lists the API returns in full (masters, arrears…).
 * Both return the same shape, so the table looks and works the same either way.
 */

export type RowKey = string | number
export type CellValue = string | number | null | undefined
export type Sort = { by: string; dir: 'asc' | 'desc' }
export type Filters = Record<string, string>

export type Column<T> = {
  /** Also the API's `sort` key on server tables. */
  id: string
  header: string
  cell: (row: T) => ReactNode
  /** Plain value for export, and for sorting on client tables. Leave out for action columns. */
  value?: (row: T) => CellValue
  /** Server tables: true when the API can sort by this column. Client tables sort by `value` unless false. */
  sort?: boolean
  align?: 'right'
  className?: string
  /** Off until the user turns it on in the Columns menu. */
  defaultHidden?: boolean
}

export type TableMeta = { current_page: number; last_page: number; total: number; from: number | null; to: number | null; counts?: Record<string, number> }

export type TableState<T> = {
  id: string
  mode: 'server' | 'client'
  rows: T[]
  /** Every matching row, when the whole list is in the browser. */
  allRows?: T[]
  loading: boolean
  fetching: boolean
  error: unknown
  refetch: () => void
  meta?: TableMeta
  /** Rows per tab value. */
  counts?: Record<string, number>
  q: string
  setQ: (q: string) => void
  filters: Filters
  defaults: Filters
  setFilters: (patch: Filters) => void
  setPage: (page: number) => void
  perPage: number
  setPerPage: (n: number) => void
  sort: Sort | null
  setSort: (s: Sort | null) => void
  /** False while the rows on screen still belong to the previous search. */
  settled: boolean
  /** All matching rows, for export. */
  loadAll: () => Promise<{ rows: T[]; truncated: boolean }>
}

/** A small preference kept in this browser (columns shown, rows per page). */
export function useStored<V>(key: string, initial: V): [V, (v: V) => void] {
  const [value, setValue] = useState<V>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as V) : initial
    } catch {
      return initial
    }
  })
  return [
    value,
    (v) => {
      setValue(v)
      try {
        localStorage.setItem(key, JSON.stringify(v))
      } catch {
        /* storage unavailable: the choice lasts until the page is left */
      }
    },
  ]
}

export const PAGE_SIZES = [10, 25, 50, 100]

function useControls(id: string, defaults: Filters, initialQ = '', initialFilters: Filters = {}) {
  const [q, setQ] = useState(initialQ)
  const [filters, setAll] = useState({ ...defaults, ...initialFilters })
  const [sort, setSort] = useState<Sort | null>(null)
  const [stored, setPerPage] = useStored('table.pageSize', 25)
  const perPage = PAGE_SIZES.includes(stored) ? stored : 25
  const search = useDebounced(q.trim())
  // Any change to the list starts again at page 1.
  const scope = JSON.stringify([id, search, filters, sort, perPage])
  const [paging, setPaging] = useState({ page: 1, scope })
  if (paging.scope !== scope) setPaging({ page: 1, scope })

  return {
    q,
    setQ,
    filters,
    sort,
    setSort,
    perPage,
    setPerPage,
    search,
    defaults,
    setFilters: (patch: Filters) => setAll((f) => ({ ...f, ...patch })),
    page: paging.scope === scope ? paging.page : 1,
    setPage: (page: number) => setPaging({ page, scope }),
  }
}

/** Most rows one export will fetch. */
const EXPORT_LIMIT = 10_000

export function useServerTable<T>({
  id,
  queryKey,
  url,
  params: fixed,
  defaults: initial = {},
  initialQ,
  initialFilters,
}: {
  id: string
  queryKey: QueryKey
  url: string
  /** Sent with every request, e.g. a screen's fixed filter. */
  params?: Record<string, string | number | undefined>
  /** Starting filters. Keys are sent to the API as they are; '' means no filter. */
  defaults?: Filters
  /** Search and filters already applied on arrival, e.g. from a link; Clear removes them. */
  initialQ?: string
  initialFilters?: Filters
}): TableState<T> {
  const [defaults] = useState(initial)
  const c = useControls(id, defaults, initialQ, initialFilters)

  const params = {
    ...fixed,
    ...Object.fromEntries(Object.entries(c.filters).filter(([, v]) => v !== '')),
    q: c.search || undefined,
    sort: c.sort?.by,
    dir: c.sort?.dir,
  }
  const get = async (page: number, perPage: number) =>
    (await api.get<Paginated<T> & { meta: TableMeta }>(url, { params: { ...params, page, per_page: perPage } })).data

  const query = useQuery({
    queryKey: [...queryKey, { ...params, page: c.page, perPage: c.perPage }],
    queryFn: () => get(c.page, c.perPage),
    placeholderData: keepPreviousData,
  })

  const meta = query.data?.meta
  // The last row of the last page may have just gone: step back instead of showing an empty page.
  const lastPage = !query.isPlaceholderData && meta ? meta.last_page : null
  useEffect(() => {
    if (lastPage !== null && c.page > lastPage) c.setPage(lastPage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastPage, c.page])

  return {
    ...c,
    id,
    mode: 'server',
    rows: query.data?.data ?? [],
    loading: query.isPending,
    fetching: query.isFetching,
    error: query.error,
    refetch: () => void query.refetch(),
    meta,
    counts: meta?.counts,
    settled: c.q.trim() === c.search && !query.isPlaceholderData && !query.isPending,
    loadAll: async () => {
      const rows: T[] = []
      for (let page = 1; ; page++) {
        const r = await get(page, 100)
        rows.push(...r.data)
        if (page >= r.meta.last_page) return { rows, truncated: false }
        if (rows.length >= EXPORT_LIMIT) return { rows, truncated: true }
      }
    },
  }
}

const compare = (a: CellValue, b: CellValue) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })

const isBlank = (v: CellValue) => v === null || v === undefined || v === ''

export function useClientTable<T>({
  id,
  data,
  query,
  columns,
  search,
  facets = {},
  tab,
  defaults: initial = {},
}: {
  id: string
  data: T[] | undefined
  query: { isPending: boolean; isFetching: boolean; error: unknown; refetch: () => unknown }
  columns: Column<T>[]
  /** Text the search box looks in. */
  search: (row: T) => string
  /** Filter key => the row's value for it. */
  facets?: Record<string, (row: T) => string>
  /** The facet shown as tabs; gives the count on each tab. */
  tab?: string
  defaults?: Filters
}): TableState<T> {
  const [defaults] = useState<Filters>(() => ({ ...Object.fromEntries(Object.keys(facets).map((k) => [k, ''])), ...initial }))
  const c = useControls(id, defaults)

  // Cheap enough to run on every render: these lists hold at most a few thousand rows.
  const words = c.search.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (row: T, skip?: string) =>
    Object.entries(facets).every(([k, get]) => k === skip || !c.filters[k] || get(row) === c.filters[k])
  const found = (data ?? []).filter((r) => {
    const text = words.length ? search(r).toLowerCase() : ''
    return words.every((w) => text.includes(w))
  })
  const allRows = found.filter((r) => matches(r))

  const by = c.sort && columns.find((x) => x.id === c.sort!.by)?.value
  if (by) {
    const sign = c.sort!.dir === 'asc' ? 1 : -1
    allRows.sort((a, b) => {
      const x = by(a)
      const y = by(b)
      // Blanks go last in both directions.
      if (isBlank(x) || isBlank(y)) return Number(isBlank(x)) - Number(isBlank(y))
      return sign * compare(x, y)
    })
  }

  const counts: Record<string, number> = {}
  if (tab) {
    for (const r of found) {
      if (!matches(r, tab)) continue
      const v = facets[tab](r)
      counts[v] = (counts[v] ?? 0) + 1
    }
  }

  const total = allRows.length
  const lastPage = Math.max(1, Math.ceil(total / c.perPage))
  const page = Math.min(c.page, lastPage)
  const offset = (page - 1) * c.perPage
  const rows = allRows.slice(offset, offset + c.perPage)

  return {
    ...c,
    id,
    mode: 'client',
    rows,
    allRows,
    loading: query.isPending,
    fetching: query.isFetching,
    error: query.error,
    refetch: () => void query.refetch(),
    meta: query.isPending
      ? undefined
      : { current_page: page, last_page: lastPage, total, from: total ? offset + 1 : null, to: total ? offset + rows.length : null },
    counts: tab && !query.isPending ? counts : undefined,
    settled: c.q.trim() === c.search,
    loadAll: async () => ({ rows: allRows, truncated: false }),
  }
}

/* ---------------------------------------------------------------- Row selection */

/** Ticked rows, by key. Ticks stay while the user searches or changes page. */
export function useRowSelection<K extends RowKey = RowKey>() {
  const [selected, setSelected] = useState<Set<K>>(new Set())
  return useMemo(
    () => ({
      selected,
      has: (key: K) => selected.has(key),
      toggle: (key: K) =>
        setSelected((s) => {
          const n = new Set(s)
          if (!n.delete(key)) n.add(key)
          return n
        }),
      /** Tick or untick these rows, leaving any others as they are. */
      setAll: (keys: K[], on: boolean) =>
        setSelected((s) => {
          const n = new Set(s)
          for (const k of keys) {
            if (on) n.add(k)
            else n.delete(k)
          }
          return n
        }),
      clear: () => setSelected(new Set()),
      ids: () => Array.from(selected),
    }),
    [selected],
  )
}
export type RowSelection<K extends RowKey = RowKey> = ReturnType<typeof useRowSelection<K>>

/* ---------------------------------------------------------------- Export */

function csvCell(v: CellValue): string {
  let s = v === null || v === undefined ? '' : String(v)
  if (typeof v === 'string') {
    // Excel drops the leading 0 of phone numbers and rounds long NICs unless they are marked as text.
    if (/^(0\d+|\d{12,})$/.test(s)) s = `="${s}"`
    // Text that Excel would run as a formula.
    else if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Saves rows as a CSV file that opens in Excel. Columns without a `value` are left out. */
export function downloadCsv<T>(name: string, columns: Column<T>[], rows: T[]) {
  const cols = columns.filter((c) => c.value)
  const lines = [cols.map((c) => csvCell(c.header)), ...rows.map((r) => cols.map((c) => csvCell(c.value!(r))))]
  // The BOM makes Excel read Sinhala and Tamil text correctly.
  const url = URL.createObjectURL(new Blob(['﻿' + lines.map((l) => l.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${name}_${new Date().toLocaleDateString('en-CA')}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
