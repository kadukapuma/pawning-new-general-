import { History, MapPin, Pencil, Plus, Power } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Card, Dialog, PageHeader, Spinner, Table, Td, Th } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useApiMutation, useApiQuery } from '@/lib/hooks'
import type { Scheme } from '@/lib/types'
import { cn, formatMoney } from '@/lib/utils'
import { BranchPicker, SchemeForm } from './SchemeForm'
import { TERM_KEYS, schemeDefaults, toPayload, valuesFrom, type SchemeFormValues } from './schemeTerms'

const today = () => new Date().toISOString().slice(0, 10)

/** API dates arrive as UTC times; show the local calendar day. */
const day = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-CA') : '')

const REFRESH = [['schemes'], ['lookups']]

type Open = { what: 'terms' | 'history' | 'onoff' | 'branches'; scheme: Scheme } | { what: 'add'; scheme?: undefined } | null

export function SchemesPage() {
  const { can } = useAuth()
  const schemes = useApiQuery<Scheme[]>(['schemes'], '/api/v1/schemes')
  const [open, setOpen] = useState<Open>(null)
  const all = schemes.data ?? []
  const canEdit = can('schemes.manage')
  const close = () => setOpen(null)
  const picked = (what: NonNullable<Open>['what']) => (open?.what === what ? (open.scheme ?? null) : null)

  return (
    <div>
      <PageHeader title="Pawn schemes" description="A scheme sets the interest and limits of a loan. Staff choose it when they give the loan. Changes apply to new loans; existing tickets keep the interest rate they were issued with." actions={canEdit && <Button onClick={() => setOpen({ what: 'add' })}><Plus className="size-4" /> Add scheme</Button>} />

      {schemes.isPending ? (
        <Spinner />
      ) : schemes.isError ? (
        <p className="text-sm text-destructive">Could not load the schemes. Reload the page to try again.</p>
      ) : (
        <>
          <p className="mb-4 max-w-2xl text-sm text-muted-foreground">
            Every month that has started is charged in full. On renewal, the customer pays the interest, the ticket closes, and a new ticket opens for the remaining loan. Gold and silver need separate schemes.
          </p>
          {all.length === 0 ? (
            <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No schemes yet. Add one for gold and one for silver before giving loans.</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {all.map((s) => <SchemeCard key={s.id} s={s} canEdit={canEdit} onOpen={setOpen} />)}
            </div>
          )}
        </>
      )}

      <TermsDialog scheme={picked('terms')} onClose={close} />
      <HistoryDialog scheme={picked('history')} onClose={close} />
      <OnOffDialog scheme={picked('onoff')} onClose={close} />
      <BranchesDialog key={picked('branches')?.id ?? 'none'} scheme={picked('branches')} onClose={close} />
      <AddSchemeDialog open={open?.what === 'add'} schemes={all} onClose={close} />
    </div>
  )
}

