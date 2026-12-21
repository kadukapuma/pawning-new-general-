import { Pencil, Plus, Settings2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Badge, Button, Card, Checkbox, Dialog, Field, Input, PageHeader, Spinner } from '@/components/ui'
import { useApiMutation, useApiQuery, useLookups } from '@/lib/hooks'
import { earlyText, loanTypes, rangeText } from '@/lib/interest'
import type { Scheme } from '@/lib/types'
import { formatMoney } from '@/lib/utils'
import { LoanRateForm } from './LoanRateForm'
import { blankForm, formErrors, formFrom, nextCode, problems, toPayload } from './schemeTerms'

const REFRESH = [['schemes'], ['lookups'], ['letter-settings']]
type Metal = Scheme['metal']
type Open = { what: 'add'; metal: Metal } | { what: 'rates' | 'settings'; scheme: Scheme } | null

export function LoanRatesPage() {
  const schemes = useApiQuery<Scheme[]>(['schemes'], '/api/v1/schemes')
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)
  return (
    <div className="max-w-5xl">
      <PageHeader title="Loan rates" description="Interest, limits and charges for gold and silver loans. Existing loans keep the interest rate they were given." />
      {schemes.isPending ? <Spinner /> : schemes.isError ? (
        <p role="alert" className="text-sm text-destructive">Could not load the loan rates. Reload the page to try again.</p>
      ) : (
        <div className="space-y-8">
          {(['gold', 'silver'] as const).map((metal) => {
            const list = schemes.data.filter((s) => s.metal === metal)
            const title = metal === 'gold' ? 'Gold' : 'Silver'
            return (
              <section key={metal} aria-label={`${title} loans`} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">{title}</h2>
                  {list.length > 0 && <Button size="sm" variant="ghost" onClick={() => setOpen({ what: 'add', metal })}><Plus className="size-4" /> Add another {metal} scheme</Button>}
                </div>
                {list.map((s) => <RateCard key={s.id} scheme={s} onOpen={setOpen} />)}
                {list.length === 0 && (
                  <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <p className="text-sm text-muted-foreground">Staff cannot give {metal} loans until you set the rate.</p>
                    <Button onClick={() => setOpen({ what: 'add', metal })}>Set up {metal} loans</Button>
                  </Card>
                )}
              </section>
            )
          })}
        </div>
      )}
      {open?.what === 'add' && <AddDialog metal={open.metal} schemes={schemes.data ?? []} onClose={close} />}
      {open?.what === 'rates' && <ChangeDialog scheme={open.scheme} onClose={close} />}
      {open?.what === 'settings' && <SettingsDialog scheme={open.scheme} onClose={close} />}
    </div>
  )
}

function RateCard({ scheme, onOpen }: { scheme: Scheme; onOpen: (o: Open) => void }) {
  const v = scheme.current_version
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">{scheme.name} {!scheme.is_active && <Badge>Off</Badge>}</h3>
          <p className="text-sm text-muted-foreground">{scheme.code} · {scheme.branches.map((b) => b.name).join(', ') || 'No branch'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => onOpen({ what: 'settings', scheme })}><Settings2 className="size-4" /> Name and branches</Button>
          <Button size="sm" variant="secondary" onClick={() => onOpen({ what: 'rates', scheme })}><Pencil className="size-4" /> Change rates</Button>
        </div>
      </div>
      {v && (
        <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2 sm:col-span-2">
            {loanTypes(v).map(({ range, early }) => (
              <Item key={range.from} label={rangeText(range)}>
                <p><b>{Number(range.rate)}%</b> a month</p>
                {early.length === 0 ? <p className="text-muted-foreground">No early rate</p> : earlyText(early).map((text) => <p key={text} className="text-muted-foreground">{text}</p>)}
              </Item>
            ))}
          </div>
          <Item label="Limits">
            <p>{Number(v.max_loan_percent)}% of market value</p>
            <p>Up to {v.max_term_months} months</p>
          </Item>
          <Item label="Charges">
            <p>Service charge {formatMoney(v.service_charge)}</p>
            <p>Stamp duty {formatMoney(v.stamp_duty)}</p>
          </Item>
        </dl>
      )}
    </Card>
  )
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="max-h-40 overflow-auto tabular-nums">{children}</dd></div>
}

function BranchChecks({ value, onChange, error }: { value: number[]; onChange: (ids: number[]) => void; error?: string }) {
  const { data } = useLookups()
  const message = data && value.length === 0 ? 'Choose at least one branch.' : error
  return (
    <fieldset className="text-sm">
      <legend className="mb-1 font-medium">Branches</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {data?.branches.map((b) => (
          <Checkbox key={b.id} label={b.name} checked={value.includes(b.id)}
            onChange={() => onChange(value.includes(b.id) ? value.filter((id) => id !== b.id) : [...value, b.id])} />
        ))}
      </div>
      {message && <p className="mt-1 text-xs text-destructive">{message}</p>}
    </fieldset>
  )
}

