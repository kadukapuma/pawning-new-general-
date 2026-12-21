import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Bell, BookOpen, Bot, ChevronDown, Maximize2, MessageSquare, Minimize2, Plus, RefreshCw, Send, Ticket as TicketIcon, X } from 'lucide-react'
import { useAuth } from '@/features/auth/AuthProvider'
import { api, errorMessage } from '@/lib/api'
import { read, helpDesk, type Meta, type Ticket, type Announcement } from './api'
import { TicketForm } from './TicketForm'
import { answerQuestion, guides as systemGuides } from './answers'
import './beebo.css'

const Robot = lazy(() => import('../../../robot-3d/RobotMascot.jsx'))

function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <p role="alert">{errorMessage(error)} <button className="underline" onClick={retry}>Retry</button></p>
}

const tabs = [
  { id: 'Ask Beebo', label: 'Chat & Assist', icon: MessageSquare },
  { id: 'Site tickets', label: 'Site tickets', icon: TicketIcon },
  { id: 'Guides', label: 'ERP Guides', icon: BookOpen },
  { id: 'Announcements', label: 'Updates', icon: Bell },
] as const
type Tab = typeof tabs[number]['id'] | 'Create ticket'
type TicketList = Ticket[] | { items?: Ticket[]; data?: Ticket[] }
export function Beebo() {
  const { can, user } = useAuth()
  const view = can('helpdesk.view')
  const create = can('helpdesk.create')
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [tab, setTab] = useState<Tab>('Ask Beebo')
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<{ question: string; time: Date }[]>([])
  const [started] = useState(() => new Date())
  const [expanded, setExpanded] = useState(false)
  const threadEnd = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open && tab === 'Ask Beebo') threadEnd.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, tab, open])
  const [selected, select] = useState<number | null>(null)
  const [receipt, setReceipt] = useState('')
  const launcher = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    closeButton.current?.focus()
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        launcher.current?.focus()
      }
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [open])
  const key = ['helpdesk', user?.id, user?.current_branch_id]
  const meta = useQuery({ queryKey: [...key, 'meta'], queryFn: ({signal}) => read<Meta>('/meta', signal), enabled: open && view, staleTime: 600000, retry: false })
  const tickets = useQuery({ queryKey: [...key, 'tickets'], queryFn: ({signal}) => read<TicketList>('/requests', signal), enabled: open && view, retry: false })
  const detail = useQuery({ queryKey: [...key, 'ticket', selected], queryFn: ({signal}) => read<Ticket>('/requests/' + selected, signal), enabled: open && view && selected !== null && tab === 'Site tickets', retry: false })
  const feed = useQuery({ queryKey: [...key, 'announcements'], queryFn: ({signal}) => read<{items: Announcement[]}>('/announcements', signal), enabled: view, refetchInterval: 60000, retry: false })
  const mark = useMutation({ mutationFn: (id: number) => api.post(helpDesk + '/announcements/' + id + '/read'), onSuccess: () => feed.refetch() })
  const unread = feed.data?.items.filter(item => !item.is_read).length ?? 0
  const list = Array.isArray(tickets.data) ? tickets.data : tickets.data?.items ?? tickets.data?.data ?? []
  const guides = systemGuides.filter(item => can(item.permission))
  const online = meta.isSuccess && !meta.error
  const refresh = () => {
    void meta.refetch()
    void tickets.refetch()
    void feed.refetch()
    if (selected !== null && tab === 'Site tickets') void detail.refetch()
  }
  function ask() {
    const text = question.trim()
    if (!text) return
    setMessages(history => [...history, { question: text, time: new Date() }])
    setQuestion('')
  }
  return <aside aria-label="Beebo help desk" className="fixed right-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-end gap-1 text-sm lg:right-5 lg:bottom-0 print:hidden">
    {open && <section id="beebo-panel" role="dialog" aria-label="Beebo help desk" className="beebo-panel" data-expanded={expanded}>
      <header className="beebo-header">
        <span className="beebo-avatar"><Bot size={20}/></span>
        <div className="min-w-0 flex-1"><h2 className="font-bold">Beebo Help Desk {online && <small className="beebo-live">Live</small>}</h2>
          <p className="text-xs opacity-80">{online ? 'Connected to Help Desk API' : meta.isFetching ? 'Connecting to Help Desk…' : 'Help Desk API offline'}</p></div>
        <button aria-label="Refresh help desk" onClick={refresh}><RefreshCw size={15}/></button>
        <button aria-label={expanded ? 'Restore chat size' : 'Expand chat'} aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
        <button ref={closeButton} aria-label="Close help desk" onClick={() => { setOpen(false); launcher.current?.focus() }}><X size={16}/></button>
      </header>
      <nav aria-label="Help desk sections" className="beebo-tabs">{tabs.map(({ id, label, icon: Icon }) =>
        <button key={id} onClick={() => { setTab(id); if (id === 'Site tickets') select(null) }} aria-pressed={tab === id}><Icon size={14}/>{label}
          {id === 'Site tickets' && list.length > 0 && <small>{list.length}</small>}{id === 'Announcements' && unread > 0 && <small>{unread}</small>}</button>)}</nav>
      <div className="beebo-content">
      {receipt && <p className="mb-2 font-medium" role="status">{receipt}</p>}
      {tab === 'Ask Beebo' && <>
        <div className="beebo-greeting"><Bot size={23} aria-hidden="true"/><div>
          <p className="beebo-bubble">Hi {user?.name}! 👋 I'm Beebo. What can I help you with today?</p>
          <time className="beebo-time">{started.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</time>
          <div className="beebo-chips">{create && <button onClick={() => setTab('Create ticket')}>Report an issue</button>}
            <button onClick={() => { select(null); setTab('Site tickets') }}>Check site tickets</button></div>
        </div></div>
        <div role="log">{messages.map(({question: prompt, time}, i) => {
          const answer = answerQuestion(prompt, can)
          const destination = answer.tab
          return <div key={i} className="grid gap-2 pt-4"><p className="beebo-bubble justify-self-end bg-muted">{prompt}</p>
            <div className="beebo-bubble">{answer.text}{' '}
              {answer.to && <Link className="underline" to={answer.to} onClick={() => setOpen(false)}>{answer.link}</Link>}
              {destination && <button className="underline" onClick={() => { if (destination === 'Site tickets') select(null); setTab(destination) }}>{answer.link}</button>}
            </div>
            <time className="beebo-time">{time.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</time></div>
        })}</div><div ref={threadEnd}/>
      </>}
      {tab === 'Guides' && <div className="grid gap-3">{guides.length ? guides.map(guide => <article key={guide.question} className="beebo-bubble"><Link className="font-semibold underline" to={guide.to} onClick={() => setOpen(false)}>{guide.question}</Link><p>{guide.text}</p></article>) : <p>No guides are available for your role.</p>}</div>}
      {tab === 'Create ticket' && <h3 className="mb-3 font-semibold">Submit a support ticket</h3>}
      {tab === 'Create ticket' && create && (meta.error ? <QueryError error={meta.error} retry={meta.refetch}/> : meta.data ?
        <TicketForm meta={meta.data} onCreated={ticket => { setReceipt('Support ticket #' + ticket.id + ' submitted.'); select(null); setTab('Site tickets'); void tickets.refetch() }}/> : <p>Loading ticket types…</p>)}
      {tab === 'Site tickets' && (selected !== null ? <div className="grid gap-2">
        <button className="text-left underline" onClick={() => select(null)}>Back to site tickets</button>
        {detail.error ? <QueryError error={detail.error} retry={detail.refetch}/> : detail.data ? <>
          <strong>#{detail.data.id} {detail.data.title}</strong><p>{detail.data.description}</p><p>Status: {detail.data.status}</p>
          {detail.data.progress != null && <p>Progress: {detail.data.progress}{typeof detail.data.progress === 'number' && '%'}</p>}
          {detail.data.rejection_reason && <p>Rejection reason: {detail.data.rejection_reason}</p>}
          {(detail.data.task_number || detail.data.task?.task_number) && <p>Task: {detail.data.task_number || detail.data.task?.task_number}</p>}
        </> : <p>Loading ticket…</p>}
      </div> : tickets.error ? <QueryError error={tickets.error} retry={tickets.refetch}/> : tickets.isPending ? <p>Loading site tickets…</p> :
        list.length ? list.map(ticket => <button key={ticket.id} className="block w-full border-b py-2 text-left" onClick={() => select(ticket.id)}>
          <strong>#{ticket.id} {ticket.title}</strong><br/>{ticket.status}</button>) : <p>No site tickets yet.</p>)}
      {tab === 'Announcements' && <>{feed.error ? <QueryError error={feed.error} retry={feed.refetch}/> : feed.isPending ? <p>Loading announcements…</p> :
        feed.data?.items.length ? feed.data.items.map(item => <article className="border-b py-2" key={item.id}><strong>{item.title}</strong><p>{item.body ?? item.message}</p>
          {item.is_read ? <small>Read</small> : <button className="underline" disabled={mark.isPending} onClick={() => mark.mutate(item.id)}>Mark as read</button>}</article>) : <p>No announcements yet.</p>}
        {mark.error && <p role="alert">{errorMessage(mark.error)}</p>}</>}
      </div>
      {tab === 'Ask Beebo' && <footer>
        <div className="beebo-chips beebo-shortcuts">{create && <button onClick={() => setTab('Create ticket')}><Plus size={13}/>Submit ticket</button>}
          <button onClick={() => { select(null); setTab('Site tickets') }}><TicketIcon size={13}/>Site tickets</button>
          {guides.slice(0, 2).map(guide => <button key={guide.question} onClick={() => setMessages(history => [...history, {question: guide.question, time: new Date()}])}>{guide.question}</button>)}</div>
        <form className="beebo-composer" onSubmit={event => { event.preventDefault(); ask() }}>
          <input aria-label="Your question" placeholder="Ask Beebo or describe an issue…" value={question} onChange={event => setQuestion(event.target.value)} maxLength={500} required/>
          <button aria-label="Send message" disabled={!question.trim()}><Send size={16}/></button>
        </form></footer>}
    </section>}
    <div className="relative">
      <button ref={launcher} type="button" className="beebo-launcher" data-hidden={hidden}
        aria-label={hidden ? 'Show Beebo' : 'Chat with Beebo' + (unread ? ', ' + unread + ' unread announcements' : '')}
        title={hidden ? 'Show Beebo' : 'Chat with Beebo'} aria-expanded={open} aria-controls={open ? 'beebo-panel' : undefined}
        onClick={() => hidden ? setHidden(false) : setOpen(!open)}>
        <span className="beebo-model" aria-hidden="true">
          <Bot className="beebo-fallback" />
          <Suspense fallback={null}><Robot size={144} accent="#22e69a" /></Suspense>
        </span>
      </button>
      {!hidden && <button type="button" aria-label="Hide Beebo" title="Hide Beebo"
        className="absolute right-0 bottom-1 grid size-7 place-items-center rounded-full border bg-background text-foreground shadow-sm"
        onClick={() => { setOpen(false); setHidden(true); launcher.current?.focus() }}>
        <ChevronDown size={16} />
      </button>}
    </div>
  </aside>
}
