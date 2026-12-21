import { Check } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

/**
 * Button that opens a small floating list. Portalled, so cards and scrolling tables never clip it.
 * Keyboard: ↑/↓ move, Esc closes.
 */
export function Menu({
  button,
  label,
  className,
  align = 'start',
  children,
}: {
  button: ReactNode
  /** Name read out for the button and the list. */
  label: string
  className?: string
  align?: 'start' | 'end'
  children: (close: () => void) => ReactNode
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  const close = () => {
    setOpen(false)
    setPos(null)
    trigger.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open) return
    const r = trigger.current!.getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = panel.current!
    const left = align === 'end' ? r.right - w : r.left
    const below = r.bottom + 6
    setPos({
      left: Math.max(8, Math.min(left, window.innerWidth - w - 8)),
      top: below + h > window.innerHeight - 8 && r.top > h + 14 ? r.top - h - 6 : below,
    })
  }, [open, align])

  // Focus only once placed: a hidden element cannot take focus.
  const placed = pos !== null
  useLayoutEffect(() => {
    if (placed) panel.current?.querySelector<HTMLElement>('input, [aria-checked="true"], button')?.focus({ preventScroll: true })
  }, [placed])

  useEffect(() => {
    if (!open) return
    const dismiss = (e: Event) => {
      const t = e.target
      if (t instanceof Node && (panel.current?.contains(t) || trigger.current?.contains(t))) return
      setOpen(false)
      setPos(null)
    }
    // Captured, so an enclosing dialog does not close as well.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    document.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Tab') return close()
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...panel.current!.querySelectorAll<HTMLElement>('input, button')]
    const at = items.indexOf(document.activeElement as HTMLElement)
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        onClick={() => (open ? close() : setOpen(true))}
        className={className}
      >
        {button}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={label}
            onKeyDown={onKeyDown}
            style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
            className="fixed z-[65] max-h-80 min-w-44 overflow-y-auto rounded-xl border bg-popover p-1 text-sm text-popover-foreground shadow-lg"
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  )
}

/** One line in a Menu. Give `checked` for choices; leave it out for plain actions. */
export function MenuItem({ checked, multiple, onClick, children }: { checked?: boolean; multiple?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role={checked === undefined ? undefined : multiple ? 'checkbox' : 'radio'}
      aria-checked={checked}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left outline-none hover:bg-secondary focus-visible:bg-secondary"
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {checked !== undefined && <Check className={cn('size-4 shrink-0', !checked && 'invisible')} />}
    </button>
  )
}
