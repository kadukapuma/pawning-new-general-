import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Banknote, ChevronDown, Clock, Coins, Gem, Plus, RefreshCw, Search, TicketCheck, Wallet, type LucideIcon } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BranchSwitcher } from '@/components/layout/UserMenu'
import { Spinner, Table, Td, Th } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import type { PawnTicket } from '@/features/pawning/types'
import { api } from '@/lib/api'
import { cn, formatMoney } from '@/lib/utils'

type Dashboard = {
  as_of: string
  active: { tickets: number; capital: string; net_weight: string }
  overdue: { tickets: number; capital: string }
  today: { pawns: number; lent: string; redemptions: number; redeemed: string; part_payments: number; part_paid: string; renewals: number }
  cash_in_hand: string
  income_this_month: string
  arrears: { letter_1: number; letter_2: number; letter_3: number; reminder: number; forfeit_queued: number }
  stock: { items: number; value: string }
  trend: { date: string; lent: string; collected: string; pawns: number }[]
  schemes: { scheme: string; tickets: number; capital: string }[]
  pending_vouchers: number
}

/* ================================================================ helpers */

/** 12_345_678 → "12.3M" */
function compact(v: number | string): string {
  const n = Number(v) || 0
  const abs = Math.abs(n)
  // The limits sit just under 1M / 1k so a rounded value never reads "1000k".
  if (abs >= 999_500) return `${(n / 1e6).toFixed(abs >= 99.95e6 ? 0 : 1)}M`
  if (abs >= 999.5) return `${(n / 1e3).toFixed(abs >= 99_950 ? 0 : 1)}k`
  return n.toFixed(0)
}
const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
/** Whole days from one ISO date to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000)
const weekday = (iso: string, style: 'narrow' | 'long') => new Date(`${iso}T00:00:00`).toLocaleDateString('en', { weekday: style })

/* ================================================================ page */