function SchemeCard({ s, canEdit, onOpen }: { s: Scheme; canEdit: boolean; onOpen: (o: Open) => void }) {
  const v = s.current_version
  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-9 min-w-9 place-items-center rounded-lg bg-accent px-1.5 text-sm font-bold text-accent-foreground">{s.code}</span>
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 font-semibold">{s.name} {s.is_active ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}</h3>
            <p className="text-xs text-muted-foreground">
              {s.metal === 'silver' ? 'Silver' : 'Gold'} · since {day(v?.effective_from)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => onOpen({ what: 'history', scheme: s })} aria-label={`Version history of ${s.code}`} title="Version history"><History className="size-4" /></Button>
          {canEdit && (
            <>
              <Button size="sm" variant="ghost" onClick={() => onOpen({ what: 'onoff', scheme: s })}><Power className="size-4" /> Turn {s.is_active ? 'off' : 'on'}</Button>
              <Button size="sm" variant="secondary" onClick={() => onOpen({ what: 'terms', scheme: s })}><Pencil className="size-4" /> Change terms</Button>
            </>
          )}
        </div>
      </div>
      {v && (
        <dl className={cn('grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3', !s.is_active && 'opacity-60')}>
          <Term label="Interest">{Number(v.rate3)}% per started month</Term>
          <Term label="Maximum loan">{Number(v.max_loan_percent)}% of market value</Term>
          <Term label="Longest term">{v.max_term_months} months</Term>
          {(Number(v.min_amount) > 0 || v.max_amount) && <Term label="Loan amounts">{formatMoney(v.min_amount)} – {v.max_amount ? formatMoney(v.max_amount) : 'no limit'}</Term>}
          <Term label="Service charge">{formatMoney(v.service_charge)}</Term>
          <Term label="Postage / letter">{formatMoney(v.postage_charge)}</Term>
          <Term label="Letters (days)">{v.letter_1_days} · {v.letter_2_days} · {v.letter_3_days} → {v.forfeit_reminder_days}</Term>
        </dl>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
        <MapPin className="size-4 text-muted-foreground" aria-hidden />
        {s.branches.length ? s.branches.map((b) => b.name).join(', ') : <span className="text-destructive">No branch</span>}
        {canEdit && <Button size="sm" variant="ghost" className="ml-auto" onClick={() => onOpen({ what: 'branches', scheme: s })}>Edit branches</Button>}
      </div>
    </Card>
  )
}

function Term({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  )
}

/** Change terms of an existing scheme: saves a new version. */
function TermsDialog({ scheme, onClose }: { scheme: Scheme | null; onClose: () => void }) {
  const [form, setForm] = useState<SchemeFormValues>({})
  const original = useMemo(() => (scheme ? valuesFrom(scheme.current_version) : null), [scheme])
  const save = useApiMutation<Record<string, string | null>>({
    url: () => `/api/v1/schemes/${scheme?.id}/versions`,
    invalidate: REFRESH,
    success: 'New terms saved',
    onSuccess: onClose,
  })

  useEffect(() => {
    if (original) {
      setForm({ ...original, effective_from: today() })
      save.clearErrors()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [original])

  const unchanged = !!original && TERM_KEYS.every((k) => Number(original[k]) === Number(form[k] ?? '')) && original.no_limit === form.no_limit
  const errorCount = Object.keys(save.fieldErrors).length

  return (
    <Dialog
      open={!!scheme}
      onClose={onClose}
      size="xl"
      title={`Change terms — ${scheme?.code ?? ''} · ${scheme?.name ?? ''}`}
      description="Changed values are highlighted. Hover or tap the ⓘ next to any field to see what it does."
      footer={
        <>
          {errorCount > 0 && <span className="mr-auto self-center text-xs text-destructive">Please fix {errorCount} field{errorCount === 1 ? '' : 's'} marked in red.</span>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={unchanged} onClick={() => save.mutate(toPayload(form))}>Save new version</Button>
        </>
      }
    >
      {scheme && <SchemeForm mode="change" form={form} setForm={setForm} errors={save.fieldErrors} self={scheme} original={original} />}
    </Dialog>
  )
}

function OnOffDialog({ scheme, onClose }: { scheme: Scheme | null; onClose: () => void }) {
  const turnOn = !scheme?.is_active
  const save = useApiMutation<{ is_active: boolean }>({
    method: 'put', url: () => `/api/v1/schemes/${scheme?.id}`, invalidate: REFRESH, success: turnOn ? 'Scheme turned on' : 'Scheme turned off', onSuccess: onClose,
  })
  const close = () => { save.clearErrors(); onClose() }
  const error = Object.values(save.fieldErrors)[0]
  return (
    <Dialog
      open={!!scheme}
      onClose={close}
      size="sm"
      title={`Turn ${turnOn ? 'on' : 'off'} ${scheme?.code ?? ''} · ${scheme?.name ?? ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button variant={turnOn ? 'primary' : 'danger'} loading={save.isPending} onClick={() => save.mutate({ is_active: turnOn })}>Turn {turnOn ? 'on' : 'off'}</Button>
        </>
      }
    >
      <ul className="list-disc space-y-1.5 pl-5 text-sm">
        <li>{turnOn ? 'Staff can use this scheme for new loans again.' : 'Staff can no longer use this scheme for new loans.'}</li>
        <li>Open loans are not affected.</li>
      </ul>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </Dialog>
  )
}

function BranchesDialog({ scheme, onClose }: { scheme: Scheme | null; onClose: () => void }) {
  const [ids, setIds] = useState<number[]>(() => scheme?.branches.map((b) => b.id) ?? [])
  const save = useApiMutation<{ branch_ids: number[] }>({
    method: 'put', url: () => `/api/v1/schemes/${scheme?.id}`, invalidate: REFRESH, success: 'Branches saved', onSuccess: onClose,
  })
  return (
    <Dialog
      open={!!scheme}
      onClose={onClose}
      size="sm"
      title={`Branches — ${scheme?.code ?? ''} · ${scheme?.name ?? ''}`}
      description="Open loans are not affected when you remove a branch."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={ids.length === 0} onClick={() => save.mutate({ branch_ids: ids })}>Save branches</Button>
        </>
      }
    >
      <BranchPicker value={ids} onChange={setIds} error={ids.length === 0 ? 'Choose at least one branch, or turn the scheme off.' : save.fieldErrors.branch_ids} />
    </Dialog>
  )
}

/** Scheme with its first terms and branches. */
function AddSchemeDialog({ open, schemes, onClose }: { open: boolean; schemes: Scheme[]; onClose: () => void }) {
  const [form, setForm] = useState<SchemeFormValues>({})
  const [branchIds, setBranchIds] = useState<number[]>([])
  const save = useApiMutation<Record<string, string | null | number[]>>({ url: '/api/v1/schemes', invalidate: REFRESH, success: 'Scheme created', onSuccess: onClose })

  useEffect(() => {
    if (!open) return
    const reference = schemes.find((s) => s.is_active) ?? schemes[0]
    setForm({ ...schemeDefaults(reference?.current_version), code: '', name: '', effective_from: today() })
    setBranchIds([])
    save.clearErrors()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const missing = [
    !form.name && 'name', !form.code && 'code', branchIds.length === 0 && 'branches', !(Number(form.rate3) > 0) && 'monthly rate', !(Number(form.max_loan_percent) > 0) && 'maximum loan',
  ].filter(Boolean)

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title="Add scheme"
      description="On renewal, the customer pays the interest, the ticket closes, and a new ticket opens for the remaining loan."
      footer={
        <>
          {missing.length > 0 && <span className="mr-auto w-full self-center text-xs text-muted-foreground sm:w-auto">Still needed: {missing.join(', ')}</span>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={missing.length > 0} onClick={() => save.mutate({ ...toPayload(form), branch_ids: branchIds })}><Plus className="size-4" /> Create scheme</Button>
        </>
      }
    >
      <SchemeForm mode="create" form={form} setForm={setForm} errors={save.fieldErrors} branchIds={branchIds} setBranchIds={setBranchIds} />
    </Dialog>
  )
}

function HistoryDialog({ scheme, onClose }: { scheme: Scheme | null; onClose: () => void }) {
  const detail = useApiQuery<Scheme>(['schemes', scheme?.id], `/api/v1/schemes/${scheme?.id}`, !!scheme)
  return (
    <Dialog open={!!scheme} onClose={onClose} size="xl" title={`Version history — ${scheme?.code ?? ''}`}>
      {detail.isPending ? (
        <Spinner />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Effective</Th><Th>Loan amounts</Th><Th>Rate %</Th><Th>Service</Th><Th>Postage</Th><Th>Letters</Th><Th>By</Th>
            </tr>
          </thead>
          <tbody>
            {detail.data?.versions?.map((v) => (
              <tr key={v.id}>
                <Td>
                  {day(v.effective_from)} → {day(v.effective_to) || <Badge tone="success">current</Badge>}
                </Td>
                <Td className="tabular-nums">{Number(v.min_amount).toLocaleString()} – {v.max_amount ? Number(v.max_amount).toLocaleString() : '∞'}</Td>
                <Td>{Number(v.rate3)} · max {Number(v.max_loan_percent)}% of value</Td>
                <Td>{Number(v.service_charge)}</Td>
                <Td>{Number(v.postage_charge)}</Td>
                <Td>{v.letter_1_days}/{v.letter_2_days}/{v.letter_3_days}/{v.forfeit_reminder_days}</Td>
                <Td>{v.creator?.name ?? 'seed'}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Dialog>
  )
}
