/*
 * Liquid glass refraction: bends the page behind a panel along its rounded edge, like the
 * rim of a thick lens. Works by giving the element an SVG displacement filter built for
 * its exact size, exposed to CSS as `--lens` (used by the `glass-lens` utility).
 *
 * Only Chromium (Chrome, Edge) can run SVG filters on a backdrop. Elsewhere `--lens` stays
 * unset and the panel is plain frosted glass.
 */

const SVG = 'http://www.w3.org/2000/svg'
/** Width of the curved rim, and how far it bends the page at the very edge (CSS px). */
const RIM = 22
const BEND = 26

const supported = typeof navigator !== 'undefined' && /Chrome\/\d/.test(navigator.userAgent)

let defs: SVGSVGElement | null = null
let nextId = 0

function host() {
  if (defs) return defs
  defs = document.createElementNS(SVG, 'svg')
  defs.setAttribute('aria-hidden', 'true')
  // Not display:none, which would disable the filters inside.
  defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none'
  document.body.append(defs)
  return defs
}

/** Displacement map: red = x shift, green = y shift, mid grey = none. Points inward at the rim. */
function drawMap(width: number, height: number, radius: number): string {
  // Large panels use a coarser map; the browser smooths it when stretching.
  const step = Math.max(1, Math.sqrt((width * height) / 120_000))
  const w = Math.max(1, Math.round(width / step))
  const h = Math.max(1, Math.round(height / step))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const img = ctx.createImageData(w, h)
  const rim = Math.min(RIM, width / 2, height / 2)
  // A square corner would give the map a visible diagonal seam.
  const r = Math.max(rim, Math.min(radius, width / 2, height / 2))

  for (let y = 0, i = 0; y < h; y++) {
    const py = ((y + 0.5) / h) * height - height / 2
    for (let x = 0; x < w; x++, i += 4) {
      const px = ((x + 0.5) / w) * width - width / 2
      // Signed distance to a rounded rectangle, and the direction out of it.
      const qx = Math.abs(px) - (width / 2 - r)
      const qy = Math.abs(py) - (height / 2 - r)
      const ox = Math.max(qx, 0)
      const oy = Math.max(qy, 0)
      const len = Math.hypot(ox, oy)
      const inside = r - len - Math.min(Math.max(qx, qy), 0)
      const t = Math.min(1, Math.max(0, 1 - inside / rim))
      const bend = len > 0 ? t * t : 0
      img.data[i] = 128 - Math.sign(px) * (len ? ox / len : 0) * bend * 127
      img.data[i + 1] = 128 - Math.sign(py) * (len ? oy / len : 0) * bend * 127
      img.data[i + 2] = 128
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL()
}

/** Ref callback: `<div ref={liquidLens} className="glass-lens" />`. Follows the element's size. */
export function liquidLens(el: HTMLElement | null) {
  if (!el || !supported) return

  const filter = document.createElementNS(SVG, 'filter')
  const image = document.createElementNS(SVG, 'feImage')
  const bend = document.createElementNS(SVG, 'feDisplacementMap')
  const set = (node: Element, attrs: Record<string, string | number>) => {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  }
  const id = `liquid-lens-${nextId++}`
  set(filter, { id, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
  set(image, { result: 'map', preserveAspectRatio: 'none' })
  set(bend, { in: 'SourceGraphic', in2: 'map', scale: BEND * 2, xChannelSelector: 'R', yChannelSelector: 'G' })
  filter.append(image, bend)
  host().append(filter)

  let size = ''
  const build = () => {
    const width = el.offsetWidth
    const height = el.offsetHeight
    if (!width || !height || size === `${width}x${height}`) return
    size = `${width}x${height}`
    const box = { x: 0, y: 0, width, height }
    set(filter, box)
    set(image, { ...box, href: drawMap(width, height, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) })
    el.style.setProperty('--lens', `url(#${id})`)
  }
  build()
  const observer = new ResizeObserver(build)
  observer.observe(el)

  return () => {
    observer.disconnect()
    filter.remove()
    el.style.removeProperty('--lens')
  }
}
