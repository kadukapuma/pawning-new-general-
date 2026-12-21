import { liquidLens } from '@/lib/liquidLens'
import { cn } from '@/lib/utils'

/**
 * Glass surface painted behind a floating panel's content. The parent needs
 * `isolate`, a position and a radius.
 *
 * It is a separate layer on purpose: `backdrop-filter` on the panel itself would trap
 * position: fixed children (InfoTip) and stop glass nested inside from seeing the page.
 *
 * - `panel`: refracting rim around a nearly solid middle, for text and forms.
 * - `clear`: refracting and see-through all over, for bars that content scrolls under.
 */
export function GlassLayer({ variant = 'panel' }: { variant?: 'panel' | 'clear' }) {
  return (
    <span
      aria-hidden
      ref={liquidLens}
      className={cn('glass-lens pointer-events-none absolute inset-0 -z-10 rounded-[inherit]', variant === 'panel' && 'glass-core')}
    />
  )
}
