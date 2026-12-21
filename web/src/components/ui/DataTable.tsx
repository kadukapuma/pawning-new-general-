import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, ChevronsUpDown, Columns3, Download, Plus, RefreshCw, Search, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { errorMessage } from '@/lib/api'
import { downloadCsv, useRowSelection, useStored, type Column, type RowKey, type RowSelection, type TableState } from '@/lib/table'
import { cn } from '@/lib/utils'
import { Button, EmptyState, Pagination, Table, Td, Th } from './index'
import { Menu, MenuItem } from './Menu'

export type Option = { value: string; label: string }

export type FilterDef = {
  /** Key in the table's filters. */
  key: string
  label: string
  /** Not shown until picked from "Add filter". */
  optional?: boolean
} & ({ type: 'select'; options: Option[] } | { type: 'date' } | { type: 'toggle' })

export type TabsDef = { key: string; options: Option[] }

const pill =
  'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border bg-popover px-3 text-sm whitespace-nowrap shadow-xs transition hover:bg-secondary/60 focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/15 focus-visible:outline-none disabled:opacity-60'
const checkbox = 'block size-4 cursor-pointer dark:[color-scheme:dark] accent-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-40'

/** Tabs, search, filters, column chooser and export above a sortable, paged table. */
export function DataTable<T>({
  table,
  columns,
  rowKey,
  noun = 'records',
  tabs,
  filters = [],
  searchPlaceholder = 'Search…',
  autoFocusSearch,
  onSearchEnter,
  empty,
  emptyHint,
  selection,
  selectable = false,
  canSelect = () => true,
  onRowClick,
  rowClassName,
  expand,
  groupBy,
  foot,
  exportName,
  toolbar,
}: {
  table: TableState<T>
  columns: Column<T>[]
  rowKey: (row: T) => RowKey
  /** What the rows are, plural: "customers". */
  noun?: string
  tabs?: TabsDef
  filters?: FilterDef[]
  searchPlaceholder?: string
  autoFocusSearch?: boolean
  onSearchEnter?: () => void
  empty?: string
  emptyHint?: ReactNode
  /** Ticked rows owned by the page, for its bulk actions. */
  selection?: RowSelection<number> | RowSelection<string>
  /** Tick boxes for exporting only some rows, when the page has no bulk actions of its own. */
  selectable?: boolean
  canSelect?: (row: T) => boolean
  onRowClick?: (row: T) => void
  rowClassName?: (row: T) => string | undefined
  /** Details opened under a row; null when a row has none. */
  expand?: (row: T) => ReactNode
  /** Heading above each run of rows, while the list is in its own order. */
  groupBy?: (row: T) => string
  /** Extra <tr> after the last row, given the visible columns. */
  foot?: (columns: Column<T>[]) => ReactNode
  /** File name for Export; false hides the button. */
  exportName?: string | false
  toolbar?: ReactNode
}) {
  const [shown, setShown] = useStored<Record<string, boolean>>(`table.${table.id}.columns`, {})
  const [added, setAdded] = useState<string[]>([])
  const [open, setOpen] = useState<RowKey | null>(null)
  const [exporting, setExporting] = useState(false)
  const own = useRowSelection()
  const sel = (selection ?? own) as RowSelection
  const ticks = !!selection || selectable

  const visible = columns.filter((c) => shown[c.id] ?? !c.defaultHidden)
  const span = Math.max(1, visible.length + (ticks ? 1 : 0) + (expand ? 1 : 0))
  const { rows, meta, sort } = table

  // Rows seen so far, so ticked rows can still be exported after paging or searching elsewhere.
  const seen = useRef(new Map<RowKey, T>())
  useEffect(() => {
    for (const r of table.allRows ?? rows) seen.current.set(rowKey(r), r)
  })

  const pageKeys = rows.filter(canSelect).map(rowKey)
  const ticked = pageKeys.filter((k) => sel.has(k)).length
  const allKeys = (table.allRows ?? []).filter(canSelect).map(rowKey)
  const count = ticks ? sel.selected.size : 0

  const narrowed = table.q.trim() !== '' || filters.some((f) => (table.filters[f.key] ?? '') !== (table.defaults[f.key] ?? ''))
  const clear = () => {
    table.setQ('')
    table.setFilters(Object.fromEntries(filters.map((f) => [f.key, table.defaults[f.key] ?? ''])))
    setAdded([])
  }
  const inUse = filters.filter((f) => !f.optional || added.includes(f.key) || table.filters[f.key])
  const spare = filters.filter((f) => !inUse.includes(f))

  const exportRows = async () => {
    setExporting(true)
    try {
      const { rows: out, truncated } = count
        ? { rows: sel.ids().flatMap((k) => seen.current.get(k) ?? []), truncated: false }
        : await table.loadAll()
      downloadCsv(exportName || table.id, visible, out)
      if (truncated) toast.warning(`Only the first ${out.length.toLocaleString()} ${noun} were exported. Use the filters to export the rest.`)
      else toast.success(`${out.length.toLocaleString()} ${noun} exported`)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setExporting(false)
    }
  }

  const sortable = (c: Column<T>) => (table.mode === 'server' ? c.sort === true : !!c.value && c.sort !== false)
  /** Up, then down, then back to the list's own order. */
  const nextSort = (id: string) => {
    if (sort?.by !== id) table.setSort({ by: id, dir: 'asc' })
    else table.setSort(sort.dir === 'asc' ? { by: id, dir: 'desc' } : null)
  }

  return (
    <div className="min-w-0">
      {tabs && (
        <div role="group" aria-label={`Show ${noun}`} className="mb-3 flex gap-1 overflow-x-auto border-b [scrollbar-width:none] print:hidden">
          {tabs.options.map((o) => {
            const on = (table.filters[tabs.key] ?? '') === o.value
            const n = table.counts && (o.value === '' ? Object.values(table.counts).reduce((a, b) => a + b, 0) : (table.counts[o.value] ?? 0))
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={() => table.setFilters({ [tabs.key]: o.value })}
                className={cn(
                  'flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                  on ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {o.label}
                {n !== undefined && (
                  <span className="rounded-md bg-secondary px-1.5 py-0.5 text-xs font-normal text-muted-foreground tabular-nums">{n.toLocaleString()}</span>
                )}
              </button>
            )
          })}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <div className="relative min-w-52 flex-1 sm:max-w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={table.q}
            onChange={(e) => table.setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearchEnter?.()}
            placeholder={searchPlaceholder}
            aria-label={`Search ${noun}`}
            autoFocus={autoFocusSearch}
            className="h-9 w-full rounded-xl border bg-popover pr-8 pl-9 text-sm shadow-xs transition outline-none focus:border-ring focus:ring-4 focus:ring-ring/15"
          />
          {table.q && (
            <button
              type="button"
              onClick={() => table.setQ('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {inUse.map((f) => (
          <FilterPill key={f.key} def={f} value={table.filters[f.key] ?? ''} onChange={(v) => table.setFilters({ [f.key]: v })} />
        ))}
        {spare.length > 0 && (
          <Menu label="Add filter" className={cn(pill, 'border-dashed')} button={<><Plus className="size-4 text-muted-foreground" /> Add filter</>}>
            {(close) =>
              spare.map((f) => (
                <MenuItem
                  key={f.key}
                  onClick={() => {
                    close()
                    setAdded((a) => [...a, f.key])
                    if (f.type === 'toggle') table.setFilters({ [f.key]: '1' })
                  }}
                >
                  {f.label}
                </MenuItem>
              ))
            }
          </Menu>
        )}
        {narrowed && (
          <button type="button" onClick={clear} className="h-9 rounded-xl px-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            Clear
          </button>
        )}

        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          <button type="button" onClick={table.refetch} disabled={table.fetching} aria-label="Refresh" title="Refresh" className={cn(pill, 'px-2.5')}>
            <RefreshCw className={cn('size-4 text-muted-foreground', table.fetching && 'animate-spin')} />
          </button>
          <Menu label="Choose columns" align="end" className={pill} button={<><Columns3 className="size-4 text-muted-foreground" /> Columns</>}>
            {() =>
              columns
                .filter((c) => c.header)
                .map((c) => {
                  const on = visible.includes(c)
                  // The last column stays, so the table is never empty.
                  const last = on && visible.filter((v) => v.header).length === 1
                  return (
                    <MenuItem key={c.id} multiple checked={on} onClick={() => !last && setShown({ ...shown, [c.id]: !on })}>
                      {c.header}
                    </MenuItem>
                  )
                })
            }
          </Menu>
          {exportName !== false && (
            <button type="button" onClick={exportRows} disabled={exporting || (!count && !meta?.total)} className={pill}>
              <Download className={cn('size-4 text-muted-foreground', exporting && 'animate-pulse')} />
              {exporting ? 'Exporting…' : count ? `Export ${count}` : 'Export'}
            </button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border bg-popover shadow-sm">
        {count > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-accent/20 px-4 py-2 text-sm print:hidden">
            <span className="font-medium">{count.toLocaleString()} selected</span>
            {allKeys.length > pageKeys.length && !allKeys.every((k) => sel.has(k)) && (
              <button type="button" className="underline underline-offset-4" onClick={() => sel.setAll(allKeys, true)}>
                Select all {allKeys.length.toLocaleString()}
              </button>
            )}
            <button type="button" className="text-muted-foreground underline-offset-4 hover:underline" onClick={sel.clear}>
              Clear selection
            </button>
          </div>
        )}

        <Table className="[scrollbar-width:thin]">
          <thead>
            <tr>
              {ticks && (
                <Th className="w-10 pr-0 pl-4">
                  <input
                    type="checkbox"
                    className={checkbox}
                    aria-label={`Select all ${noun} on this page`}
                    checked={pageKeys.length > 0 && ticked === pageKeys.length}
                    ref={(el) => {
                      if (el) el.indeterminate = ticked > 0 && ticked < pageKeys.length
                    }}
                    disabled={pageKeys.length === 0}
                    onChange={() => sel.setAll(pageKeys, ticked < pageKeys.length)}
                  />
                </Th>
              )}
              {expand && <Th className="w-8 pr-0"><span className="sr-only">Details</span></Th>}
              {visible.map((c) => {
                const active = sort?.by === c.id ? sort.dir : null
                const Icon = active === 'asc' ? ArrowUp : active === 'desc' ? ArrowDown : ChevronsUpDown
                return (
                  <Th key={c.id} className={cn(c.align === 'right' && 'text-right')} sort={active ? (active === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {sortable(c) ? (
                      <button
                        type="button"
                        onClick={() => nextSort(c.id)}
                        className={cn(
                          '-mx-1 inline-flex items-center gap-1 rounded-md px-1 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                          active && 'text-foreground',
                        )}
                      >
                        {c.header} <Icon className={cn('size-3.5', !active && 'opacity-60')} aria-hidden />
                      </button>
                    ) : (
                      c.header || <span className="sr-only">Actions</span>
                    )}
                  </Th>
                )
              })}
            </tr>
          </thead>
          <tbody className={cn('transition-opacity', !table.settled && !table.loading && 'opacity-60')}>
            {table.loading ? (
              Array.from({ length: 8 }, (_, i) => (
                <tr key={i}>
                  {Array.from({ length: span }, (_, k) => (
                    <Td key={k}><div className="h-4 animate-pulse rounded-md bg-secondary" /></Td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <Td colSpan={span}>
                  {table.error ? (
                    <EmptyState title={`Could not load the ${noun}`}>
                      <p>{errorMessage(table.error)}</p>
                      <Button size="sm" variant="secondary" className="mt-3" onClick={table.refetch}>Try again</Button>
                    </EmptyState>
                  ) : narrowed ? (
                    <EmptyState title={`No matching ${noun}`}>
                      <Button size="sm" variant="secondary" className="mt-2" onClick={clear}>Clear search and filters</Button>
                    </EmptyState>
                  ) : (
                    <EmptyState title={empty ?? `No ${noun}`}>{emptyHint}</EmptyState>
                  )}
                </Td>
              </tr>
            ) : (
              rows.map((r, i) => {
                const key = rowKey(r)
                const detail = expand?.(r)
                const act = detail ? () => setOpen(open === key ? null : key) : onRowClick && (() => onRowClick(r))
                const heading = groupBy && !sort ? groupBy(r) : null
                const newGroup = heading !== null && (i === 0 || groupBy!(rows[i - 1]) !== heading)
                return (
                  <Fragment key={key}>
                    {newGroup && (
                      <tr className="bg-secondary/40">
                        <Td colSpan={span} className="py-2 text-xs font-medium text-muted-foreground">{heading}</Td>
                      </tr>
                    )}
                    <tr
                      className={cn(
                        'transition-colors hover:bg-secondary/40 focus-visible:bg-secondary/60 focus-visible:outline-none',
                        act && 'cursor-pointer',
                        ticks && sel.has(key) && 'bg-accent/10',
                        rowClassName?.(r),
                      )}
                      tabIndex={act ? 0 : undefined}
                      aria-expanded={detail ? open === key : undefined}
                      onClick={(e) => {
                        // Links, buttons and tick boxes do their own thing; dragging to copy text is not a click.
                        if (!act || (e.target as HTMLElement).closest('a, button, input, label') || window.getSelection()?.toString()) return
                        act()
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && act?.()}
                    >
                      {ticks && (
                        <Td className="w-10 pr-0 pl-4">
                          <input
                            type="checkbox"
                            className={checkbox}
                            aria-label={`Select row ${(meta?.from ?? 1) + i}`}
                            checked={sel.has(key)}
                            disabled={!canSelect(r)}
                            onChange={() => sel.toggle(key)}
                          />
                        </Td>
                      )}
                      {expand && (
                        <Td className="w-8 pr-0 text-muted-foreground">
                          {detail && (open === key ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />)}
                        </Td>
                      )}
                      {visible.map((c) => (
                        <Td key={c.id} className={cn('py-2 whitespace-nowrap', c.align === 'right' && 'text-right tabular-nums', c.className)}>{c.cell(r)}</Td>
                      ))}
                    </tr>
                    {detail && open === key && (
                      <tr><Td colSpan={span} className="bg-secondary/30">{detail}</Td></tr>
                    )}
                  </Fragment>
                )
              })
            )}
            {!table.loading && rows.length > 0 && foot?.(visible)}
          </tbody>
        </Table>
        <Pagination meta={meta} onPage={table.setPage} noun={noun} perPage={table.perPage} onPerPage={table.setPerPage} />
      </div>
    </div>
  )
}

function FilterPill({ def, value, onChange }: { def: FilterDef; value: string; onChange: (v: string) => void }) {
  const [find, setFind] = useState('')

  if (def.type === 'date') {
    return (
      <label className={cn(pill, 'focus-within:border-ring')}>
        <span className="text-muted-foreground">{def.label}</span>
        <input type="date" value={value} onChange={(e) => onChange(e.target.value)} className="w-28 bg-transparent outline-none dark:[color-scheme:dark]" />
      </label>
    )
  }

  if (def.type === 'toggle') {
    return (
      <button type="button" aria-pressed={!!value} onClick={() => onChange(value ? '' : '1')} className={cn(pill, value && 'border-foreground/40 bg-accent/25 font-medium')}>
        {value && <Check className="size-4" />} {def.label}
      </button>
    )
  }

  const current = def.options.find((o) => o.value === value)
  const options = [{ value: '', label: 'Any' }, ...def.options].filter((o) => o.label.toLowerCase().includes(find.trim().toLowerCase()))
  return (
    <Menu
      label={`${def.label}: ${current?.label ?? 'Any'}`}
      className={pill}
      button={
        <>
          <span className="text-muted-foreground">{def.label}</span>
          <span className="max-w-40 truncate font-medium">{current?.label ?? 'Any'}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </>
      }
    >
      {(close) => (
        <>
          {def.options.length > 8 && (
            <input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Find…"
              aria-label={`Find ${def.label}`}
              className="mb-1 h-8 w-full rounded-lg border bg-background/60 px-2.5 outline-none focus:border-ring"
            />
          )}
          {options.map((o) => (
            <MenuItem
              key={o.value}
              checked={o.value === value}
              onClick={() => {
                onChange(o.value)
                setFind('')
                close()
              }}
            >
              {o.label}
            </MenuItem>
          ))}
          {options.length === 0 && <p className="px-2.5 py-2 text-muted-foreground">No matches</p>}
        </>
      )}
    </Menu>
  )
}

const AVATARS = [
  'bg-primary/10 text-foreground',
  'bg-success/15 text-success',
  'bg-warning/25 text-warning-foreground',
  'bg-[color-mix(in_oklab,var(--chart-3)_16%,transparent)] text-[var(--chart-3)]',
  'bg-[color-mix(in_oklab,var(--chart-4)_16%,transparent)] text-[var(--chart-4)]',
]

/** Initials in a coloured circle, the name, and a quieter second line. */
export function PersonCell({ name, sub }: { name: string | null | undefined; sub?: ReactNode }) {
  const words = (name ?? '').replace(/^(mr|mrs|ms|miss|rev|dr)\.?\s+/i, '').split(/\s+/).filter(Boolean)
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ''].map((w) => [...(w ?? '')][0] ?? '').join('').toUpperCase()
  const hash = [...(name ?? '')].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 997, 7)
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-medium', AVATARS[hash % AVATARS.length])}>
        {initials || '–'}
      </span>
      <div className="min-w-0">
        <div className="max-w-64 truncate font-medium" title={name ?? undefined}>{name || '—'}</div>
        {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
      </div>
    </div>
  )
}
