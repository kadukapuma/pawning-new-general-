import { useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { api, errorMessage } from '@/lib/api'
import { helpDesk, type Choice, type Meta, type Ticket } from './api'

function options(items: Choice[]) {
  return items.map(item => {
    const value = typeof item === 'string' ? item : item.value ?? item.code ?? item.id ?? item.name
    return <option key={value} value={value}>{typeof item === 'string' ? item : item.label ?? item.name ?? value}</option>
  })
}

export function TicketForm({ meta, onCreated }: { meta: Meta; onCreated: (ticket: Ticket) => void }) {
  const [review, setReview] = useState<FormData | null>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const files = (data.getAll('files[]') as File[]).filter(file => file.size || file.name)
    if (files.length > 5 || files.some(file => file.size > 10 * 1024 * 1024)) {
      setErrors(['Choose up to five files, each 10 MiB or smaller.'])
      return
    }
    if (!files.length) data.delete('files[]')
    data.set('page_url', window.location.origin + window.location.pathname)
    setErrors([])
    setReview(data)
  }
  async function submit() {
    if (!review || busy) return
    setBusy(true)
    try {
      const result = await api.post<{ data: Ticket }>(helpDesk + '/requests', review)
      onCreated(result.data.data)
    } catch (error) {
      const fields = isAxiosError(error) && error.response?.data?.errors
      const messages = fields ? Object.values(fields).flat().filter((text): text is string => typeof text === 'string') : []
      setErrors(messages.length ? messages : [errorMessage(error)])
      setReview(null)
    } finally {
      setBusy(false)
    }
  }
  return <>
    <form onSubmit={preview} hidden={!!review}>
      <fieldset className="grid gap-3">
        <label>Title<input required name="title" maxLength={255} /></label>
        <label>Description<textarea required name="description" maxLength={10000} rows={3} /></label>
        <label>Type<select required name="task_type" defaultValue=""><option value="" disabled>Select a type</option>{options(meta.task_types)}</select></label>
        <label>Priority<select name="priority" defaultValue=""><option value="">Default priority</option>{options(meta.priorities)}</select></label>
        <label>Phone (optional)<input type="tel" name="requester_phone" maxLength={50} placeholder="0771234567" /></label>
        <label>Attachments (optional)<input name="files[]" type="file" multiple accept="image/jpeg,image/png,image/gif,image/webp,application/pdf" /></label>
        <small>Up to five images or PDFs, 10 MiB each.</small>
        <button className="beebo-action">Review ticket</button>
      </fieldset>
    </form>
    {review && <div className="grid gap-2">
      <h3 className="font-semibold">Confirm support ticket</h3>
      {(['title', 'description', 'task_type', 'priority', 'requester_phone', 'page_url'] as const).map((key, i) =>
        <p key={key} className="whitespace-pre-wrap break-words"><strong>{['Title', 'Description', 'Type', 'Priority', 'Phone', 'Page'][i]} </strong>{String(review.get(key) || '—')}</p>)}
      {(review.getAll('files[]') as File[]).map((file, index) => <small key={index}>{file.name}</small>)}
      <button className="beebo-action" disabled={busy} onClick={submit}>{busy ? 'Submitting…' : 'Submit ticket'}</button>
      <button disabled={busy} onClick={() => setReview(null)}>Edit details</button>
    </div>}
    {errors.map((message, index) => <p key={index} role="alert">{message}</p>)}
  </>
}
