import { cn } from '@/lib/utils'

export function Footer({ className }: { className?: string }) {
  return (
    <footer className={cn('text-center text-xs text-muted-foreground print:hidden', className)}>
      <a href="https://www.kreethya.com" target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
        www.kreethya.com
      </a>
    </footer>
  )
}
