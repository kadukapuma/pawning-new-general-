import { useState } from 'react'
import { Badge, Button, Card, Dialog, PageHeader, Spinner, Table, Td, Th } from '@/components/ui'
import { useApiMutation, useApiQuery } from '@/lib/hooks'

type FeatureBranch = { id: number; code: string; name: string; enabled: boolean; changed_by: string | null; changed_at: string | null }
type FeatureInfo = { key: string; label: string; description: string; branches: FeatureBranch[] }
type Change = { feature: FeatureInfo; branch: FeatureBranch }

/** Developer only: switch features on or off per branch. */
export function FeatureControlPage() {
  const features = useApiQuery<FeatureInfo[]>(['developer-features'], '/api/v1/developer/features')
  const [change, setChange] = useState<Change | null>(null)
  const save = useApiMutation<{ enabled: boolean }>({
    method: 'put',
    url: () => `/api/v1/developer/features/${change?.branch.id}/${change?.feature.key}`,
    // The menu, New Pawn and Pawn Schemes screens follow the feature.
    invalidate: [['developer-features'], ['auth', 'me'], ['schemes']],
    success: 'Feature changed',
    onSuccess: () => setChange(null),
  })
  const turningOn = !change?.branch.enabled

  return (
    <div>
      <PageHeader title="Feature control" description="Optional features for each branch. Everything here is off until you turn it on. Only developers can see this page, and every change is recorded in the audit log." />

      {features.isPending && <Spinner />}
      {features.isError && <p className="text-sm text-destructive">Could not load the features. Reload the page to try again.</p>}

      <div className="space-y-5">
        {features.data?.map((f) => (
          <Card key={f.key}>
            <div className="p-5 pb-3">
              <h2 className="font-semibold">{f.label}</h2>
              <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{f.description}</p>
            </div>
            <Table>
              <thead><tr><Th>Branch</Th><Th>Status</Th><Th>Last change</Th><Th /></tr></thead>
              <tbody>
                {f.branches.map((b) => (
                  <tr key={b.id}>
                    <Td className="font-medium">{b.code} · {b.name}</Td>
                    <Td>{b.enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}</Td>
                    <Td className="text-xs text-muted-foreground">
                      {b.changed_at ? `${new Date(b.changed_at).toLocaleString()}${b.changed_by ? ` by ${b.changed_by}` : ''}` : 'never'}
                    </Td>
                    <Td className="text-right">
                      <Button
                        size="sm"
                        variant={b.enabled ? 'secondary' : 'primary'}
                        onClick={() => setChange({ feature: f, branch: b })}
                        aria-label={`${b.enabled ? 'Turn off' : 'Turn on'} ${f.label} in ${b.name}`}
                      >
                        {b.enabled ? 'Turn off' : 'Turn on'}
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        ))}
      </div>

      <Dialog
        open={!!change}
        onClose={() => setChange(null)}
        size="sm"
        title={`${turningOn ? 'Turn on' : 'Turn off'} ${change?.feature.label ?? ''}`}
        description={change ? `Branch ${change.branch.code} · ${change.branch.name}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setChange(null)}>Cancel</Button>
            <Button variant={turningOn ? 'primary' : 'danger'} loading={save.isPending} onClick={() => save.mutate({ enabled: turningOn })}>
              {turningOn ? 'Turn on' : 'Turn off'}
            </Button>
          </>
        }
      >
        {change?.feature.key === 'new_loan_process' && (
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>{turningOn ? 'New Ticket schemes appear on the Pawn Schemes page. Staff can give these loans once the branch has an active New Ticket scheme.' : 'Staff can no longer give New Ticket loans in this branch. When it is off in every branch, New Ticket schemes are hidden.'}</li>
            <li>Open New Ticket loans can still be paid, renewed and redeemed.</li>
            <li>Same Ticket loans are not affected.</li>
          </ul>
        )}
      </Dialog>
    </div>
  )
}
