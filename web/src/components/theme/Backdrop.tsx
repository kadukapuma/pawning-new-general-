/*
 * Soft gradient behind the whole app: misty grey from the top-left, warm yellow light
 * from the right and the bottom. Colours come from the --bg-* tokens (index.css), so it
 * follows light/dark.
 */
const background = [
  'radial-gradient(60% 75% at 88% 22%, var(--bg-sun) 0%, transparent 70%)',
  'radial-gradient(55% 55% at 35% 108%, var(--bg-sun-soft) 0%, transparent 75%)',
  'linear-gradient(125deg, var(--bg-base-1) 0%, var(--bg-base-2) 60%)',
].join(', ')

export function Backdrop() {
  return <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 print:hidden" style={{ background }} />
}
