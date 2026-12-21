import { useState } from 'react'
import { Button, Card, PageHeader, Spinner } from '@/components/ui'
import { useApiMutation, useApiQuery } from '@/lib/hooks'
import { LetterTimeline } from './schemeFormParts'

type Settings = {
  metal: 'gold' | 'silver'
  saved: boolean
  postage_charge: string
  letter_2_days: number
  letter_3_days: number
  forfeit_reminder_days: number
}
type Values = Record<Exclude<keyof Settings, 'metal' | 'saved'>, string>

export function SchemesPage() {
  const settings = useApiQuery<Settings[]>(['letter-settings'], '/api/v1/letter-settings')
  return (
    <div className="max-w-5xl">
      <PageHeader title="Letter setup" description="Set postage and reminder dates for all branches. Count days from the date the previous letter was printed." />
      {settings.isPending ? <Spinner /> : settings.isError ? (
        <p role="alert" className="text-sm text-destructive">Could not load letter settings. Reload the page to try again.</p>
      ) : (
        <div className="space-y-5">
          {settings.data.map((row) => <LetterForm key={row.metal} settings={row} />)}
          <p className="text-sm text-muted-foreground">Changes apply to future letters, including those for existing loans. Postage already charged stays the same.</p>
        </div>
      )}
    </div>
  )
}

function LetterForm({ settings }: { settings: Settings }) {
  const { metal, saved, postage_charge, letter_2_days, letter_3_days, forfeit_reminder_days } = settings
  const title = metal === 'gold' ? 'Gold' : 'Silver'
  const [draft, setDraft] = useState<Values | null>(null)
  const form = draft ?? {
    postage_charge, letter_2_days: String(letter_2_days), letter_3_days: String(letter_3_days),
    forfeit_reminder_days: String(forfeit_reminder_days),
  }
  const save = useApiMutation<Values>({
    method: 'put', url: `/api/v1/letter-settings/${metal}`,
    invalidate: [['letter-settings'], ['letters-due'], ['forfeit-reminders']],
    success: `${title} letter settings saved`,
    onSuccess: () => setDraft(null),
  })

  return (
    <Card className="p-5 sm:p-6">
      <form aria-label={title + ' letter settings'} onSubmit={(e) => { e.preventDefault(); save.mutate(form) }}>
        <fieldset disabled={save.isPending} className="min-w-0">
          <legend className="mb-4 text-lg font-semibold">{title}</legend>
          <LetterTimeline ctx={{ form, prefix: metal, errors: save.fieldErrors, set: (k, v) => setDraft({ ...form, [k]: v }) }} />
          <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t pt-4">
            {!saved && <span className="mr-auto text-sm text-muted-foreground">No {metal} settings saved yet.</span>}
            {draft && <Button type="button" variant="ghost" onClick={() => { setDraft(null); save.clearErrors() }}>Reset</Button>}
            <Button type="submit" loading={save.isPending} disabled={saved && !draft}>Save {metal} settings</Button>
          </div>
        </fieldset>
      </form>
    </Card>
  )
}