export function DashboardPage() {
  const { user, currentBranch, can } = useAuth()
  const [all, setAll] = useState(false)
  const dash = useQuery({
    queryKey: ['dashboard', all],
    queryFn: async () => (await api.get<{ data: Dashboard }>('/api/v1/dashboard', { params: { branch: all ? 'all' : undefined } })).data.data,
    refetchInterval: 60_000,
  })
  const d = dash.data

  return (
    // Sized by its own width (container queries), so it works beside the sidebar too.
    <div className="@container mx-auto max-w-[1680px] pt-2 lg:pt-3">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 px-1">
        <div>
          <h1 className="text-3xl font-light tracking-tight @2xl:text-[2.6rem] @2xl:leading-tight">Welcome in, {user?.name.split(/\s+/)[0]}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {all ? 'All branches' : `${currentBranch?.code} · ${currentBranch?.name}`}
            {d && ` · ${d.as_of}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BranchSwitcher />
          {can('reports.all_branches') && (
            <label className="glass flex h-10 cursor-pointer items-center gap-2 rounded-full px-3.5 text-xs font-medium" title="Show figures for all branches">
              <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={all} onChange={(e) => setAll(e.target.checked)} />
              All branches
            </label>
          )}
        </div>
      </div>

      <CounterBar />

      {d ? (
        <>
          <div className="mt-6 flex flex-col gap-x-12 gap-y-5 px-1 @4xl:flex-row @4xl:items-end">
            <SchemeMix d={d} />
            <div className="flex flex-wrap gap-x-8 gap-y-3 @4xl:ml-auto @4xl:flex-nowrap">
              <Kpi icon={TicketCheck} label="Active tickets" value={String(d.active.tickets)} />
              <Kpi icon={Clock} label="Overdue" value={String(d.overdue.tickets)} />
              <Kpi icon={Coins} label="Income this month, Rs" value={compact(d.income_this_month)} />
            </div>
          </div>

          <div className="mt-5 grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-4">
            <VaultCard d={d} />
            <WeekCard d={d} />
            <HealthCard d={d} />
            <ArrearsColumn d={d} />
            <DetailsCard d={d} />
            <CashFlowCard d={d} />
            {can('pawn.view') && <LatestTickets />}
          </div>
        </>
      ) : dash.isError ? (
        <div className="py-24 text-center text-sm">
          <p className="text-muted-foreground">The dashboard figures could not be loaded.</p>
          <button type="button" onClick={() => dash.refetch()} className="mt-3 h-10 rounded-full bg-primary px-5 font-medium text-primary-foreground">
            Try again
          </button>
        </div>
      ) : (
        <div className="grid place-items-center py-24"><Spinner /></div>
      )}
    </div>
  )
}

/* ================================================================ shared bits */

function Panel({ title, to, action, className, children }: { title: string; to?: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn('glass flex min-w-0 flex-col rounded-3xl p-5', className)}>
      <div className="mb-3 flex min-h-9 items-center justify-between gap-2">
        <h2 className="text-lg leading-tight">{title}</h2>
        {action}
        {to && (
          <Link to={to} aria-label={`Open ${title}`} className="grid size-9 shrink-0 place-items-center rounded-full bg-popover transition hover:bg-accent hover:text-accent-foreground">
            <ArrowUpRight className="size-4" />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

function Kpi({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: string }) {
  return (
    <div>
      <p className="flex items-end gap-2">
        <span className="mb-1 grid size-6 place-items-center rounded-lg bg-foreground/10"><Icon className="size-3.5" /></span>
        <span className="text-5xl leading-none font-extralight tracking-tight">{value}</span>
      </p>
      <p className="mt-1.5 text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

/* ================================================================ top rows */

/** Ticket lookup + the four counter actions — the first thing staff reach for. */
function CounterBar() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(`/pawning/search${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
  }
  const actions: { label: string; icon: LucideIcon; to: string; perm: string }[] = [
    { label: 'New pawn', icon: Plus, to: '/pawning/new', perm: 'pawn.create' },
    { label: 'Redeem', icon: Banknote, to: '/pawning/redeem', perm: 'pawn.redeem' },
    { label: 'Part payment', icon: Wallet, to: '/pawning/part-payment', perm: 'pawn.part_payment' },
    { label: 'Renewal', icon: RefreshCw, to: '/pawning/renewal', perm: 'pawn.renew' },
  ]
  const visible = actions.filter((a) => can(a.perm))
  if (!can('pawn.view') && visible.length === 0) return null

  return (
    <div className="mt-5 flex flex-col gap-2 @4xl:flex-row">
      {can('pawn.view') && (
        <form onSubmit={submit} className="glass relative min-w-0 flex-1 rounded-full focus-within:ring-4 focus-within:ring-ring/20">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a ticket: receipt, ticket or stock no., NIC or name"
            aria-label="Find a ticket"
            className="h-11 w-full rounded-full bg-transparent pr-14 pl-11 text-sm outline-none placeholder:text-muted-foreground"
          />
          <button type="submit" aria-label="Search" className="absolute top-1 right-1 grid size-9 place-items-center rounded-full bg-primary text-primary-foreground hover:opacity-90">
            <ArrowRight className="size-4" />
          </button>
        </form>
      )}
      {visible.length > 0 && (
        <div className="grid grid-cols-2 gap-2 @2xl:flex">
          {visible.map((a, i) => (
            <Link
              key={a.to}
              to={a.to}
              className={cn(
                'flex h-[46px] items-center justify-center gap-2 rounded-full px-5 text-sm whitespace-nowrap transition @2xl:flex-1',
                i === 0 ? 'bg-accent font-medium text-accent-foreground hover:opacity-90' : 'glass hover:bg-popover',
              )}
            >
              <a.icon className="size-4" /> {a.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

/** Outstanding capital split by scheme, as one segmented bar. */
function SchemeMix({ d }: { d: Dashboard }) {
  const sorted = d.schemes.map((s) => ({ label: `Scheme ${s.scheme}`, v: Number(s.capital) })).filter((s) => s.v > 0).sort((a, b) => b.v - a.v)
  const total = sorted.reduce((s, x) => s + x.v, 0)
  const parts = sorted.length <= 4 ? sorted : [...sorted.slice(0, 3), { label: 'Other', v: sorted.slice(3).reduce((s, x) => s + x.v, 0) }]
  const tones = ['bg-foreground text-background', 'bg-accent text-accent-foreground', 'hatch', 'border border-foreground/40']
  return (
    <div className="min-w-0 flex-1 @4xl:max-w-2xl">
      <p className="mb-2 text-xs text-muted-foreground">Capital out by scheme · Rs {compact(d.active.capital)}</p>
      {total === 0 ? (
        <div className="hatch flex h-10 items-center rounded-full px-4 text-xs">No active loans</div>
      ) : (
        <div className="flex gap-1">
          {parts.map((p, i) => (
            <div key={p.label} className="min-w-16" style={{ flex: `${p.v / total} 1 0` }} title={`${p.label}: ${formatMoney(p.v)}`}>
              <p className="mb-1.5 truncate pl-1 text-[13px]">{p.label}</p>
              <div className={cn('flex h-10 items-center rounded-full px-4 text-xs', tones[i])}>
                <span className={cn(tones[i] === 'hatch' && 'rounded-full bg-popover px-1.5 py-0.5')}>{Math.round((p.v / total) * 100)}%</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ================================================================ cards */

/** Picture card: gold held against active loans. */
function VaultCard({ d }: { d: Dashboard }) {
  const grams = Number(d.active.net_weight) || 0
  return (
    <section className="relative isolate flex min-h-72 flex-col justify-end overflow-hidden rounded-3xl bg-[linear-gradient(165deg,#f3ead0,#e6c568_50%,#7a5a14)] p-5 text-white shadow-[0_12px_32px_-18px_rgb(90_75_30/0.4)]">
      <Bangles />
      <div className="absolute inset-x-0 bottom-0 -z-10 h-3/5 bg-gradient-to-t from-[#2b1f05]/90 to-transparent" />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm text-white/90">Gold in the vault</h2>
          <p className="text-3xl leading-tight font-light">{grams.toLocaleString('en', { maximumFractionDigits: 1 })} g</p>
        </div>
        <span className="rounded-full border border-white/60 px-3 py-1.5 text-sm" title={`Capital out: ${formatMoney(d.active.capital)}`}>
          Rs {compact(d.active.capital)}
        </span>
      </div>
    </section>
  )
}

/** Three interlocked gold bangles. */
function Bangles() {
  const rings = [
    { cx: 112, cy: 92, r: 58 },
    { cx: 178, cy: 78, r: 50 },
    { cx: 156, cy: 134, r: 44 },
  ]
  return (
    <svg aria-hidden viewBox="40 14 200 184" preserveAspectRatio="xMidYMid meet" className="absolute inset-x-0 top-0 -z-20 h-[72%] w-full">
      <defs>
        <linearGradient id="bangle" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff6cf" />
          <stop offset="0.35" stopColor="#e9bd3f" />
          <stop offset="0.6" stopColor="#a87412" />
          <stop offset="0.8" stopColor="#f7dc83" />
          <stop offset="1" stopColor="#b98418" />
        </linearGradient>
        <filter id="bangle-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#5c410a" floodOpacity="0.4" />
        </filter>
      </defs>
      {rings.map((c) => (
        <g key={c.cx} filter="url(#bangle-shadow)" fill="none">
          <circle {...c} stroke="url(#bangle)" strokeWidth={13} />
          <circle {...c} r={c.r + 3.5} stroke="#fffbe6" strokeOpacity={0.65} strokeWidth={1.2} />
          <circle {...c} stroke="#7d560c" strokeOpacity={0.5} strokeWidth={2.5} strokeDasharray="1 7" strokeLinecap="round" />
        </g>
      ))}
    </svg>
  )
}

/** Cash lent on each of the last seven days; today is highlighted. */
function WeekCard({ d }: { d: Dashboard }) {
  const { can } = useAuth()
  const [hover, setHover] = useState<number | null>(null)
  const days = d.trend.slice(-7).map((r) => ({ date: r.date, v: Number(r.lent), pawns: r.pawns }))
  const total = days.reduce((s, r) => s + r.v, 0)
  const max = Math.max(...days.map((r) => r.v), 1)
  const last = days.length - 1
  const shown = hover ?? last
  return (
    <Panel title="Lending" to={can('reports.view') ? '/reports' : undefined}>
      <p className="flex items-center gap-3">
        <span className="text-3xl leading-none font-light">Rs {compact(total)}</span>
        <span className="text-xs leading-tight text-muted-foreground">lent in the<br />last 7 days</span>
      </p>
      <div className="mt-auto flex h-44 pt-3" onMouseLeave={() => setHover(null)}>
        {days.map((r, i) => (
          <div
            key={r.date}
            tabIndex={0}
            role="img"
            aria-label={`${weekday(r.date, 'long')} ${r.date}: ${formatMoney(r.v)} lent, ${r.pawns} new pawns`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            className="flex flex-1 flex-col items-center rounded-xl outline-none focus-visible:bg-secondary"
          >
            <div className="relative flex w-full flex-1 items-end justify-center">
              {/* Labels share one row above the bars, so they never cover a neighbour. */}
              {i === shown && (
                <span
                  className={cn(
                    'absolute top-0 z-10 rounded-full px-2.5 py-1 text-[11px] whitespace-nowrap',
                    i === last ? 'bg-accent text-accent-foreground' : 'bg-foreground text-background',
                    i >= last - 1 ? 'right-0' : i <= 1 ? 'left-0' : 'left-1/2 -translate-x-1/2',
                  )}
                >
                  Rs {compact(r.v)}
                </span>
              )}
              <div
                className={cn('w-2 rounded-full transition-colors', i === last ? 'bg-accent' : r.v === 0 ? 'bg-foreground/20' : i === hover ? 'bg-foreground/70' : 'bg-foreground')}
                style={{ height: `${Math.max(6, (r.v / max) * 72)}%` }}
              />
            </div>
            <span className={cn('mt-1.5 size-1.5 rounded-full', i === last ? 'bg-accent' : 'bg-foreground/70')} />
            <span className={cn('mt-1 text-xs', i === last ? 'font-medium' : 'text-muted-foreground')}>{weekday(r.date, 'narrow')}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** Share of the capital out that is not past its maturity date. */
function HealthCard({ d }: { d: Dashboard }) {
  const { can } = useAuth()
  const capital = Number(d.active.capital)
  const overdue = Number(d.overdue.capital)
  const share = capital > 0 ? Math.min(1, Math.max(0, 1 - overdue / capital)) : null
  const R = 68
  const C = 2 * Math.PI * R
  return (
    <Panel title="Loans in date" to={can('pawn.view') ? '/pawning/search' : undefined}>
      <div className="relative mx-auto my-auto size-44">
        <svg viewBox="0 0 160 160" className="size-full" role="img" aria-label={share === null ? 'No active loans' : `${Math.floor(share * 100)}% of capital is in date`}>
          {/* Ticks mark the rest of the circle, which the arc does not cover. */}
          {Array.from({ length: 72 }, (_, i) => i / 72)
            .filter((t) => t > (share ?? 0) + 0.02 && t < 0.985)
            .map((t) => (
              <line key={t} x1="80" y1="8" x2="80" y2="15" transform={`rotate(${t * 360} 80 80)`} stroke="var(--foreground)" strokeOpacity={0.55} strokeWidth={1.2} />
            ))}
          {share !== null && share > 0 && (
            <circle cx="80" cy="80" r={R} fill="none" stroke="var(--accent)" strokeWidth={11} strokeLinecap={share < 0.97 ? 'round' : 'butt'} strokeDasharray={`${share * C} ${C}`} transform="rotate(-90 80 80)" />
          )}
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center">
          {/* Rounded down, so 100% always means nothing is overdue. */}
          <span className="text-4xl leading-none font-light">{share === null ? '–' : `${Math.floor(share * 100)}%`}</span>
          <span className="mt-1 text-xs text-muted-foreground">{share === null ? 'no loans' : 'of capital'}</span>
        </div>
      </div>
      <p className="mt-3 flex justify-between text-xs">
        <span className="text-muted-foreground">Overdue capital</span>
        <span className="font-medium">{formatMoney(overdue)}</span>
      </p>
    </Panel>
  )
}

/** Right column: the arrears route, then the overdue tickets that need a call. */
function ArrearsColumn({ d }: { d: Dashboard }) {
  const { can } = useAuth()
  const stops = [
    { label: '1st', full: '1st letter', n: d.arrears.letter_1, to: '/arrears/letters', perm: 'arrears.view', tone: 'bg-[#fbe9ac] text-[#2b2a28]' },
    { label: '2nd', full: '2nd letter', n: d.arrears.letter_2, to: '/arrears/letters', perm: 'arrears.view', tone: 'bg-accent text-accent-foreground' },
    { label: '3rd', full: '3rd letter', n: d.arrears.letter_3, to: '/arrears/letters', perm: 'arrears.view', tone: 'bg-[#dba51f] text-[#2b2a28]' },
    { label: 'Rem.', full: 'Reminder', n: d.arrears.reminder, to: '/arrears/reminders', perm: 'forfeit.manage_promises', tone: 'bg-[#75705f] text-white' },
    { label: 'Forf.', full: 'Forfeit queue', n: d.arrears.forfeit_queued, to: '/forfeit/queue', perm: 'forfeit.queue', tone: 'bg-ink text-ink-foreground' },
  ]
  const total = stops.reduce((s, x) => s + x.n, 0)
  return (
    <section className="glass flex min-w-0 flex-col rounded-3xl p-2 @5xl:col-start-4 @5xl:row-span-2 @5xl:row-start-1">
      <div className="flex items-center justify-between px-3 pt-3">
        <h2 className="text-lg">In arrears</h2>
        <p className="text-3xl leading-none font-light">{total}</p>
      </div>
      <div className="mt-4 flex gap-1 px-3">
        {stops.map((s) => {
          const body = (
            <>
              <span className="mb-1.5 block pl-0.5 text-xs text-muted-foreground">{s.label}</span>
              <span className={cn('flex h-9 items-center justify-center rounded-xl text-sm', s.n > 0 ? s.tone : 'hatch')}>{s.n}</span>
            </>
          )
          const props = { className: 'min-w-9', style: { flex: `${s.n || (total ? 0.01 : 1)} 1 0` }, title: `${s.full}: ${s.n}` }
          return can(s.perm) ? (
            <Link key={s.label} to={s.to} aria-label={`${s.full}: ${s.n}`} {...props}>{body}</Link>
          ) : (
            <div key={s.label} {...props}>{body}</div>
          )
        })}
      </div>
      {/* Stacked sheets behind the dark card. */}
      <div aria-hidden className="mx-7 mt-5 h-2.5 rounded-t-2xl bg-foreground/25" />
      <div aria-hidden className="mx-4 h-2.5 rounded-t-2xl bg-foreground/50" />
      <AttentionCard d={d} />
    </section>
  )
}

function AttentionCard({ d }: { d: Dashboard }) {
  const { can } = useAuth()
  const overdue = useQuery({
    queryKey: ['dashboard-tickets', 'overdue'],
    queryFn: async () => (await api.get<{ data: PawnTicket[] }>('/api/v1/pawn-tickets', { params: { overdue: 1 } })).data.data,
    enabled: can('pawn.view'),
    refetchInterval: 60_000,
  })
  const rows = [...(overdue.data ?? [])].sort((a, b) => a.maturity_date.localeCompare(b.maturity_date)).slice(0, 8)
  return (
    <div className="flex min-h-80 flex-1 flex-col rounded-[1.25rem] bg-ink p-5 text-ink-foreground">
      <div className="flex items-center justify-between">
        <h2 className="text-lg">Overdue tickets</h2>
        <p className="text-3xl leading-none font-light">{d.overdue.tickets}</p>
      </div>
      {!can('pawn.view') ? null : overdue.isLoading ? (
        <div className="grid flex-1 place-items-center"><Spinner className="text-ink-muted" /></div>
      ) : overdue.isError ? (
        <p className="grid flex-1 place-items-center text-sm text-ink-muted">The tickets could not be loaded.</p>
      ) : rows.length === 0 ? (
        <p className="grid flex-1 place-items-center text-sm text-ink-muted">Nothing overdue.</p>
      ) : (
        <>
          <ul className="-mx-2 mt-3 flex-1">
            {rows.map((t) => {
              const late = daysBetween(t.maturity_date, d.as_of)
              return (
                <li key={t.id}>
                  <Link to={`/pawning/tickets/${t.id}`} className="flex items-center gap-3 rounded-2xl p-2 transition hover:bg-white/8">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#f4f1e8] text-[11px] font-medium text-[#2b2a28]">{initials(t.customer?.full_name)}</span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block truncate text-sm">{t.customer?.full_name ?? '–'}</span>
                      <span className="block truncate text-xs text-ink-muted">{t.ticket_no} · Rs {compact(t.principal_current)}</span>
                    </span>
                    <span title={`${late} days late`} className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px]', late > 30 ? 'bg-accent text-accent-foreground' : 'bg-white/12')}>{late} d</span>
                  </Link>
                </li>
              )
            })}
          </ul>
          <Link to="/pawning/search?overdue=1" className="mt-2 flex items-center justify-between rounded-full bg-white/10 px-4 py-2 text-sm transition hover:bg-white/20">
            View all <ArrowRight className="size-4" />
          </Link>
        </>
      )}
    </div>
  )
}

/** Accordion with the smaller figures. */
function DetailsCard({ d }: { d: Dashboard }) {
  const { can } = useAuth()
  const [open, setOpen] = useState<string | null>('Today at the counter')
  const sections: { title: string; to?: string; perm?: string; rows: [string, string][] }[] = [
    {
      title: 'Today at the counter',
      to: '/accounting/cash-book',
      perm: 'accounting.view',
      rows: [
        [`New pawns · ${d.today.pawns}`, formatMoney(d.today.lent)],
        [`Redeemed · ${d.today.redemptions}`, formatMoney(d.today.redeemed)],
        [`Part payments · ${d.today.part_payments}`, formatMoney(d.today.part_paid)],
        ['Renewals', String(d.today.renewals)],
        ['Cash in hand', formatMoney(d.cash_in_hand)],
      ],
    },
    {
      title: 'Outstanding by scheme',
      rows: [...d.schemes].sort((a, b) => Number(b.capital) - Number(a.capital)).map((s) => [`Scheme ${s.scheme} · ${s.tickets}`, formatMoney(s.capital)]),
    },
    { title: 'Sale stock', to: '/inventory', perm: 'inventory.view', rows: [['Items', String(d.stock.items)], ['Value', formatMoney(d.stock.value)]] },
    { title: 'Vouchers', to: '/accounting/vouchers', perm: 'vouchers.create', rows: [['Waiting for approval', String(d.pending_vouchers)]] },
  ]
  return (
    <section className="glass min-w-0 rounded-3xl px-5 py-2">
      {sections.map((s) => {
        const isOpen = open === s.title
        return (
          <div key={s.title} className="border-b border-dashed border-foreground/15 last:border-0">
            <h2>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.title)} className="flex w-full items-center justify-between gap-2 py-3.5 text-left text-[15px]">
                {s.title}
                <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
              </button>
            </h2>
            {isOpen && (
              <div className="pb-3.5">
                {s.rows.length === 0 && <p className="text-[13px] text-muted-foreground">No active loans.</p>}
                <dl className="max-h-56 space-y-2 overflow-y-auto text-[13px]">
                  {s.rows.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="text-right font-medium whitespace-nowrap">{value}</dd>
                    </div>
                  ))}
                </dl>
                {s.to && (!s.perm || can(s.perm)) && (
                  <Link to={s.to} className="mt-3 inline-flex items-center gap-1 text-xs font-medium underline-offset-4 hover:underline">
                    Open <ArrowUpRight className="size-3.5" />
                  </Link>
                )}
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

function CashFlowCard({ d }: { d: Dashboard }) {
  const [showTable, setShowTable] = useState(false)
  const trend = d.trend.map((r) => ({ ...r, lent: Number(r.lent), collected: Number(r.collected), label: r.date.slice(5) }))
  const lent = trend.reduce((s, r) => s + r.lent, 0)
  const collected = trend.reduce((s, r) => s + r.collected, 0)
  const net = collected - lent

  return (
    <Panel
      title="Cash flow, last 30 days"
      className="@2xl:col-span-2"
      action={
        <div className="ml-auto flex rounded-full bg-popover p-1 text-xs">
          {(['Chart', 'Table'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={showTable === (m === 'Table')}
              onClick={() => setShowTable(m === 'Table')}
              className={cn('rounded-full px-3 py-1 transition', showTable === (m === 'Table') ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {m}
            </button>
          ))}
        </div>
      }
    >
      <div className="flex flex-wrap items-end gap-x-8 gap-y-1">
        <Stat color="var(--chart-1)" label="Lent" value={compact(lent)} />
        <Stat color="var(--chart-2)" label="Collected" value={compact(collected)} />
        <p className="ml-auto text-xs text-muted-foreground">
          Net {net >= 0 ? 'inflow' : 'outflow'} <span className="font-medium text-foreground">{formatMoney(Math.abs(net))}</span>
        </p>
      </div>
      <div className="mt-3 h-60">
        {showTable ? (
          <div className="h-full overflow-y-auto">
            <Table>
              <thead><tr><Th>Date</Th><Th className="text-right">Pawns</Th><Th className="text-right">Lent</Th><Th className="text-right">Collected</Th></tr></thead>
              <tbody>{[...trend].reverse().map((r) => (
                <tr key={r.date}>
                  <Td className="text-xs">{r.date}</Td>
                  <Td className="text-right text-xs tabular-nums">{r.pawns}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(r.lent)}</Td>
                  <Td className="text-right text-xs tabular-nums">{formatMoney(r.collected)}</Td>
                </tr>
              ))}</tbody>
            </Table>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trend} margin={{ left: 0, right: 4, top: 8 }}>
              <defs>
                <linearGradient id="cf-coll" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--accent)" stopOpacity={0.5} />
                  <stop offset="1" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} tickLine={false} axisLine={false} interval={4} />
              <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} tickLine={false} axisLine={false} width={40} />
              <Tooltip
                cursor={{ stroke: 'var(--chart-axis)' }}
                contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 16, fontSize: 12 }}
                itemStyle={{ color: 'var(--foreground)' }}
                formatter={(v, name) => [formatMoney(Number(v)), String(name)]}
                labelFormatter={(l) => `Date ${String(l)}`}
              />
              <Area type="monotone" dataKey="collected" name="Collected" stroke="var(--chart-2)" strokeWidth={2} fill="url(#cf-coll)" />
              <Area type="monotone" dataKey="lent" name="Lent" stroke="var(--chart-1)" strokeWidth={2} fill="none" />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  )
}

function Stat({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="size-2 rounded-full" style={{ background: color }} />
        {label}
      </p>
      <p className="text-2xl leading-tight font-light">Rs {value}</p>
    </div>
  )
}

/** The most recent tickets issued — click through to the ticket. */
function LatestTickets() {
  const list = useQuery({
    queryKey: ['dashboard-tickets', 'recent'],
    queryFn: async () => (await api.get<{ data: PawnTicket[] }>('/api/v1/pawn-tickets', { params: { status: 'active' } })).data.data,
    refetchInterval: 60_000,
  })
  const rows = (list.data ?? []).slice(0, 8)
  return (
    <Panel title="Latest tickets" to="/pawning/search" className="@2xl:col-span-2 @5xl:col-span-4">
      {list.isLoading ? (
        <div className="grid place-items-center py-8"><Spinner /></div>
      ) : list.isError ? (
        <p className="py-8 text-center text-sm text-muted-foreground">The tickets could not be loaded.</p>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No active tickets yet.</p>
      ) : (
        <ul className="-mx-2 grid gap-x-2 @2xl:grid-cols-2 @5xl:grid-cols-4">
          {rows.map((t) => (
            <li key={t.id} className="min-w-0">
              <Link to={`/pawning/tickets/${t.id}`} className="flex items-center gap-3 rounded-2xl p-2 transition hover:bg-popover">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-medium">
                  {initials(t.customer?.full_name) || <Gem className="size-4" />}
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-sm">{t.customer?.full_name ?? '–'}</span>
                  <span className="block truncate text-xs text-muted-foreground">{t.ticket_no} · {Number(t.net_weight).toFixed(2)} g</span>
                </span>
                <span className="shrink-0 text-right leading-tight">
                  <span className="block text-sm">Rs {compact(t.principal_current)}</span>
                  <span className="block text-xs text-muted-foreground">{t.pawn_date}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
