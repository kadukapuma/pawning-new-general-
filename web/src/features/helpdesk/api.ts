import { api } from '@/lib/api'

export const helpDesk = '/api/v1/help-desk'
export async function read<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await api.get<{ data: T }>(helpDesk + path, { signal })
  return response.data.data
}

export type Choice = string | { value?: string; id?: string | number; code?: string; name?: string; label?: string }
export type Meta = { task_types: Choice[]; priorities: Choice[] }
export type Ticket = {
  id: number
  title: string
  status: string
  description?: string
  progress?: number | string
  rejection_reason?: string
  task_number?: string
  task?: { task_number?: string }
}
export type Announcement = { id: number; title: string; body?: string; message?: string; is_read: boolean }