/** Problems show after the first attempt to save. */
function useRateForm(initial: typeof blankForm, serverErrors: Record<string, string>) {
  const [form, setForm] = useState(initial)
  const [tried, setTried] = useState(false)
  const found = problems(form)
  const errors: Record<string, string> = { ...formErrors(form, serverErrors), ...(tried ? found : {}) }
  return { form, setForm, errors, valid: Object.keys(found).length === 0, tried, setTried }
}

function SaveFooter({ label, saving, disabled, blocked, onSave, onClose }: {
  label: string
  saving: boolean
  disabled?: boolean
  blocked: boolean
  onSave: () => void
  onClose: () => void
}) {
  return (
    <>
      {blocked && <span role="alert" className="mr-auto self-center text-sm text-destructive">Fix the fields marked in red.</span>}
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button loading={saving} disabled={disabled} onClick={onSave}>{label}</Button>
    </>
  )
}

function AddDialog({ metal, schemes, onClose }: { metal: Metal; schemes: Scheme[]; onClose: () => void }) {
  const { data: lookups } = useLookups()
  const [name, setName] = useState(metal === 'gold' ? 'Gold loan' : 'Silver loan')
  // Every branch until the user changes the ticks.
  const [chosen, setChosen] = useState<number[] | null>(null)
  const branchIds = chosen ?? lookups?.branches.map((b) => b.id) ?? []
  const save = useApiMutation<Record<string, unknown>>({ url: '/api/v1/schemes', invalidate: REFRESH, success: 'Loan rate saved', onSuccess: onClose })
  const { form, setForm, errors, valid, tried, setTried } = useRateForm(blankForm, save.fieldErrors)
  const ready = valid && !!name.trim() && branchIds.length > 0
  const submit = () => {
    setTried(true)
    if (ready) save.mutate({ ...toPayload(form), name: name.trim(), code: nextCode(metal, schemes), metal, branch_ids: branchIds })
  }
  return (
    <Dialog open onClose={onClose} size="xl" title={`Set up ${metal} loans`}
      footer={<SaveFooter label="Save" saving={save.isPending} blocked={tried && !ready} onSave={submit} onClose={onClose} />}>
      <div className="mb-5 grid gap-4 border-b pb-5 sm:grid-cols-2">
        <Field label="Name" required error={errors.name ?? (tried && !name.trim() ? 'Enter a name.' : undefined)}>
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <BranchChecks value={branchIds} onChange={setChosen} error={errors.branch_ids} />
      </div>
      <LoanRateForm form={form} setForm={setForm} errors={errors} />
    </Dialog>
  )
}

function ChangeDialog({ scheme, onClose }: { scheme: Scheme; onClose: () => void }) {
  const v = scheme.current_version
  const [initial] = useState(() => (v ? formFrom(v) : blankForm))
  const save = useApiMutation<Record<string, unknown>>({ url: `/api/v1/schemes/${scheme.id}/versions`, invalidate: REFRESH, success: 'New rates saved', onSuccess: onClose })
  const { form, setForm, errors, valid, tried, setTried } = useRateForm(initial, save.fieldErrors)
  const same = JSON.stringify(toPayload(form, v)) === JSON.stringify(toPayload(initial, v))
  const submit = () => {
    setTried(true)
    if (valid) save.mutate(toPayload(form, v))
  }
  return (
    <Dialog open onClose={onClose} size="xl" title={`Change rates: ${scheme.name}`} description="New loans use these rates from today. Existing loans keep their interest rate."
      footer={<SaveFooter label="Save new rates" saving={save.isPending} disabled={same} blocked={tried && !valid} onSave={submit} onClose={onClose} />}>
      <LoanRateForm form={form} setForm={setForm} errors={errors} />
    </Dialog>
  )
}

function SettingsDialog({ scheme, onClose }: { scheme: Scheme; onClose: () => void }) {
  const [name, setName] = useState(scheme.name)
  const [active, setActive] = useState(scheme.is_active)
  const [branchIds, setBranchIds] = useState(scheme.branches.map((b) => b.id))
  const save = useApiMutation<Record<string, unknown>>({ method: 'put', url: `/api/v1/schemes/${scheme.id}`, invalidate: REFRESH, success: 'Saved', onSuccess: onClose })
  return (
    <Dialog open onClose={onClose} size="sm" title="Name and branches" description="Existing loans are not affected."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} disabled={!name.trim() || branchIds.length === 0} onClick={() => save.mutate({ name: name.trim(), is_active: active, branch_ids: branchIds })}>Save</Button>
        </>
      }>
      <div className="space-y-4">
        <Field label="Name" required error={save.fieldErrors.name}><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        <BranchChecks value={branchIds} onChange={setBranchIds} error={save.fieldErrors.branch_ids} />
        <Checkbox label="Use for new loans" checked={active} onChange={(e) => setActive(e.target.checked)} />
      </div>
    </Dialog>
  )
}
