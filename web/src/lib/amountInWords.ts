/** Rupee amounts in English words, as written on pawn tickets: "Ten thousand rupees only". */

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCALES = ['', 'thousand', 'million', 'billion']

/** 0–999 in words ('' for 0). */
function belowThousand(n: number): string {
  const parts: string[] = []
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`)
    n %= 100
  }
  if (n >= 20) parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''))
  else if (n > 0) parts.push(ONES[n])
  return parts.join(' ')
}

/** A whole number in words, e.g. 125000 → "one hundred twenty-five thousand". */
export function numberInWords(value: number): string {
  let n = Math.floor(Math.abs(value))
  if (n === 0) return 'zero'
  const groups: string[] = []
  for (let scale = 0; n > 0 && scale < SCALES.length; scale += 1) {
    const chunk = n % 1000
    if (chunk) groups.unshift([belowThousand(chunk), SCALES[scale]].filter(Boolean).join(' '))
    n = Math.floor(n / 1000)
  }
  return groups.join(' ')
}

/** 10000 → "Ten thousand rupees only"; 1250.5 → "One thousand two hundred fifty rupees and fifty cents only". */
export function amountInWords(value: unknown): string {
  const amount = Number(value ?? 0)
  if (!Number.isFinite(amount)) return ''
  const totalCents = Math.round(Math.abs(amount) * 100)
  const rupees = Math.floor(totalCents / 100)
  const cents = totalCents % 100
  let text = `${numberInWords(rupees)} rupees`
  if (cents) text += ` and ${numberInWords(cents)} cents`
  text += ' only'
  return text.charAt(0).toUpperCase() + text.slice(1)
}
