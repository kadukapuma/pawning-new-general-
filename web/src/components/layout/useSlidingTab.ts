import { useLayoutEffect, useRef } from 'react'

/** The selected link, or a closed group (marked data-tab) standing in for the selected link inside it. */
const SELECTED = '[data-tab], a[aria-current]:not([inert] *)'

/**
 * Keeps one shape (`tab`) behind the selected menu item and slides it there when the
 * selection (`selected`) changes. `list` is the positioned element that holds the tab and the items.
 *
 * The tab is always laid out at its final place and only animated from where it was, so it
 * stays with its item while groups open and close around it.
 */
export function useSlidingTab(selected: string | null) {
  const list = useRef<HTMLDivElement>(null)
  const tab = useRef<HTMLSpanElement>(null)
  const current = useRef<Element | null>(null)

  const place = () => {
    const box = list.current
    const el = tab.current
    if (!box || !el) return
    const item = box.querySelector(SELECTED)
    el.style.visibility = item ? 'visible' : 'hidden'
    const before = current.current
    current.current = item
    if (!item) return

    const origin = box.getBoundingClientRect()
    const from = el.getBoundingClientRect()
    const to = item.getBoundingClientRect()
    const left = to.left - origin.left
    el.style.top = `${to.top - origin.top}px`
    el.style.left = `${left}px`
    el.style.height = `${to.height}px`

    if (!before || before === item || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.getAnimations().forEach((a) => a.cancel())
    el.animate(
      {
        translate: [`0 ${from.top - to.top}px`, '0 0'],
        left: [`${from.left - origin.left}px`, `${left}px`],
        height: [`${from.height}px`, `${to.height}px`],
      },
      { duration: 420, easing: 'cubic-bezier(0.3, 1.15, 0.4, 1)' },
    )
  }

  useLayoutEffect(place, [selected])

  // Opening or closing a group changes the list's height, frame by frame.
  useLayoutEffect(() => {
    if (!list.current) return
    const observer = new ResizeObserver(place)
    observer.observe(list.current)
    return () => observer.disconnect()
  }, [])

  return { list, tab }
}
